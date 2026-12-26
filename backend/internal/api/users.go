package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

type userPayload struct {
	Name       string `json:"name"`
	Email      string `json:"email"`
	Username   string `json:"username"`
	Password   string `json:"password"`
	Role       string `json:"role"`
	RoleID     string `json:"role_id"`
	Phone      string `json:"phone"`
	Store      string `json:"store"`
	StoreID    string `json:"store_id"`
	TenantID   string `json:"tenant_id"`
	KTPFile    string `json:"fotoKtp"`
	KTPFileAlt string `json:"ktp_file"`
	// ProfilePhoto pointer: nil = tidak diubah, "" = hapus foto.
	ProfilePhoto *string `json:"profile_photo"`
	Status       string  `json:"status"`
	BaseSalary   float64 `json:"gajiPokok"`
	SalaryPeriod string  `json:"periodeGaji"`
	Payday       string  `json:"hariGajian"`
}

const userListSelect = `
	u.id AS id, u.tenant_id AS tenant_id, u.store_id AS store_id, u.role_id AS role_id,
	u.name AS name, u.email AS email, u.username AS username,
	COALESCE(u.phone, '') AS phone, COALESCE(u.ktp_file, '') AS ktp_file, COALESCE(u.profile_photo, '') AS profile_photo, u.status AS status,
	COALESCE(u.base_salary, 0) AS base_salary, u.salary_period AS salary_period, COALESCE(u.payday, '') AS payday,
	COALESCE(r.name, '') AS role, COALESCE(r.division, 'penjualan') AS division, COALESCE(s.store_name, '') AS store, u.created_at AS created_at, u.updated_at AS updated_at`

func (h *Handler) handleListUsers(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	args := []any{}
	where := []string{}
	if claim != nil && claim.TenantID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.TenantID)
		where = append(where, "u.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" {
		args = append(args, q)
		n := itoa(len(args))
		where = append(where, "(u.name ILIKE '%'||$"+n+"||'%' OR u.email ILIKE '%'||$"+n+"||'%' OR u.username ILIKE '%'||$"+n+"||'%')")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	limit := queryInt(r, "limit", 100)
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	offset := queryInt(r, "offset", 0)
	if offset < 0 {
		offset = 0
	}
	var total int
	if err := pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM users u`+whereSQL, args...).Scan(&total); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	dataArgs := append(append([]any{}, args...), limit, offset)
	sql := `
		SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
		FROM (
			SELECT ` + userListSelect + `
			FROM users u
			LEFT JOIN roles r ON r.id = u.role_id
			LEFT JOIN stores s ON s.id = u.store_id` + whereSQL + `
			ORDER BY u.created_at DESC
			LIMIT $` + itoa(len(args)+1) + ` OFFSET $` + itoa(len(args)+2) + `
		) t`
	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, dataArgs...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw), "total": total, "limit": limit, "offset": offset})
}

func (h *Handler) handleGetUser(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (SELECT ` + userListSelect + ` FROM users u LEFT JOIN roles r ON r.id = u.role_id LEFT JOIN stores s ON s.id = u.store_id WHERE u.id = $1::uuid) t`
	if err := pool.QueryRow(r.Context(), sql, id).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "User tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// guardUserAccess membatasi pengelolaan user oleh selain Administrator/Owner pusat:
// hanya user tokonya sendiri, tidak boleh menyentuh akun pusat, dan akun/role
// Owner cabang hanya boleh diurus Owner cabang. userID, roleID, storeID boleh
// kosong bila tidak relevan. Bila ditolak, respons sudah ditulis.
func guardUserAccess(w http.ResponseWriter, r *http.Request, pool *pgxpool.Pool, userID, roleID, storeID string) bool {
	claim, ok := claims(r)
	if ok && isCentralRole(claim.Role) {
		return true
	}
	if !ok || claim.StoreID == "" || (storeID != "" && storeID != claim.StoreID) {
		writeError(w, http.StatusForbidden, "forbidden", "Anda hanya bisa mengelola user di toko Anda sendiri.")
		return false
	}
	var central, owner, otherStore bool
	if err := pool.QueryRow(r.Context(), `
		SELECT
			COALESCE(bool_or(lower(ro.name) IN ('administrator', 'owner')), false),
			COALESCE(bool_or(ro.name ~* '^owner\s'), false),
			EXISTS (SELECT 1 FROM users WHERE id::text = $2 AND store_id::text IS DISTINCT FROM $3)
		FROM roles ro
		WHERE ro.id::text = $1 OR ro.id IN (SELECT role_id FROM users WHERE id::text = $2)`,
		roleID, userID, claim.StoreID).Scan(&central, &owner, &otherStore); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return false
	}
	switch {
	case central:
		writeError(w, http.StatusForbidden, "forbidden", "Akun Administrator/Owner pusat hanya bisa diurus pusat.")
	case owner && !isBranchOwner(claim.Role):
		writeError(w, http.StatusForbidden, "forbidden", "Akun Owner hanya bisa diurus Owner.")
	case otherStore:
		writeError(w, http.StatusForbidden, "forbidden", "Anda hanya bisa mengelola user di toko Anda sendiri.")
	default:
		return true
	}
	return false
}

func (h *Handler) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var input userPayload
	if err := decodeBody(w, r, &input, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	if strings.TrimSpace(input.Name) == "" || strings.TrimSpace(input.Email) == "" || strings.TrimSpace(input.Username) == "" || len(input.Password) < 8 {
		writeError(w, http.StatusBadRequest, "validation_error", "Nama, email, username wajib diisi dan password minimal 8 karakter.")
		return
	}
	input.Email = strings.TrimSpace(input.Email)
	input.Username = strings.TrimSpace(input.Username)
	claim, _ := claims(r)
	roleID, err := resolveRole(r.Context(), pool, firstNonEmpty(input.RoleID, input.Role))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_role", "Role tidak ditemukan: "+err.Error())
		return
	}
	storeID, storeTenantID, err := resolveStore(r.Context(), pool, firstNonEmpty(input.StoreID, input.Store))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_store", "Toko tidak ditemukan: "+err.Error())
		return
	}
	if claim != nil && !isCentralRole(claim.Role) {
		storeID = firstNonEmpty(storeID, claim.StoreID)
		storeTenantID = firstNonEmpty(storeTenantID, claim.TenantID)
		input.TenantID = storeTenantID
	}
	if !guardUserAccess(w, r, pool, "", roleID, storeID) {
		return
	}
	tenantID := firstNonEmpty(input.TenantID, storeTenantID)
	if tenantID == "" && claim != nil {
		tenantID = claim.TenantID
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "hash_failed", err.Error())
		return
	}
	var encrypted string
	if h.deps.AES != nil {
		encrypted, err = h.deps.AES.Encrypt(input.Password)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "encrypt_failed", err.Error())
			return
		}
	}
	status := firstNonEmpty(input.Status, "Aktif")
	period := firstNonEmpty(input.SalaryPeriod, "Bulanan")
	ktp := firstNonEmpty(input.KTPFile, input.KTPFileAlt)
	var raw []byte
	sql := `
		WITH inserted AS (
			INSERT INTO users (tenant_id, store_id, role_id, name, email, username, password_hash, password_encrypted, phone, ktp_file, status, base_salary, salary_period, payday, profile_photo)
			VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, $4, lower($5), lower($6), $7, NULLIF($8,''), NULLIF($9,''), NULLIF($10,''), $11, $12, $13, NULLIF($14,''), NULLIF($15,''))
			RETURNING *
		)
		SELECT row_to_json(t) FROM (
			SELECT ` + userListSelect + ` FROM inserted u
			LEFT JOIN roles r ON r.id = u.role_id
			LEFT JOIN stores s ON s.id = u.store_id
		) t`
	if err := pool.QueryRow(r.Context(), sql, tenantID, storeID, roleID, input.Name, input.Email, input.Username, string(hash), encrypted, input.Phone, ktp, status, input.BaseSalary, period, input.Payday, profilePhotoValue(input.ProfilePhoto)).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("users.created", map[string]any{"id": jsonID(raw)})
	if claim != nil {
		h.audit(r.Context(), claim.TenantID, claim.UserID, "create", "users", jsonID(raw), "Membuat user", json.RawMessage(raw))
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleUpdateUser(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	if !guardUserAccess(w, r, pool, id, "", "") {
		return
	}
	var input userPayload
	if err := decodeBody(w, r, &input, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	args := []any{id}
	set := []string{}
	add := func(expr string, value any) {
		args = append(args, value)
		set = append(set, expr+" = $"+itoa(len(args)))
	}
	if input.Name != "" {
		add("name", input.Name)
	}
	if input.Email != "" {
		add("email", strings.ToLower(strings.TrimSpace(input.Email)))
	}
	if input.Username != "" {
		add("username", strings.ToLower(strings.TrimSpace(input.Username)))
	}
	if input.Phone != "" {
		add("phone", input.Phone)
	}
	if ktp := firstNonEmpty(input.KTPFile, input.KTPFileAlt); ktp != "" {
		add("ktp_file", ktp)
	}
	if input.ProfilePhoto != nil {
		args = append(args, strings.TrimSpace(*input.ProfilePhoto))
		set = append(set, "profile_photo = NULLIF($"+itoa(len(args))+", '')")
	}
	if input.Status != "" {
		add("status", input.Status)
	}
	if input.SalaryPeriod != "" {
		add("salary_period", input.SalaryPeriod)
	}
	if input.Payday != "" {
		add("payday", input.Payday)
	}
	if input.BaseSalary != 0 {
		args = append(args, input.BaseSalary)
		set = append(set, "base_salary = $"+itoa(len(args))+"::numeric")
	}
	if roleValue := firstNonEmpty(input.RoleID, input.Role); roleValue != "" {
		roleID, err := resolveRole(r.Context(), pool, roleValue)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_role", "Role tidak ditemukan: "+err.Error())
			return
		}
		if !guardUserAccess(w, r, pool, "", roleID, "") {
			return
		}
		args = append(args, roleID)
		set = append(set, "role_id = $"+itoa(len(args))+"::uuid")
	}
	if storeValue := firstNonEmpty(input.StoreID, input.Store); storeValue != "" {
		storeID, storeTenantID, err := resolveStore(r.Context(), pool, storeValue)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_store", "Toko tidak ditemukan: "+err.Error())
			return
		}
		if !guardUserAccess(w, r, pool, id, "", storeID) {
			return
		}
		args = append(args, storeID)
		set = append(set, "store_id = $"+itoa(len(args))+"::uuid")
		// Pindah toko = pindah tenant, agar login di website cabang tidak ditolak.
		if storeTenantID != "" {
			args = append(args, storeTenantID)
			set = append(set, "tenant_id = $"+itoa(len(args))+"::uuid")
		}
	}
	if input.Password != "" {
		if len(input.Password) < 8 {
			writeError(w, http.StatusBadRequest, "validation_error", "Password minimal 8 karakter.")
			return
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "hash_failed", err.Error())
			return
		}
		args = append(args, string(hash))
		set = append(set, "password_hash = $"+itoa(len(args)))
		if h.deps.AES != nil {
			encrypted, err := h.deps.AES.Encrypt(input.Password)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "encrypt_failed", err.Error())
				return
			}
			args = append(args, encrypted)
			set = append(set, "password_encrypted = $"+itoa(len(args)))
		}
	}
	if len(set) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	set = append(set, "updated_at = now()")
	sql := `
		WITH updated AS (
			UPDATE users SET ` + strings.Join(set, ", ") + ` WHERE id = $1::uuid RETURNING *
		)
		SELECT row_to_json(t) FROM (
			SELECT ` + userListSelect + ` FROM updated u
			LEFT JOIN roles r ON r.id = u.role_id
			LEFT JOIN stores s ON s.id = u.store_id
		) t`
	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "User tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("users.updated", map[string]any{"id": id})
	if claim, ok := claims(r); ok {
		h.audit(r.Context(), claim.TenantID, claim.UserID, "update", "users", id, "Memperbarui user", json.RawMessage(raw))
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleDeleteUser(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	if !guardUserAccess(w, r, pool, id, "", "") {
		return
	}
	tag, err := pool.Exec(r.Context(), `DELETE FROM users WHERE id = $1::uuid`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "User tidak ditemukan.")
		return
	}
	h.broadcast("users.deleted", map[string]string{"id": id})
	if claim, ok := claims(r); ok {
		h.audit(r.Context(), claim.TenantID, claim.UserID, "delete", "users", id, "Menghapus user", nil)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleUserStatus(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	if !guardUserAccess(w, r, pool, id, "", "") {
		return
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil || (body.Status != "Aktif" && body.Status != "Nonaktif") {
		writeError(w, http.StatusBadRequest, "validation_error", "Status harus Aktif atau Nonaktif.")
		return
	}
	tag, err := pool.Exec(r.Context(), `UPDATE users SET status = $2, updated_at = now() WHERE id = $1::uuid`, id, body.Status)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "User tidak ditemukan.")
		return
	}
	h.broadcast("users.updated", map[string]string{"id": id, "status": body.Status})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": body.Status})
}

func (h *Handler) handleRevealPassword(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil || h.deps.AES == nil {
		writeError(w, http.StatusServiceUnavailable, "crypto_unready", "Database/AES belum siap.")
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	// Akses sudah dijaga oleh permission user_edit di route; verifikasi password diri tetap wajib.
	var body struct {
		Password string `json:"password"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil || body.Password == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Password akun Anda wajib diisi.")
		return
	}
	var currentHash string
	if err := pool.QueryRow(r.Context(), `SELECT password_hash FROM users WHERE id = $1::uuid AND status = 'Aktif'`, claim.UserID).Scan(&currentHash); err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_password", "Password akun Anda salah.")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(currentHash), []byte(body.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_password", "Password akun Anda salah.")
		return
	}
	targetID := chi.URLParam(r, "id")
	if !guardUserAccess(w, r, pool, targetID, "", "") {
		return
	}
	var encrypted, name, email string
	if err := pool.QueryRow(r.Context(), `SELECT COALESCE(password_encrypted,''), name, email FROM users WHERE id = $1::uuid`, targetID).Scan(&encrypted, &name, &email); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "User tidak ditemukan.")
		return
	}
	if encrypted == "" {
		writeError(w, http.StatusConflict, "password_unavailable", "Password user ini tidak tersedia untuk ditampilkan. Atur ulang password terlebih dahulu.")
		return
	}
	plain, err := h.deps.AES.Decrypt(encrypted)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "decrypt_failed", "Gagal membuka password.")
		return
	}
	h.audit(r.Context(), claim.TenantID, claim.UserID, "reveal_password", "users", targetID, "Menampilkan password user "+name, map[string]string{"target_email": email})
	writeJSON(w, http.StatusOK, map[string]any{"id": targetID, "name": name, "email": email, "password": plain})
}

func (h *Handler) handleListRoles(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `
		SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.created_at ASC), '[]'::json)
		FROM (
			SELECT
				r.id,
				r.name,
				r.division,
				r.is_system,
				r.created_at,
				r.updated_at,
				COALESCE(
					json_agg(p.key ORDER BY p.key) FILTER (WHERE p.key IS NOT NULL),
					'[]'::json
				) AS permissions
			FROM roles r
			LEFT JOIN role_permissions rp ON rp.role_id = r.id
			LEFT JOIN permissions p ON p.id = rp.permission_id
			GROUP BY r.id
		) t`
	if err := pool.QueryRow(r.Context(), sql).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// handleMyRole mengembalikan HANYA role milik user yang sedang login beserta
// izinnya, dengan bentuk yang sama seperti handleListRoles (array "data").
// Dipakai role non-Administrator (mis. "Admin") yang tidak boleh membaca /roles.
func (h *Handler) handleMyRole(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	var raw []byte
	sql := `
		SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
		FROM (
			SELECT
				r.id,
				r.name,
				r.division,
				r.is_system,
				r.created_at,
				r.updated_at,
				COALESCE(
					json_agg(p.key ORDER BY p.key) FILTER (WHERE p.key IS NOT NULL),
					'[]'::json
				) AS permissions
			FROM users u
			JOIN roles r ON r.id = u.role_id
			LEFT JOIN role_permissions rp ON rp.role_id = r.id
			LEFT JOIN permissions p ON p.id = rp.permission_id
			WHERE u.id = $1::uuid
			GROUP BY r.id
		) t`
	if err := pool.QueryRow(r.Context(), sql, claim.UserID).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateRole(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var body struct {
		Name     string `json:"name"`
		Division string `json:"division"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil || strings.TrimSpace(body.Name) == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Nama role wajib diisi.")
		return
	}
	if body.Division != "" && body.Division != "penjualan" && body.Division != "backoffice" && body.Division != "mekanik" {
		writeError(w, http.StatusBadRequest, "validation_error", "Divisi harus penjualan, backoffice, atau mekanik.")
		return
	}
	var raw []byte
	if err := pool.QueryRow(r.Context(), `WITH ins AS (INSERT INTO roles (name, division) VALUES ($1, COALESCE(NULLIF($2, ''), 'penjualan')) RETURNING *) SELECT row_to_json(ins) FROM ins`, body.Name, body.Division).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("roles.created", json.RawMessage(raw))
	writeJSON(w, http.StatusCreated, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleUpdateRole(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var body struct {
		Name     string `json:"name"`
		Division string `json:"division"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil || strings.TrimSpace(body.Name) == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Nama role wajib diisi.")
		return
	}
	if body.Division != "" && body.Division != "penjualan" && body.Division != "backoffice" && body.Division != "mekanik" {
		writeError(w, http.StatusBadRequest, "validation_error", "Divisi harus penjualan, backoffice, atau mekanik.")
		return
	}
	var raw []byte
	if err := pool.QueryRow(r.Context(), `WITH upd AS (UPDATE roles SET name = $2, division = COALESCE(NULLIF($3, ''), division), updated_at = now() WHERE id = $1::uuid RETURNING *) SELECT row_to_json(upd) FROM upd`, id, body.Name, body.Division).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("roles.updated", json.RawMessage(raw))
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleDeleteRole(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var inUse int
	_ = pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM users WHERE role_id = $1::uuid`, id).Scan(&inUse)
	if inUse > 0 {
		writeError(w, http.StatusConflict, "role_in_use", "Role masih dipakai user.")
		return
	}
	tag, err := pool.Exec(r.Context(), `DELETE FROM roles WHERE id = $1::uuid`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Role tidak ditemukan.")
		return
	}
	h.broadcast("roles.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleListPermissions(w http.ResponseWriter, r *http.Request) {
	h.listSimple(w, r, "permissions", "id, key, module, action, label, created_at", "module ASC, action ASC")
}

func (h *Handler) handleUpdateRolePermissions(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	roleID := chi.URLParam(r, "id")
	var body struct {
		Permissions []string `json:"permissions"`
		Keys        []string `json:"keys"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	keys := body.Permissions
	if len(keys) == 0 {
		keys = body.Keys
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `DELETE FROM role_permissions WHERE role_id = $1::uuid`, roleID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if len(keys) > 0 {
		// Katalog permission mengikuti key yang dikirim UI (mis. "dashboard_view").
		// Dengan begitu Utility tidak bergantung pada seed permission terpisah.
		if _, err := tx.Exec(r.Context(), `
			INSERT INTO permissions (key, module, action, label)
			SELECT DISTINCT
				key,
				split_part(key, '_', 1),
				split_part(key, '_', 2),
				initcap(split_part(key, '_', 2))
			FROM unnest($1::text[]) AS key
			WHERE key <> ''
			ON CONFLICT (key) DO NOTHING`, keys); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if _, err := tx.Exec(r.Context(), `
			INSERT INTO role_permissions (role_id, permission_id)
			SELECT $1::uuid, id FROM permissions WHERE key = ANY($2::text[])
			ON CONFLICT DO NOTHING`, roleID, keys); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("roles.permissions.updated", map[string]string{"role_id": roleID})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "count": len(keys)})
}

func (h *Handler) listSimple(w http.ResponseWriter, r *http.Request, table, columns, order string) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (SELECT ` + columns + ` FROM ` + sqlIdent(table) + ` ORDER BY ` + order + `) t`
	if err := pool.QueryRow(r.Context(), sql).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func resolveRole(ctx context.Context, pool *pgxpool.Pool, value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	if id, err := uuid.Parse(value); err == nil {
		var exists bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM roles WHERE id = $1)`, id).Scan(&exists); err != nil {
			return "", err
		}
		if !exists {
			return "", errors.New("role tidak ditemukan")
		}
		return id.String(), nil
	}
	var id string
	err := pool.QueryRow(ctx, `SELECT id FROM roles WHERE lower(name) = lower($1) LIMIT 1`, value).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	// Role dibuat dari UI (mis. "Admin") tetapi POST /roles bisa gagal diam-diam
	// atau belum selesai saat user disimpan. Buat role-nya di sini agar user
	// tidak ditolak. Role Administrator/Owner tidak pernah dibuat otomatis.
	if isCentralRole(value) {
		return "", errors.New("role " + value + " tidak ditemukan")
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO roles (name, is_system) VALUES ($1, false)
		ON CONFLICT (name) DO UPDATE SET updated_at = now()
		RETURNING id`, value).Scan(&id); err != nil {
		return "", err
	}
	return id, nil
}

func resolveStore(ctx context.Context, pool *pgxpool.Pool, value string) (string, string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", "", nil
	}
	if id, err := uuid.Parse(value); err == nil {
		var tenantID string
		if err := pool.QueryRow(ctx, `SELECT COALESCE(tenant_id::text,'') FROM stores WHERE id = $1`, id).Scan(&tenantID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return "", "", errors.New("toko dengan id tersebut belum ada di database pusat")
			}
			return "", "", err
		}
		return id.String(), tenantID, nil
	}
	var id, tenantID string
	if err := pool.QueryRow(ctx, `SELECT id, COALESCE(tenant_id::text,'') FROM stores WHERE lower(trim(store_name)) = lower(trim($1)) OR lower(code) = lower(trim($1)) LIMIT 1`, value).Scan(&id, &tenantID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", errors.New("toko \"" + value + "\" belum ada di database pusat")
		}
		return "", "", err
	}
	return id, tenantID, nil
}

func profilePhotoValue(value *string) string {
	if value == nil {
		return ""
	}

	return strings.TrimSpace(*value)
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func itoa(value int) string { return strconv.Itoa(value) }

func jsonID(raw []byte) string {
	var parsed map[string]any
	_ = json.Unmarshal(raw, &parsed)
	if id, ok := parsed["id"].(string); ok {
		return id
	}
	return ""
}

func friendlyPGError(err error) string {
	if err == nil {
		return ""
	}
	message := err.Error()
	if strings.Contains(message, "users_email_key") {
		return "Email sudah digunakan."
	}
	if strings.Contains(message, "users_username_key") {
		return "Username sudah digunakan."
	}
	if strings.Contains(message, "users_status_check") || strings.Contains(message, "users_salary_period_check") {
		return "Status atau periode gaji tidak valid."
	}
	if strings.Contains(message, "duplicate key") {
		return "Data sudah digunakan."
	}
	return message
}
