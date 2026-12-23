package branch

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// SyncRoleToBranches meneruskan role dan izinnya dari database pusat ke semua
// database cabang yang aktif. Dipanggil setelah Utility menyimpan izin, atau
// setelah role dibuat, diubah, atau dihapus di pusat.
func (m *Manager) SyncRoleToBranches(ctx context.Context, roleID string, deleted bool) error {
	roleID = strings.TrimSpace(roleID)
	if m == nil || !m.Ready() || roleID == "" || m.cfg.Mode != "database" {
		return nil
	}

	branches, err := m.List(ctx)
	if err != nil {
		return err
	}

	var firstErr error
	remember := func(e error, info BranchInfo) {
		if e == nil {
			return
		}
		m.logger.Warn("sinkron role ke cabang gagal", "store_id", info.StoreID, "role_id", roleID, "err", e)
		if firstErr == nil {
			firstErr = e
		}
	}

	for _, info := range branches {
		if info.Status != "active" || !strings.EqualFold(info.Mode, "database") {
			continue
		}

		branchStore, parseErr := uuid.Parse(info.StoreID)
		if parseErr != nil {
			continue
		}

		pool, routed, poolErr := m.Pool(ctx, branchStore)
		if poolErr != nil {
			remember(poolErr, info)
			continue
		}
		if !routed || pool == nil {
			continue
		}

		if deleted {
			remember(deleteRoleRow(ctx, pool, roleID), info)
			continue
		}

		remember(m.ensureRole(ctx, pool, roleID), info)
	}

	if err := m.SyncBackofficeUsers(ctx); err != nil && firstErr == nil {
		firstErr = err
	}

	return firstErr
}

// SyncAllRolesToBranches menyalin ulang seluruh role pusat beserta izinnya ke
// semua cabang aktif. Berguna untuk memperbaiki cabang yang izinnya sudah
// terlanjur tidak sinkron.
func (m *Manager) SyncAllRolesToBranches(ctx context.Context) error {
	if m == nil || !m.Ready() || m.cfg.Mode != "database" {
		return nil
	}

	rows, err := m.central.Query(ctx, `SELECT id::text FROM roles`)
	if err != nil {
		return err
	}
	defer rows.Close()

	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()

	var firstErr error
	for _, id := range ids {
		if err := m.SyncRoleToBranches(ctx, id, false); err != nil && firstErr == nil {
			firstErr = err
		}
	}

	return firstErr
}

func deleteRoleRow(ctx context.Context, pool *pgxpool.Pool, roleID string) error {
	if _, err := pool.Exec(ctx, `DELETE FROM role_permissions WHERE role_id = $1::uuid`, roleID); err != nil {
		return err
	}

	// Role yang masih dipakai user cabang akan ditolak oleh foreign key;
	// biarkan saja karena pusat juga menolak menghapus role yang masih dipakai.
	_, err := pool.Exec(ctx, `DELETE FROM roles WHERE id = $1::uuid`, roleID)

	return err
}