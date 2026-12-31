package api

// Pilihan "Diterima Oleh" di Sales Order: user aktif yang boleh membuka menu
// Sales Orders (Administrator/Owner selalu boleh).

import (
	"encoding/json"
	"net/http"
)

func (h *Handler) handleSalesReceivers(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	storeID := r.URL.Query().Get("store_id")
	if !isCentralRole(claim.Role) && claim.StoreID != "" {
		storeID = claim.StoreID
	}
	var raw []byte
	// Dibaca dari database pusat (sumber kebenaran user dan izin).
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.name), '[]'::json) FROM (
			SELECT u.id, u.name, COALESCE(ro.name, '') AS role
			FROM users u
			LEFT JOIN roles ro ON ro.id = u.role_id
			WHERE u.status = 'Aktif'
				AND (lower(ro.name) IN ('administrator', 'owner')
					OR ((lower(ro.name) LIKE 'owner %' OR EXISTS (
							SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
							WHERE rp.role_id = u.role_id AND p.key = 'sales-order_view'))
						AND ($1 = '' OR u.store_id IS NULL OR u.store_id::text = $1)))
		) t`, storeID).Scan(&raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}
