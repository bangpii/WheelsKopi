package api

import (
	"encoding/json"
	"net/http"
)

// handleMyRoleFromCentral mengembalikan role milik user yang sedang login
// beserta izinnya, dibaca dari database PUSAT.
//
// Role dan izin dikelola di pusat lewat Utility (endpoint /roles dilayani
// database pusat), jadi pusat adalah sumber kebenarannya. Dengan membaca dari
// pusat, user cabang selalu mendapat izin terbaru tanpa bergantung pada salinan
// role_permissions di database cabang. Bentuk responsnya sama dengan
// handleMyRole: {"data": [ {id, name, ..., permissions: [...]} ]}.
//
// Bila pusat tidak bisa dibaca atau user tidak ditemukan, handler lama
// (handleMyRole, membaca database cabang) dipakai sebagai cadangan.
func (h *Handler) handleMyRoleFromCentral(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}

	if h.deps.DB == nil || h.deps.DB.Pool() == nil {
		h.handleMyRole(w, r)
		return
	}

	var raw []byte
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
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
		) t`, claim.UserID).Scan(&raw)

	if err != nil || len(raw) == 0 || string(raw) == "[]" {
		h.handleMyRole(w, r)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}