package api

// Pilihan Stock Owner tambahan per cabang untuk Purchase Order.

import (
	"context"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

const stockOwnerSQL = `
CREATE TABLE IF NOT EXISTS stock_owner_options (
	store_key  text NOT NULL,
	name       text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_owner_options_key ON stock_owner_options (store_key, lower(name));
ALTER TABLE stock_owner_options ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;`

// stockOwnerContext: user cabang hanya boleh mengelola daftar tokonya sendiri.
func (h *Handler) stockOwnerContext(w http.ResponseWriter, r *http.Request, store string) (*pgxpool.Pool, string, bool) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return nil, "", false
	}
	pool := h.deps.DB.Pool()
	key := strings.ToLower(strings.TrimSpace(store))
	if !isCentralRole(claim.Role) {
		if err := pool.QueryRow(r.Context(), `SELECT lower(trim(s.store_name)) FROM users u
			JOIN stores s ON s.id = u.store_id WHERE u.id = $1::uuid`, claim.UserID).Scan(&key); err != nil {
			writeError(w, http.StatusForbidden, "forbidden", "Toko akun Anda tidak ditemukan.")
			return nil, "", false
		}
	}
	if key == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Pilih toko terlebih dahulu.")
		return nil, "", false
	}
	if _, err := pool.Exec(r.Context(), stockOwnerSQL); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return nil, "", false
	}

	return pool, key, true
}

func (h *Handler) canManageStockOwner(ctx context.Context, userID, role string) bool {
	if isCentralRole(role) || isBranchOwner(role) {
		return true
	}
	var allowed bool
	_ = h.deps.DB.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users u
		JOIN role_permissions rp ON rp.role_id = u.role_id
		JOIN permissions p ON p.id = rp.permission_id
		WHERE u.id = $1::uuid AND p.key IN ('purchase-order_input', 'purchase-order_edit'))`, userID).Scan(&allowed)

	return allowed
}

func (h *Handler) handleListStockOwners(w http.ResponseWriter, r *http.Request) {
	pool, key, ok := h.stockOwnerContext(w, r, r.URL.Query().Get("store"))
	if !ok {
		return
	}
	rows, err := pool.Query(r.Context(), `SELECT name, hidden FROM stock_owner_options WHERE store_key = $1 ORDER BY created_at, name`, key)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	defer rows.Close()
	names, hidden := []string{}, []string{}
	for rows.Next() {
		var name string
		var isHidden bool
		if err := rows.Scan(&name, &isHidden); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if isHidden {
			hidden = append(hidden, name)
		} else {
			names = append(names, name)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": names, "hidden": hidden})
}

// handleChangeStockOwner menambah (POST) atau menghapus (DELETE) satu pilihan.
func (h *Handler) handleChangeStockOwner(w http.ResponseWriter, r *http.Request) {
	body, err := decodeMap(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	pool, key, ok := h.stockOwnerContext(w, r, asString(body["store"]))
	if !ok {
		return
	}
	claim, _ := claims(r)
	if !h.canManageStockOwner(r.Context(), claim.UserID, claim.Role) {
		writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses untuk aksi ini.")
		return
	}
	name := strings.TrimSpace(asString(body["name"]))
	if name == "" || len(name) > 80 {
		writeError(w, http.StatusBadRequest, "validation_error", "Nama Stock Owner wajib diisi (maks. 80 karakter).")
		return
	}
	// Menambah kembali nama yang disembunyikan akan menampilkannya lagi.
	query := `INSERT INTO stock_owner_options (store_key, name) VALUES ($1, $2)
		ON CONFLICT (store_key, lower(name)) DO UPDATE SET hidden = false`
	if r.Method == http.MethodDelete {
		query = `DELETE FROM stock_owner_options WHERE store_key = $1 AND lower(name) = lower($2)`
		// hide=true: pilihan bawaan disembunyikan, khusus Administrator/Owner.
		if hide, _ := body["hide"].(bool); hide {
			if !isCentralRole(claim.Role) && !isBranchOwner(claim.Role) {
				writeError(w, http.StatusForbidden, "forbidden", "Pilihan bawaan hanya bisa dihapus Administrator/Owner.")
				return
			}
			query = `INSERT INTO stock_owner_options (store_key, name, hidden) VALUES ($1, $2, true)
				ON CONFLICT (store_key, lower(name)) DO UPDATE SET hidden = true`
		}
	}
	if _, err := pool.Exec(r.Context(), query, key, name); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	h.broadcast("store-pos", map[string]string{})
	writeJSON(w, http.StatusOK, map[string]any{"data": name})
}
