package branch

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Sinkronisasi user pusat -> database cabang.
//
// Aturan:
//   - Login tetap dicek di database pusat.
//   - Database cabang hanya berisi user milik cabang itu (store_id = cabang).
//   - Administrator/Owner pusat TIDAK disalin saat provisioning. Mereka baru
//     ditambahkan (EnsureActor) saat benar-benar bekerja di cabang lewat
//     "switch cabang", karena kolom created_by/user_id pada tabel transaksi
//     cabang punya foreign key ke users.

// actorSeen mencegah pengecekan berulang: kunci "storeID:userID".
var actorSeen sync.Map

func isCentralRoleName(role string) bool {
	return strings.EqualFold(role, "Administrator") || strings.EqualFold(role, "Owner")
}

func forgetActor(storeID, userID string) {
	actorSeen.Delete(storeID + ":" + userID)
}

// TrimBranchUsers membuang user yang bukan milik cabang dari database cabang.
// Dipanggil setelah provisioning selesai. Hanya berlaku di mode "database".
func (m *Manager) TrimBranchUsers(ctx context.Context, storeID uuid.UUID) error {
	if m == nil || !m.Ready() || m.cfg.Mode != "database" {
		return nil
	}

	pool, routed, err := m.Pool(ctx, storeID)
	if err != nil {
		return err
	}
	if !routed || pool == nil {
		return nil
	}

	_, err = pool.Exec(ctx, `DELETE FROM users WHERE store_id IS DISTINCT FROM $1::uuid`, storeID)
	return err
}

// EnsureActor memastikan baris user (mis. Administrator pusat) ada di database
// cabang sebelum ia menulis data di sana, agar foreign key created_by terpenuhi.
func (m *Manager) EnsureActor(ctx context.Context, storeID uuid.UUID, pool *pgxpool.Pool, userID string) error {
	userID = strings.TrimSpace(userID)
	if m == nil || !m.Ready() || pool == nil || userID == "" {
		return nil
	}

	key := storeID.String() + ":" + userID
	if _, ok := actorSeen.Load(key); ok {
		return nil
	}

	var exists bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1::uuid)`, userID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		if err := m.copyUserRow(ctx, pool, userID); err != nil {
			return err
		}
	}

	actorSeen.Store(key, struct{}{})
	return nil
}

// SyncUserToBranches meneruskan perubahan satu user di pusat ke database cabang.
//   - User milik cabang X          -> di-upsert ke database cabang X saja.
//   - Administrator/Owner pusat    -> hanya diperbarui di cabang yang sudah memilikinya.
//   - Selain itu / user dihapus    -> dibuang dari database cabang.
func (m *Manager) SyncUserToBranches(ctx context.Context, userID string, deleted bool) error {
	userID = strings.TrimSpace(userID)
	if m == nil || !m.Ready() || userID == "" || m.cfg.Mode != "database" {
		return nil
	}

	var userStore *string
	var roleName string

	if !deleted {
		err := m.central.QueryRow(ctx, `
			SELECT u.store_id::text, COALESCE(r.name, '')
			FROM users u
			LEFT JOIN roles r ON r.id = u.role_id
			WHERE u.id = $1::uuid`, userID).Scan(&userStore, &roleName)
		if errors.Is(err, pgx.ErrNoRows) {
			deleted = true
		} else if err != nil {
			return err
		}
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
		m.logger.Warn("sinkron user ke cabang gagal", "store_id", info.StoreID, "user_id", userID, "err", e)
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

		switch {
		case deleted:
			remember(deleteUserRow(ctx, pool, info.StoreID, userID), info)

		case userStore != nil && strings.EqualFold(*userStore, info.StoreID):
			remember(m.copyUserRow(ctx, pool, userID), info)
			actorSeen.Store(info.StoreID+":"+userID, struct{}{})

		case isCentralRoleName(roleName):
			var exists bool
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1::uuid)`, userID).Scan(&exists); err != nil {
				remember(err, info)
				continue
			}
			if exists {
				remember(m.copyUserRow(ctx, pool, userID), info)
			}

		default:
			remember(deleteUserRow(ctx, pool, info.StoreID, userID), info)
		}
	}

	if err := m.SyncBackofficeUsers(ctx); err != nil && firstErr == nil {
		firstErr = err
	}

	return firstErr
}

func deleteUserRow(ctx context.Context, pool *pgxpool.Pool, storeID, userID string) error {
	forgetActor(storeID, userID)
	_, err := pool.Exec(ctx, `DELETE FROM users WHERE id = $1::uuid`, userID)
	return err
}

// copyUserRow menyalin satu user (beserta role-nya) dari pusat ke cabang.
func (m *Manager) copyUserRow(ctx context.Context, pool *pgxpool.Pool, userID string) error {
	var roleID *string
	err := m.central.QueryRow(ctx, `SELECT role_id::text FROM users WHERE id = $1::uuid`, userID).Scan(&roleID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	if roleID != nil && strings.TrimSpace(*roleID) != "" {
		if err := m.ensureRole(ctx, pool, *roleID); err != nil {
			return fmt.Errorf("salin role user: %w", err)
		}
	}

	return m.copyRow(ctx, pool, "users", userID)
}

// ensureRole menyalin role beserta izinnya agar users.role_id valid di cabang.
//
// Izin dicocokkan lewat kolom "key" (mis. "dashboard_view"), bukan lewat id.
// Tabel permissions tidak ikut disinkronkan otomatis dan barisnya dibuat
// dengan UUID acak di pusat, sehingga id yang sama belum tentu ada di cabang.
func (m *Manager) ensureRole(ctx context.Context, pool *pgxpool.Pool, roleID string) error {
	if err := m.copyRow(ctx, pool, "roles", roleID); err != nil {
		return err
	}

	rows, err := m.central.Query(ctx, `
		SELECT p.key, COALESCE(p.module, ''), COALESCE(p.action, ''), COALESCE(p.label, '')
		FROM role_permissions rp
		JOIN permissions p ON p.id = rp.permission_id
		WHERE rp.role_id = $1::uuid`, roleID)
	if err != nil {
		return err
	}
	defer rows.Close()

	keys := make([]string, 0)
	modules := make([]string, 0)
	actions := make([]string, 0)
	labels := make([]string, 0)
	for rows.Next() {
		var key, module, action, label string
		if err := rows.Scan(&key, &module, &action, &label); err != nil {
			return err
		}
		keys = append(keys, key)
		modules = append(modules, module)
		actions = append(actions, action)
		labels = append(labels, label)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if len(keys) > 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO permissions (key, module, action, label)
			SELECT k, mo, ac, la
			FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS t(k, mo, ac, la)
			ON CONFLICT (key) DO NOTHING`, keys, modules, actions, labels); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(ctx, `DELETE FROM role_permissions WHERE role_id = $1::uuid`, roleID); err != nil {
		return err
	}

	if len(keys) > 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO role_permissions (role_id, permission_id)
			SELECT $1::uuid, p.id FROM permissions p WHERE p.key = ANY($2::text[])
			ON CONFLICT DO NOTHING`, roleID, keys); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

// copyRow meng-upsert satu baris (kunci kolom "id") dari pusat ke cabang,
// hanya untuk kolom yang ada di kedua database.
func (m *Manager) copyRow(ctx context.Context, pool *pgxpool.Pool, table, id string) error {
	qualified := pgx.Identifier{"public", table}.Sanitize()

	sourceCols, err := tableColumns(ctx, m.central, qualified)
	if err != nil {
		return fmt.Errorf("baca kolom pusat %s: %w", table, err)
	}
	targetCols, err := tableColumns(ctx, pool, qualified)
	if err != nil {
		return fmt.Errorf("baca kolom cabang %s: %w", table, err)
	}

	cols := sharedColumns(sourceCols, targetCols)
	if len(cols) == 0 || !hasColumn(cols, "id") {
		return fmt.Errorf("kolom id tidak tersedia untuk %s", table)
	}

	rows, err := m.central.Query(ctx, fmt.Sprintf(
		`SELECT %s FROM %s WHERE id = $1::uuid`, quoteColumns(cols), qualified), id)
	if err != nil {
		return err
	}
	defer rows.Close()

	if !rows.Next() {
		return rows.Err()
	}

	values, err := rows.Values()
	if err != nil {
		return err
	}
	rows.Close()

	placeholders := make([]string, len(cols))
	updates := make([]string, 0, len(cols))
	for i, col := range cols {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
		if col == "id" {
			continue
		}
		ident := pgx.Identifier{col}.Sanitize()
		updates = append(updates, ident+" = EXCLUDED."+ident)
	}

	query := fmt.Sprintf(
		`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (id) DO UPDATE SET %s`,
		qualified, quoteColumns(cols), strings.Join(placeholders, ", "), strings.Join(updates, ", "))

	_, err = pool.Exec(ctx, query, values...)
	return err
}