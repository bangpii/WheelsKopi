package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"wheelskopi-backend/internal/auth"
	"wheelskopi-backend/internal/branch"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/database"
	"wheelskopi-backend/internal/mailer"
	"wheelskopi-backend/internal/media"
	"wheelskopi-backend/internal/otp"
	"wheelskopi-backend/internal/realtime"
	"wheelskopi-backend/internal/secure"
)

// Deps adalah dependensi yang dipakai seluruh handler API.
type Deps struct {
	Config config.Config
	Logger *slog.Logger
	DB     *database.DB
	Hub    *realtime.Hub
	JWT    *auth.Manager
	Auth   *auth.Service
	AES    *secure.Cipher
	Mail   *mailer.Service
	OTP    *otp.Service
	Media  *media.Service
	Branch *branch.Manager
	// SyncNow memicu sinkron cabang ke pusat (boleh nil).
	SyncNow func(storeID uuid.UUID, event string)

	// PauseSync menahan sinkron cabang selama reset data (boleh nil).
	PauseSync func() (resume func())
}

// Handler membungkus seluruh endpoint domain.
type Handler struct {
	deps      Deps
	resources map[string]Resource
}

// New membuat handler API dan resource registry.
func New(deps Deps) *Handler {
	if deps.Logger == nil {
		deps.Logger = slog.Default()
	}
	h := &Handler{deps: deps, resources: map[string]Resource{}}
	h.registerResources()
	return h
}

// Mount mendaftarkan seluruh route domain pada router /api/v1.
func (h *Handler) Mount(r chi.Router) {
	protected := r.With(h.deps.Auth.RequireAuth, h.branchPool, h.utilityGuard, h.sortedGuard, h.branchWriteLock, h.syncAfterWrite, h.activityLog)
	adminOnly := r.With(h.deps.Auth.RequireAuth, h.branchPool, h.deps.Auth.RequireRole(auth.RoleAdministrator, auth.RoleOwner))
	// Endpoint khusus pusat: tidak boleh ikut dialihkan ke database cabang.
	centralAdmin := r.With(h.deps.Auth.RequireAuth, h.deps.Auth.RequireRole(auth.RoleAdministrator, auth.RoleOwner))

	protected.Post("/media/upload", h.handleUpload)
	protected.Post("/approvals/product-delete", h.handleProductDeleteApproval)

	centralAdmin.Get("/branches", h.handleListBranches)
	centralAdmin.Post("/admin/reset-data", h.handleResetData)

	// Read/mutasi user mengikuti permission user_* dari Utility (Administrator/Owner bypass).
	// Berlaku untuk pusat maupun cabang; data user tetap dikelola di DB pusat.
	protected.Route("/users", func(r chi.Router) {
		r.With(h.requirePermission("user", "view")).Get("/", h.handleListUsers)
		r.With(h.requirePermission("user", "view")).Get("/{id}", h.handleGetUser)

		r.Group(func(r chi.Router) {
			r.Use(h.syncUsersToBranches)
			r.With(h.requirePermission("user", "input")).Post("/", h.handleCreateUser)
			r.With(h.requirePermission("user", "edit")).Put("/{id}", h.handleUpdateUser)
			r.With(h.requirePermission("user", "delete")).Delete("/{id}", h.handleDeleteUser)
			r.With(h.requirePermission("user", "edit")).Patch("/{id}/status", h.handleUserStatus)
			r.With(h.requirePermission("user", "edit")).Post("/{id}/password/reveal", h.handleRevealPassword)
		})
	})

	// Role milik user yang sedang login (nama + izin). Semua role boleh membaca
	// miliknya sendiri agar menu & tombol mengikuti izin dari Utility.
	// Dibaca dari database pusat (sumber kebenaran Utility), bukan salinan cabang.
	protected.Get("/roles/mine", h.handleMyRoleFromCentral)
	// Read role/permission dibuka untuk user login agar frontend bisa evaluasi izin Utility.
	protected.Get("/roles", h.handleListRoles)
	protected.Get("/permissions", h.handleListPermissions)
	protected.Get("/stock-owners", h.handleListStockOwners)
	protected.Post("/stock-owners", h.handleChangeStockOwner)
	protected.Delete("/stock-owners", h.handleChangeStockOwner)
	// Mutasi role/izin tetap khusus Administrator/Owner, diteruskan ke database cabang.
	rolesSync := adminOnly.With(h.syncRolesToBranches)
	rolesSync.Post("/roles", h.handleCreateRole)
	rolesSync.Put("/roles/{id}", h.handleUpdateRole)
	rolesSync.Delete("/roles/{id}", h.handleDeleteRole)
	rolesSync.Put("/roles/{id}/permissions", h.handleUpdateRolePermissions)

	protected.Post("/daily-ops/unlock/request", h.handleDailyOpsRequestOTP)
	protected.Post("/daily-ops/unlock/verify", h.handleDailyOpsVerifyOTP)

	unlocked := r.With(h.deps.Auth.RequireDailyOpsUnlock, h.branchPool)
	unlocked.Get("/daily-ops/activities", h.handleListDailyOps)
	unlocked.Post("/daily-ops/activities", h.handleCreateDailyOps)
	unlocked.Put("/daily-ops/activities/{id}", h.handleUpdateDailyOps)
	unlocked.Delete("/daily-ops/activities/{id}", h.handleDeleteDailyOps)
	h.mountAccountCapitals(r)
	h.mountDailyOpsLive(protected, unlocked)
	h.mountClosings(protected)
	h.mountStoreLock(r)
	h.mountStorePos(r)
	h.mountActivityLogs(r)

	protected.Get("/reports/{report}", h.handleReport)

	h.mountProducts(protected)
	h.mountLibraryCars(protected)
	h.mountTransactions(protected)
	h.mountFinance(protected)
	protected.With(h.requirePermission("sales-order", "view")).Get("/sales-order-receivers", h.handleSalesReceivers)

	for name, resource := range h.resources {
		if name == "roles" || name == "permissions" {
			continue
		}
		h.mountResource(protected, name, resource)
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"error": message, "code": code})
}

func decodeBody(w http.ResponseWriter, r *http.Request, target any, max int64) error {
	if max <= 0 {
		max = 2 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, max)
	decoder := json.NewDecoder(r.Body)
	decoder.UseNumber()
	return decoder.Decode(target)
}

func decodeMap(w http.ResponseWriter, r *http.Request) (map[string]any, error) {
	var body map[string]any
	if err := decodeBody(w, r, &body, 4<<20); err != nil {
		return nil, err
	}
	if body == nil {
		body = map[string]any{}
	}
	return body, nil
}

func claims(r *http.Request) (*auth.Claims, bool) { return auth.ClaimsFrom(r.Context()) }

// branchPool mengarahkan request ke database cabang yang tepat.
//
//   - User cabang diarahkan ke database cabangnya sendiri.
//   - Admin pusat tetap di database pusat, KECUALI mengirim header
//     X-Branch-Store berisi store_id cabang; maka request diarahkan ke
//     database cabang tersebut (mode "switch ke cabang").
//
// Bila mode masih schema, cabang belum siap, atau pool gagal dibuat, request
// user cabang tetap memakai database pusat sehingga perilaku lama tidak berubah.
func (h *Handler) branchPool(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claim, ok := claims(r)

		if !ok || h.deps.Branch == nil || h.deps.Branch.Mode() != "database" {
			next.ServeHTTP(w, r)
			return
		}

		if centrallyManagedPath(r.URL.Path) {
			// Master/administrasi dikelola di DB pusat untuk semua role (pusat tetap).
			next.ServeHTTP(w, r)
			return
		}

		if isCentralRole(claim.Role) {
			raw := strings.TrimSpace(r.Header.Get("X-Branch-Store"))

			if raw == "" {
				next.ServeHTTP(w, r)
				return
			}

			storeID, err := uuid.Parse(raw)
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_branch", "ID cabang tidak valid.")
				return
			}

			pool, routed, err := h.deps.Branch.Pool(r.Context(), storeID)
			if err != nil || !routed || pool == nil {
				writeError(w, http.StatusBadRequest, "branch_unavailable", "Database cabang belum siap.")
				return
			}

			// Admin pusat tidak disalin ke database cabang; tambahkan barisnya
			// saat ia mulai bekerja di cabang agar foreign key created_by valid.
			if err := h.deps.Branch.EnsureActor(r.Context(), storeID, pool, claim.UserID); err != nil {
				h.deps.Logger.Warn("siapkan user admin di cabang gagal", "store_id", storeID, "err", err)
			}

			ctx := context.WithValue(r.Context(), poolContextKey{}, pool)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}

		if strings.TrimSpace(claim.StoreID) == "" {
			next.ServeHTTP(w, r)
			return
		}

		storeID, err := uuid.Parse(claim.StoreID)
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}

		pool, routed, err := h.deps.Branch.Pool(r.Context(), storeID)
		if err != nil || !routed || pool == nil {
			next.ServeHTTP(w, r)
			return
		}

		ctx := context.WithValue(r.Context(), poolContextKey{}, pool)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// centrallyManagedPath menandai endpoint master/administrasi yang selalu
// dilayani database pusat meskipun admin sedang memilih konteks cabang.
func centrallyManagedPath(path string) bool {
	for _, prefix := range []string{
		"/api/v1/users",
		"/api/v1/roles",
		"/api/v1/permissions",
		"/api/v1/branches",
		"/api/v1/stores",
		"/api/v1/store-lock",
		// Merek, Tipe, Ring & Kategori: satu daftar bersama di database pusat.
		"/api/v1/product-",
	} {
		if strings.HasPrefix(path, prefix) {
			return true
		}
	}

	return false
}

// handleListBranches mengembalikan daftar database cabang untuk pemilih cabang.
// GET /api/v1/branches
func (h *Handler) handleListBranches(w http.ResponseWriter, r *http.Request) {
	if h.deps.Branch == nil || h.deps.Branch.Mode() != "database" {
		writeJSON(w, http.StatusOK, map[string]any{"branches": []any{}})
		return
	}

	branches, err := h.deps.Branch.List(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "branch_list_failed", "Gagal memuat daftar cabang.")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"branches": branches})
}

func isCentralRole(role string) bool {
	return strings.EqualFold(role, auth.RoleAdministrator) || strings.EqualFold(role, auth.RoleOwner)
}

// isAdministrator: akses tertinggi. Boleh mengubah data terkunci (invoice,
// tutup buku) yang untuk role lain tetap ditolak.
func isAdministrator(role string) bool {
	return strings.EqualFold(role, auth.RoleAdministrator)
}

// isBranchOwner: role "Owner <NAMA TOKO>", akses penuh hanya di tokonya sendiri.
func isBranchOwner(role string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(role)), "owner ")
}

func queryInt(r *http.Request, key string, fallback int) int {
	raw := r.URL.Query().Get(key)
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return value
}

func nullableUUID(value string) any {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	return value
}

func asString(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case string:
		return typed
	case json.Number:
		return typed.String()
	case float64:
		return strconv.FormatFloat(typed, 'f', -1, 64)
	case bool:
		if typed {
			return "true"
		}
		return "false"
	default:
		raw, _ := json.Marshal(typed)
		return string(raw)
	}
}

func asFloat(value any) float64 {
	switch typed := value.(type) {
	case float64:
		return typed
	case float32:
		return float64(typed)
	case int:
		return float64(typed)
	case int64:
		return float64(typed)
	case json.Number:
		f, _ := typed.Float64()
		return f
	case string:
		f, _ := strconv.ParseFloat(typed, 64)
		return f
	default:
		return 0
	}
}

func asInt(value any) int64 {
	switch typed := value.(type) {
	case float64:
		return int64(typed)
	case int:
		return int64(typed)
	case int64:
		return typed
	case json.Number:
		i, _ := typed.Int64()
		return i
	case string:
		i, _ := strconv.ParseInt(typed, 10, 64)
		return i
	default:
		return 0
	}
}

func asBool(value any) bool {
	switch typed := value.(type) {
	case bool:
		return typed
	case string:
		return strings.EqualFold(typed, "true") || typed == "1"
	case json.Number:
		i, _ := typed.Int64()
		return i != 0
	default:
		return false
	}
}

func jsonValue(value any) string {
	raw, _ := json.Marshal(value)
	return string(raw)
}

func nowISO() string { return time.Now().Format(time.RFC3339) }

func isNotFound(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, sql.ErrNoRows) {
		return true
	}
	return strings.Contains(strings.ToLower(err.Error()), "no rows")
}

func (h *Handler) audit(ctx context.Context, tenantID, userID, action, entity, entityID, message string, after any) {
	if h.deps.DB == nil || h.deps.DB.Pool() == nil {
		return
	}
	_, _ = h.deps.DB.Pool().Exec(ctx, `
		INSERT INTO audit_logs (tenant_id, user_id, action, entity, entity_id, after_data, message)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, $3, $4, NULLIF($5,'')::uuid, NULLIF($6,'')::jsonb, $7)`,
		tenantID, userID, action, entity, entityID, jsonValue(after), message)
}

func (h *Handler) broadcast(eventType string, payload any) {
	if h.deps.Hub == nil {
		return
	}
	h.deps.Hub.Broadcast(realtime.Event{Type: eventType, Payload: json.RawMessage(jsonValue(payload))})
}
