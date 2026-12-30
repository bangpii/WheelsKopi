package branch

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Divisi user: Penjualan dan Backoffice.
//
//   - <toko>_penjualan.users : tetap berisi semua user cabang (dibutuhkan foreign
//     key transaksi), dibedakan lewat kolom division.
//   - <toko>_barang.users    : tabel khusus user Backoffice cabang itu.
//
// Login tetap dicek di database pusat, jadi tabel di _barang tidak menyimpan
// password.

// Migrasi yang juga diterapkan ke pusat dan cabang lama saat server start.
// Semuanya harus aman dijalankan berulang.
var startupMigrations = []string{
	"000014_role_division.up.sql",
	"000015_sellout_no_approval.up.sql",
	"000016_account_capitals.up.sql",
	"000017_bonus_gaji.up.sql",
	"000018_sales_orders.up.sql",
	"000019_sellout_item_cost.up.sql",
	"000020_absensi.up.sql",
	"000021_divisi_mekanik.up.sql",
	"000022_owner_cabang.up.sql",
	"000024_trade_exchange.up.sql",
	"000025_trade_extras.up.sql",
	"000027_activity_logs.up.sql",
	"000028_auth_sessions.up.sql",
	"000029_supplier_terms.up.sql",
}

var backofficeMu sync.Mutex

const backofficeTableSQL = `
CREATE TABLE IF NOT EXISTS public.users (
	id         uuid PRIMARY KEY,
	tenant_id  uuid,
	store_id   uuid,
	role_id    uuid,
	role_name  text NOT NULL DEFAULT '',
	division   text NOT NULL DEFAULT 'backoffice',
	name       text NOT NULL,
	email      text NOT NULL,
	username   text NOT NULL,
	phone      text,
	status     text NOT NULL DEFAULT 'Aktif',
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
)`

// ApplyDivisions menjalankan startupMigrations, menyiapkan kolom divisi di pusat dan semua cabang yang sudah
// ada, lalu mengisi tabel user Backoffice. Aman dipanggil setiap server start.
func (m *Manager) ApplyDivisions(ctx context.Context) error {
	if !m.Ready() {
		return nil
	}

	scripts := make([]string, 0, len(startupMigrations))
	for _, name := range startupMigrations {
		content, err := os.ReadFile(filepath.Join(m.migrationsPath, name))
		if err != nil {
			return fmt.Errorf("baca %s: %w", name, err)
		}
		scripts = append(scripts, string(content))
	}

	// Tiap file dijalankan sendiri supaya satu yang gagal tidak membatalkan yang lain.
	apply := func(pool *pgxpool.Pool) error {
		var failed []error
		for i, script := range scripts {
			// Tanpa argumen, pgx mengizinkan beberapa perintah dalam satu Exec.
			if _, err := pool.Exec(ctx, script); err != nil {
				failed = append(failed, fmt.Errorf("%s: %w", startupMigrations[i], err))
			}
		}
		return errors.Join(failed...)
	}

	// Kegagalan di pusat tidak boleh menghalangi migrasi cabang.
	centralErr := apply(m.central)
	if centralErr != nil {
		m.logger.Warn("migrasi pusat gagal", "err", centralErr)
	}

	// Role "Owner" (akses penuh) hanya dibuat di pusat; cabang menyalinnya lewat
	// sinkron role di bawah, sehingga id-nya sama di semua database.
	if _, err := m.central.Exec(ctx, `
		INSERT INTO roles (name, is_system)
		SELECT 'Owner', true WHERE NOT EXISTS (SELECT 1 FROM roles WHERE lower(name) = 'owner')`); err != nil {
		centralErr = errors.Join(centralErr, fmt.Errorf("buat role Owner: %w", err))
	}

	if m.cfg.Mode != "database" {
		return centralErr
	}

	branches, err := m.List(ctx)
	if err != nil {
		return err
	}

	for _, info := range branches {
		storeID, parseErr := uuid.Parse(info.StoreID)
		if parseErr != nil || info.Status != "active" || !strings.EqualFold(info.Mode, "database") {
			continue
		}

		pool, routed, err := m.Pool(ctx, storeID)
		if err == nil && routed && pool != nil {
			err = apply(pool)
		}
		if err != nil {
			m.logger.Warn("migrasi cabang gagal", "store_id", info.StoreID, "err", err)
		}
	}

	// Menyalin role (beserta divisinya) ke cabang, lalu mengisi tabel Backoffice.
	return errors.Join(centralErr, m.SyncAllRolesToBranches(ctx))
}

// SyncBackofficeUsers menyamakan tabel users di setiap database _barang dengan
// user Backoffice cabang tersebut di database pusat. Isinya dibangun ulang,
// sehingga tambah, hapus, pindah cabang, dan ganti role tertangani sekaligus.
func (m *Manager) SyncBackofficeUsers(ctx context.Context) error {
	if !m.Ready() || m.cfg.Mode != "database" {
		return nil
	}

	backofficeMu.Lock()
	defer backofficeMu.Unlock()

	branches, err := m.List(ctx)
	if err != nil {
		return err
	}

	var firstErr error
	for _, info := range branches {
		storeID, parseErr := uuid.Parse(info.StoreID)
		if parseErr != nil || info.Status != "active" || info.StockDatabaseName == "" {
			continue
		}

		if err := m.syncBackofficeStore(ctx, storeID, info.StockDatabaseName); err != nil {
			m.logger.Warn("sinkron user backoffice gagal", "store_id", info.StoreID, "database", info.StockDatabaseName, "err", err)
			if firstErr == nil {
				firstErr = err
			}
		}
	}

	return firstErr
}

type backofficeUser struct {
	values []any
}

func (m *Manager) syncBackofficeStore(ctx context.Context, storeID uuid.UUID, stockName string) error {
	rows, err := m.central.Query(ctx, `
		SELECT u.id, u.tenant_id, u.store_id, u.role_id, r.name, r.division,
		       u.name, u.email, u.username, u.phone, u.status, u.created_at, u.updated_at
		FROM users u
		JOIN roles r ON r.id = u.role_id
		WHERE u.store_id = $1 AND r.division = 'backoffice'
		  AND lower(r.name) NOT IN ('administrator', 'owner')`, storeID)
	if err != nil {
		return err
	}
	defer rows.Close()

	var users []backofficeUser
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return err
		}
		users = append(users, backofficeUser{values: values})
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()

	pool, err := m.openDatabasePool(ctx, stockName)
	if err != nil {
		return err
	}
	defer pool.Close()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, backofficeTableSQL); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM public.users`); err != nil {
		return err
	}
	for _, user := range users {
		if _, err := tx.Exec(ctx, `
			INSERT INTO public.users (id, tenant_id, store_id, role_id, role_name, division,
				name, email, username, phone, status, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`, user.values...); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}
