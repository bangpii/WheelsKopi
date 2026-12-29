package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"wheelskopi-backend/internal/auth"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type resetDataRequest struct {
	Confirm string `json:"confirm"`
}

// Toko pusat dikenali sama seperti saat menghapus toko: tenant "pusat" atau kode
// WK-PST-02. Nama "WheelsKopi" tetap diterima untuk data lama.
const centralStoreCondition = `(
	lower(trim(s.store_name)) = 'wheelskopi'
	OR upper(trim(s.code)) = 'WK-PST-02'
	OR EXISTS (SELECT 1 FROM tenants t WHERE t.id = s.tenant_id AND lower(t.slug) = 'pusat')
)`

// Tabel yang tidak dikosongkan sekaligus. Sebagian dibersihkan per baris di bawah.
var resetKeptTables = []string{
	"tenants", "stores", "users", "roles", "permissions", "role_permissions",
	"refresh_tokens", "auth_sessions", "branch_databases", "schema_migrations",
}

func (h *Handler) handleResetData(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	// Hanya Administrator: akun selain Administrator ikut terhapus.
	claim, _ := claims(r)
	if claim == nil || !strings.EqualFold(claim.Role, auth.RoleAdministrator) {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya Administrator yang boleh melakukan reset data.")
		return
	}

	var body resetDataRequest
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	if strings.TrimSpace(body.Confirm) != "HAPUS DATA" {
		writeError(w, http.StatusBadRequest, "invalid_confirm", "Ketik HAPUS DATA untuk konfirmasi.")
		return
	}

	// Sekali mulai, reset tidak boleh terputus hanya karena browser ditutup.
	ctx := context.WithoutCancel(r.Context())

	var hasCentral bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stores s WHERE `+centralStoreCondition+`)`).Scan(&hasCentral); err != nil {
		writeError(w, http.StatusInternalServerError, "reset_failed", err.Error())
		return
	}
	if !hasCentral {
		writeError(w, http.StatusConflict, "central_store_missing", "Store pusat (WheelsKopi) tidak ditemukan. Tidak ada data yang dihapus.")
		return
	}

	if h.deps.PauseSync != nil {
		defer h.deps.PauseSync()()
	}
	transferMu.Lock()
	defer transferMu.Unlock()

	// 1) Database cabang dihapus dulu, selagi catatan namanya masih ada di pusat.
	//    Bila gagal, data pusat belum disentuh dan reset bisa diulang.
	dropped, err := h.dropBranchDatabases(ctx, pool)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "branch_drop_failed",
			fmt.Sprintf("Gagal menghapus database cabang: %v. Database yang sudah terhapus: %s. Data pusat belum dihapus, silakan ulangi.",
				err, listOrNone(dropped)))
		return
	}

	// 2) Kosongkan database pusat dalam satu transaksi.
	if err := wipeCentralData(ctx, pool); err != nil {
		writeError(w, http.StatusInternalServerError, "reset_failed",
			fmt.Sprintf("Database cabang sudah terhapus (%s), tetapi data pusat gagal dihapus: %v. Silakan ulangi.", listOrNone(dropped), err))
		return
	}

	h.audit(ctx, claim.TenantID, claim.UserID, "reset_data", "system", "", "Reset data kecuali Administrator dan store WheelsKopi", map[string]any{"scope": "central", "databases": dropped})
	h.broadcast("system.reset", map[string]string{"scope": "central"})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "droppedDatabases": dropped})
}

func listOrNone(names []string) string {
	if len(names) == 0 {
		return "tidak ada"
	}
	return strings.Join(names, ", ")
}

// dropBranchDatabases menghapus database (atau schema) semua cabang yang tercatat.
func (h *Handler) dropBranchDatabases(ctx context.Context, pool *pgxpool.Pool) ([]string, error) {
	dropped := []string{}
	rows, err := pool.Query(ctx, `
		SELECT store_id, database_name, COALESCE(to_jsonb(b)->>'stock_database_name', '')
		FROM branch_databases b ORDER BY database_name`)
	if err != nil {
		return dropped, err
	}
	type target struct {
		storeID      uuid.UUID
		sales, stock string
	}
	targets, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (target, error) {
		var t target
		err := row.Scan(&t.storeID, &t.sales, &t.stock)
		return t, err
	})
	if err != nil {
		return dropped, err
	}
	if len(targets) > 0 && h.deps.Branch == nil {
		return dropped, fmt.Errorf("pengelola database cabang tidak aktif")
	}
	for _, t := range targets {
		if err := h.deps.Branch.Drop(ctx, t.storeID); err != nil {
			return dropped, fmt.Errorf("%s: %w", t.sales, err)
		}
		dropped = append(dropped, t.sales)
		if t.stock != "" {
			dropped = append(dropped, t.stock)
		}
	}
	return dropped, nil
}

func wipeCentralData(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '10s'`); err != nil {
		return err
	}

	// Semua tabel data dikosongkan, termasuk tabel fitur yang ditambahkan belakangan.
	var tables string
	if err := tx.QueryRow(ctx, `
		SELECT COALESCE(string_agg(format('%I.%I', schemaname, tablename), ', '), '')
		FROM pg_tables
		WHERE schemaname IN ('public', 'branch_sync') AND NOT (tablename::text = ANY($1::text[]))`,
		resetKeptTables).Scan(&tables); err != nil {
		return err
	}
	if tables != "" {
		// Tanpa CASCADE: bila ada tabel yang disimpan merujuk ke sini, batal.
		if _, err := tx.Exec(ctx, `TRUNCATE TABLE `+tables); err != nil {
			return err
		}
	}

	const notAdmin = `NOT IN (SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE lower(r.name) = 'administrator')`
	for _, statement := range []string{
		`DELETE FROM refresh_tokens WHERE user_id ` + notAdmin,
		`DELETE FROM auth_sessions WHERE user_id ` + notAdmin,
		`DELETE FROM users WHERE id ` + notAdmin,
		`DELETE FROM stores s WHERE NOT ` + centralStoreCondition,
		`DELETE FROM branch_databases`,
		// Role "Owner <CABANG>" milik cabang yang sudah dihapus.
		`DELETE FROM roles WHERE name ~* '^owner\s' AND NOT EXISTS (
			SELECT 1 FROM stores s WHERE lower(roles.name) = 'owner ' || lower(trim(s.store_name)))`,
		`DELETE FROM tenants WHERE id NOT IN (SELECT tenant_id FROM stores WHERE tenant_id IS NOT NULL)
			AND id NOT IN (SELECT tenant_id FROM users WHERE tenant_id IS NOT NULL)`,
	} {
		if _, err := tx.Exec(ctx, statement); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}
