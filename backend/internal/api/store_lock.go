package api

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/google/uuid"

	"wheelskopi-backend/internal/auth"
)

// Kunci jaringan toko: toko yang "Aktif" hanya boleh mengubah Sellout dan
// Movement dari IP publiknya. Bila ada role yang dicentang, hanya role itu yang
// dikunci; bila tidak ada satu pun, semua akun yang terdaftar di toko dikunci.
// Administrator/Owner pusat tidak pernah dikunci. Semua data di database pusat.

type storeLock struct {
	ID     string   `json:"id"`
	Name   string   `json:"name,omitempty"`
	IPs    []string `json:"ips"`
	Active bool     `json:"active"`
}

type lockRole struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Locked bool   `json:"locked"`
}

func (h *Handler) mountStoreLock(r chi.Router) {
	user := r.With(h.deps.Auth.RequireAuth)
	admin := r.With(h.deps.Auth.RequireAuth, h.deps.Auth.RequireRole(auth.RoleAdministrator))
	user.Get("/store-lock/status", h.handleStoreLockStatus)
	admin.Get("/store-lock/settings", h.handleGetStoreLock)
	admin.Put("/store-lock/settings", h.handlePutStoreLock)
}

var devIP struct {
	sync.Mutex
	value string
	at    time.Time
}

// devPublicIP: saat development, browser dan backend ada di mesin/WiFi yang
// sama sehingga yang terbaca ::1 atau 192.168.x. Pakai IP publik koneksi ini.
func devPublicIP() string {
	devIP.Lock()
	defer devIP.Unlock()
	if time.Since(devIP.at) < 10*time.Second {
		return devIP.value
	}
	devIP.at, devIP.value = time.Now(), ""
	client := http.Client{Timeout: 3 * time.Second}
	res, err := client.Get("https://api.ipify.org")
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 64))
	if err != nil {
		return ""
	}
	if addr, err := netip.ParseAddr(strings.TrimSpace(string(body))); err == nil {
		devIP.value = addr.String()
	}
	return devIP.value
}

type peerAddrKey struct{}

// KeepPeerAddr menyimpan alamat koneksi asli sebelum middleware.RealIP
// menimpanya dengan isi header yang bisa dipalsukan pengirim.
func KeepPeerAddr(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), peerAddrKey{}, r.RemoteAddr)))
	})
}

// clientIP hanya mempercayai X-Forwarded-For bila request datang dari proxy
// lokal (ngrok/nginx), supaya header tidak bisa dipalsukan dari luar.
func clientIP(r *http.Request) string {
	remote := r.RemoteAddr
	if peer, ok := r.Context().Value(peerAddrKey{}).(string); ok {
		remote = peer
	}
	host, _, err := net.SplitHostPort(remote)
	if err != nil {
		host = remote
	}
	addr, err := netip.ParseAddr(host)
	if err == nil && (addr.IsLoopback() || addr.IsPrivate()) {
		parts := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
		if last, err := netip.ParseAddr(strings.TrimSpace(parts[len(parts)-1])); err == nil {
			return last.Unmap().String()
		}
		// Proxy yang hanya mengirim X-Real-IP (mis. sebagian konfigurasi nginx).
		if real, err := netip.ParseAddr(strings.TrimSpace(r.Header.Get("X-Real-IP"))); err == nil {
			return real.Unmap().String()
		}
		if os.Getenv("APP_ENV") == "development" {
			if public := devPublicIP(); public != "" {
				return public
			}
		}
	}
	if err == nil {
		return addr.Unmap().String()
	}
	return host
}

func parseIPRule(value string) (netip.Prefix, error) {
	if strings.Contains(value, "/") {
		return netip.ParsePrefix(value)
	}
	addr, err := netip.ParseAddr(value)
	if err != nil {
		return netip.Prefix{}, err
	}
	return netip.PrefixFrom(addr, addr.BitLen()), nil
}

func ipAllowed(ip string, rules []string) bool {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return false
	}
	for _, rule := range rules {
		if prefix, err := parseIPRule(rule); err == nil && prefix.Contains(addr) {
			return true
		}
	}
	return false
}

// storeLocked: true bila toko user aktif dikunci dan IP-nya berbeda.
// User tanpa toko hanya terkunci bila rolenya dicentang; ia lolos dari salah
// satu IP toko aktif.
func (h *Handler) storeLocked(ctx context.Context, claim *auth.Claims, ip string) (bool, error) {
	if isCentralRole(claim.Role) {
		return false, nil
	}
	pool := h.deps.DB.Pool()
	var anyRole, roleChecked bool
	err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM store_lock_roles),
		EXISTS (SELECT 1 FROM users u JOIN store_lock_roles l ON l.role_id = u.role_id WHERE u.id = $1::uuid)`,
		claim.UserID).Scan(&anyRole, &roleChecked)
	if err != nil {
		return false, err
	}
	if anyRole && !roleChecked || !anyRole && claim.StoreID == "" {
		return false, nil
	}
	rows, err := pool.Query(ctx, `SELECT ips FROM store_network_locks
		WHERE active AND ($1 = '' OR store_id::text = $1)
		AND store_id NOT IN (SELECT id FROM stores WHERE lower(trim(store_name)) = 'wheelskopi')`, claim.StoreID)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	found := false
	for rows.Next() {
		var ips []string
		if err := rows.Scan(&ips); err != nil {
			return false, err
		}
		if ipAllowed(ip, ips) {
			return false, nil
		}
		found = true
	}
	return found, rows.Err()
}

// requireStoreNetwork menolak perubahan Sellout/Movement dari luar jaringan toko.
func (h *Handler) requireStoreNetwork(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claim, ok := claims(r)
		if !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
			return
		}
		ip := clientIP(r)
		locked, err := h.storeLocked(r.Context(), claim, ip)
		if err != nil {
			h.deps.Logger.Error("cek kunci jaringan toko", "err", err)
			writeError(w, http.StatusInternalServerError, "store_lock_failed", "Gagal memeriksa jaringan toko.")
			return
		}
		if locked {
			subject := "Sellout"
			if strings.Contains(r.URL.Path, "/movements") {
				subject = "Movement"
			}
			h.deps.Logger.Warn("ditolak: di luar jaringan toko", "menu", subject, "user", claim.UserID, "ip", ip)
			writeError(w, http.StatusForbidden, "outside_store_network", subject+" terkunci. Gunakan internet toko.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) handleStoreLockStatus(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	ip := clientIP(r)
	locked, err := h.storeLocked(r.Context(), claim, ip)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "store_lock_failed", "Gagal memeriksa jaringan toko.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"locked": locked, "ip": ip})
}

func (h *Handler) handleGetStoreLock(w http.ResponseWriter, r *http.Request) {
	ctx, pool := r.Context(), h.deps.DB.Pool()
	fail := func(err error) {
		h.deps.Logger.Error("baca kunci jaringan toko", "err", err)
		writeError(w, http.StatusInternalServerError, "store_lock_failed", "Gagal memuat pengaturan.")
	}
	stores, roles := []storeLock{}, []lockRole{}

	rows, err := pool.Query(ctx, `SELECT s.id::text, s.store_name, COALESCE(l.ips, '{}'), COALESCE(l.active, false)
		FROM stores s LEFT JOIN store_network_locks l ON l.store_id = s.id
		WHERE lower(trim(s.store_name)) <> 'wheelskopi' ORDER BY s.store_name`)
	if err != nil {
		fail(err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var s storeLock
		if err := rows.Scan(&s.ID, &s.Name, &s.IPs, &s.Active); err != nil {
			fail(err)
			return
		}
		stores = append(stores, s)
	}
	if err := rows.Err(); err != nil {
		fail(err)
		return
	}

	roleRows, err := pool.Query(ctx, `SELECT r.id::text, r.name, l.role_id IS NOT NULL
		FROM roles r LEFT JOIN store_lock_roles l ON l.role_id = r.id
		WHERE lower(r.name) NOT IN ('administrator', 'owner') ORDER BY r.name`)
	if err != nil {
		fail(err)
		return
	}
	defer roleRows.Close()
	for roleRows.Next() {
		var role lockRole
		if err := roleRows.Scan(&role.ID, &role.Name, &role.Locked); err != nil {
			fail(err)
			return
		}
		roles = append(roles, role)
	}
	if err := roleRows.Err(); err != nil {
		fail(err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"myIp": clientIP(r), "stores": stores, "roles": roles})
}

func (h *Handler) handlePutStoreLock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Stores  []storeLock `json:"stores"`
		RoleIDs []string    `json:"roleIds"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Data tidak valid.")
		return
	}
	for _, s := range body.Stores {
		if _, err := uuid.Parse(s.ID); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_store", "ID toko tidak valid.")
			return
		}
		for _, ip := range s.IPs {
			if _, err := parseIPRule(ip); err != nil {
				writeError(w, http.StatusBadRequest, "invalid_ip", "IP tidak valid: "+ip)
				return
			}
		}
		if s.Active && len(s.IPs) == 0 {
			writeError(w, http.StatusBadRequest, "empty_ip", "Toko yang dikunci wajib punya IP.")
			return
		}
	}

	ctx := r.Context()
	fail := func(err error) {
		h.deps.Logger.Error("simpan kunci jaringan toko", "err", err)
		writeError(w, http.StatusInternalServerError, "store_lock_failed", "Gagal menyimpan pengaturan.")
	}
	tx, err := h.deps.DB.Pool().Begin(ctx)
	if err != nil {
		fail(err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	for _, s := range body.Stores {
		ips := append([]string{}, s.IPs...)
		if _, err := tx.Exec(ctx, `INSERT INTO store_network_locks (store_id, ips, active)
			VALUES ($1::uuid, $2, $3)
			ON CONFLICT (store_id) DO UPDATE SET ips = $2, active = $3, updated_at = now()`,
			s.ID, ips, s.Active); err != nil {
			fail(err)
			return
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM store_lock_roles`); err != nil {
		fail(err)
		return
	}
	for _, id := range body.RoleIDs {
		if _, err := tx.Exec(ctx, `INSERT INTO store_lock_roles (role_id) VALUES ($1::uuid) ON CONFLICT DO NOTHING`, id); err != nil {
			fail(err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		fail(err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
