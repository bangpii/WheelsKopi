package api

// Hak lihat Daily Spend.
//
// Role "terbatas" (penjual) hanya melihat Daily Spend yang diinput sesama role
// terbatas di tokonya; input Backoffice/Owner/Administrator tidak ikut terkirim.
// Bawaan: divisi selain Backoffice terbatas. Bisa diubah per role di Utility.
// Aturan yang sama di lib/role-limits.ts.

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/auth"
)

const spendRestrictedSQL = `
	SELECT u.id::text FROM users u
	LEFT JOIN roles r ON r.id = u.role_id
	WHERE lower(COALESCE(r.name, '')) NOT IN ('administrator', 'owner')
		AND lower(COALESCE(r.name, '')) NOT LIKE 'owner %'
		AND NOT EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
			WHERE rp.role_id = u.role_id AND p.key = 'daily-spend-scope_all')
		AND (COALESCE(r.division, 'penjualan') <> 'backoffice'
			OR EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
				WHERE rp.role_id = u.role_id AND p.key = 'daily-spend-scope_penjual'))`

// spendScope mengembalikan restricted=true beserta id user yang inputannya boleh dilihat.
func (h *Handler) spendScope(ctx context.Context, claim *auth.Claims) (bool, []string, error) {
	if claim == nil || isCentralRole(claim.Role) || isBranchOwner(claim.Role) || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		return false, nil, nil
	}
	rows, err := h.deps.DB.Pool().Query(ctx, spendRestrictedSQL)
	if err != nil {
		return false, nil, err
	}
	defer rows.Close()
	ids, restricted := []string{}, false
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return false, nil, err
		}
		ids = append(ids, id)
		restricted = restricted || id == claim.UserID
	}
	return restricted, ids, rows.Err()
}

// spendVisible: role terbatas tidak boleh mengubah/menghapus input yang tidak bisa ia lihat.
func (h *Handler) spendVisible(ctx context.Context, pool *pgxpool.Pool, claim *auth.Claims, id string) (bool, error) {
	restricted, ids, err := h.spendScope(ctx, claim)
	if err != nil || !restricted {
		return err == nil, err
	}
	var found bool
	err = pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM daily_spends ds
		JOIN daily_spend_sections sec ON sec.id = ds.section_id
		WHERE ds.id::text = $1 AND sec.created_by::text = ANY($2) AND sec.store_id::text = $3)`,
		id, ids, claim.StoreID).Scan(&found)

	return found, err
}
