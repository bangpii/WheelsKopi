package api

import (
	"net/http"
)

// requirePermission membatasi mutasi berdasarkan permission user_* di database pusat.
// Administrator/Owner selalu lolos. Berlaku untuk semua cabang (bukan hanya pusat).
func (h *Handler) requirePermission(module, action string) func(http.Handler) http.Handler {
	key := module + "_" + action
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claim, ok := claims(r)
			if !ok {
				writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
				return
			}
			if isCentralRole(claim.Role) {
				next.ServeHTTP(w, r)
				return
			}
			if h.deps.DB == nil || h.deps.DB.Pool() == nil {
				writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
				return
			}
			var allowed bool
			err := h.deps.DB.Pool().QueryRow(r.Context(), `
				SELECT EXISTS (
					SELECT 1
					FROM users u
					JOIN role_permissions rp ON rp.role_id = u.role_id
					JOIN permissions p ON p.id = rp.permission_id
					WHERE u.id = $1::uuid AND p.key = $2
				)`, claim.UserID, key).Scan(&allowed)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "permission_check_failed", "Gagal memeriksa permission.")
				return
			}
			if !allowed {
				writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses untuk aksi ini.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
