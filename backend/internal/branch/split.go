package branch

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Pemecahan database cabang (mode "database" + BRANCH_DB_SPLIT=true).
//
// Satu cabang punya DUA database fisik:
//
//	<namatoko>_penjualan  -> database utama cabang (user, customer, sellout, invoice,
//	                         finance, daily ops, dst). Inilah yang dipakai pool cabang,
//	                         jadi seluruh handler API tetap memakai satu pool seperti dulu.
//	<namatoko>_barang     -> produk, stok, supplier, PO, receipt, movement.
//
// Agar semua query/JOIN/rumus lama tetap jalan tanpa diubah, database
// _penjualan menautkan tabel-tabel barang dari database _barang memakai
// postgres_fdw (foreign table dengan nama yang sama). Dari sisi aplikasi
// semuanya terlihat seperti satu database. Data barang tetap fisik tersimpan
// di database _barang.
//
// Pusat tetap bisa membaca seluruh data cabang karena sinkronisasi pusat
// membaca lewat pool cabang (database _penjualan) yang melihat kedua sisi.

const (
	salesDBSuffix   = "_penjualan"
	stockDBSuffix   = "_barang"
	stockServerName = "barang_srv"
)

// stockTables adalah tabel yang disimpan fisik di database <toko>_barang.
// Urutan = induk dulu, anak kemudian.
var stockTables = []string{
	"suppliers",
	"product_categories",
	"product_brands",
	"product_brand_types",
	"product_rings",
	"products",
	"product_tire_details",
	"product_wheel_details",
	"inventory_stocks",
	"stock_movements",
	"purchase_order_sections",
	"purchase_orders",
	"purchase_order_items",
	"receipt_sections",
	"receipts",
	"receipt_items",
	"movement_sections",
	"movements",
	"movement_items",
}

var stockTableSet = func() map[string]struct{} {
	set := make(map[string]struct{}, len(stockTables))
	for _, table := range stockTables {
		set[table] = struct{}{}
	}
	return set
}()

var nonAlnum = regexp.MustCompile(`[^a-z0-9]+`)

// IsStockTable menandai tabel yang secara fisik berada di database _barang.
func IsStockTable(table string) bool {
	_, ok := stockTableSet[table]
	return ok
}

func isStockTable(table string) bool { return IsStockTable(table) }

// SplitEnabled true bila provisioning cabang baru memakai dua database.
func (m *Manager) SplitEnabled() bool {
	return m != nil && m.cfg.Mode == "database" && m.cfg.Split
}

func (m *Manager) splitEnabled() bool { return m.SplitEnabled() }

func compactName(value string) string {
	return nonAlnum.ReplaceAllString(strings.ToLower(strings.TrimSpace(value)), "")
}

// splitNames menentukan nama database penjualan & barang, contoh:
// "Koko Wheels" -> kokowheels_penjualan dan kokowheels_barang.
// Bila nama sudah dipakai database lain, ditambah akhiran dari ID toko.
func (m *Manager) splitNames(ctx context.Context, storeID uuid.UUID, code, name string) (string, string, error) {
	shortID := strings.ReplaceAll(storeID.String(), "-", "")[:6]

	base := compactName(name)
	if base == "" {
		base = compactName(code)
	}
	if base == "" {
		base = "cabang" + shortID
	}
	base = compactName(m.cfg.SplitPrefix) + base

	fit := func(value string, reserve int) string {
		limit := 63 - reserve
		if len(value) > limit {
			return value[:limit]
		}
		return value
	}

	reserve := len(salesDBSuffix)
	if len(stockDBSuffix) > reserve {
		reserve = len(stockDBSuffix)
	}

	sales := fit(base, reserve) + salesDBSuffix
	stock := fit(base, reserve) + stockDBSuffix

	// Nama milik cabang ini sendiri (provision ulang) tidak dianggap bentrok.
	var ownName string
	_ = m.central.QueryRow(ctx, `SELECT database_name FROM branch_databases WHERE store_id = $1`, storeID).Scan(&ownName)

	rows, err := m.central.Query(ctx, `SELECT datname::text FROM pg_database WHERE datname::text = ANY($1::text[])`, []string{sales, stock})
	if err != nil {
		return "", "", fmt.Errorf("cek nama database: %w", err)
	}
	taken := false
	for rows.Next() {
		var found string
		if err := rows.Scan(&found); err != nil {
			rows.Close()
			return "", "", err
		}
		if found == ownName && found == sales {
			continue
		}
		taken = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return "", "", err
	}

	if taken {
		suffix := "_" + shortID
		sales = fit(base, reserve+len(suffix)) + suffix + salesDBSuffix
		stock = fit(base, reserve+len(suffix)) + suffix + stockDBSuffix
	}

	return sales, stock, nil
}

// recordStockDatabase menyimpan nama database barang pada branch_databases pusat.
func (m *Manager) recordStockDatabase(ctx context.Context, storeID uuid.UUID, stockName string) error {
	if _, err := m.central.Exec(ctx, `ALTER TABLE branch_databases ADD COLUMN IF NOT EXISTS stock_database_name text`); err != nil {
		return fmt.Errorf("siapkan kolom stock_database_name: %w", err)
	}
	_, err := m.central.Exec(ctx, `
		UPDATE branch_databases
		SET stock_database_name = $2, updated_at = now()
		WHERE store_id = $1`, storeID, stockName)
	return err
}

// stockDatabaseOf membaca nama database barang sebuah cabang ("" bila tidak dipecah).
func (m *Manager) stockDatabaseOf(ctx context.Context, storeID uuid.UUID) string {
	var name string
	// to_jsonb dipakai agar tetap aman walau kolom belum pernah dibuat.
	_ = m.central.QueryRow(ctx, `
		SELECT COALESCE(to_jsonb(b)->>'stock_database_name', '')
		FROM branch_databases b WHERE b.store_id = $1`, storeID).Scan(&name)
	return name
}

func (m *Manager) openDatabasePool(ctx context.Context, dbName string) (*pgxpool.Pool, error) {
	dsn, err := withDatabase(m.cfg.ProvisionURL, dbName)
	if err != nil {
		return nil, err
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = 4
	return pgxpool.NewWithConfig(ctx, cfg)
}

func dropDatabase(ctx context.Context, admin *pgx.Conn, name string) error {
	if _, err := admin.Exec(ctx, `
		SELECT pg_terminate_backend(pid)
		FROM pg_stat_activity
		WHERE datname = $1 AND pid <> pg_backend_pid()`, name); err != nil {
		return fmt.Errorf("putus koneksi database %s: %w", name, err)
	}
	if _, err := admin.Exec(ctx, `DROP DATABASE IF EXISTS `+pgx.Identifier{name}.Sanitize()); err != nil {
		return fmt.Errorf("hapus database %s: %w", name, err)
	}
	return nil
}

// provisionSplitDatabases membuat <toko>_penjualan dan <toko>_barang.
// Bila gagal di tengah jalan, database yang baru dibuat dibersihkan agar
// provisioning bisa diulang.
func (m *Manager) provisionSplitDatabases(ctx context.Context, salesName, stockName string) (err error) {
	admin, err := pgx.Connect(ctx, m.cfg.ProvisionURL)
	if err != nil {
		return fmt.Errorf("koneksi admin provisioning: %w", err)
	}
	defer admin.Close(ctx)

	var created []string
	defer func() {
		if err == nil {
			return
		}
		for _, name := range created {
			if dropErr := dropDatabase(context.Background(), admin, name); dropErr != nil {
				m.logger.Warn("bersihkan database cabang gagal", "database", name, "err", dropErr)
			}
		}
	}()

	for _, name := range []string{stockName, salesName} {
		var exists bool
		if err = admin.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)`, name).Scan(&exists); err != nil {
			return err
		}
		if exists {
			continue
		}
		if _, err = admin.Exec(ctx, `CREATE DATABASE `+pgx.Identifier{name}.Sanitize()); err != nil {
			return fmt.Errorf("buat database %s: %w", name, err)
		}
		created = append(created, name)
	}

	err = m.buildSplitDatabases(ctx, salesName, stockName)
	return err
}

func (m *Manager) buildSplitDatabases(ctx context.Context, salesName, stockName string) error {
	stockPool, err := m.openDatabasePool(ctx, stockName)
	if err != nil {
		return fmt.Errorf("koneksi database %s: %w", stockName, err)
	}
	defer stockPool.Close()

	salesPool, err := m.openDatabasePool(ctx, salesName)
	if err != nil {
		return fmt.Errorf("koneksi database %s: %w", salesName, err)
	}
	defer salesPool.Close()

	for _, item := range []struct {
		name string
		pool *pgxpool.Pool
	}{{stockName, stockPool}, {salesName, salesPool}} {
		var used bool
		if err := item.pool.QueryRow(ctx, `SELECT to_regclass('public.stores') IS NOT NULL`).Scan(&used); err != nil {
			return err
		}
		if used {
			return fmt.Errorf("database %s sudah berisi tabel; hapus cabang lama dulu sebelum provision ulang", item.name)
		}
	}

	if err := m.runMigrations(ctx, stockPool); err != nil {
		return fmt.Errorf("migrasi %s: %w", stockName, err)
	}
	if err := m.runMigrations(ctx, salesPool); err != nil {
		return fmt.Errorf("migrasi %s: %w", salesName, err)
	}

	if err := m.prepareStockDatabase(ctx, stockPool); err != nil {
		return fmt.Errorf("siapkan database barang: %w", err)
	}
	if err := m.linkSalesToStock(ctx, salesPool, stockName); err != nil {
		return fmt.Errorf("tautkan database penjualan ke barang: %w", err)
	}

	return m.copySplitMaster(ctx, salesPool, stockPool)
}

// prepareStockDatabase menyisakan hanya tabel barang di database _barang.
// Foreign key ke tabel di luar set barang (users, stores, tenants, dst) dibuang
// karena tabel itu berada di database _penjualan (tidak ada FK lintas database).
func (m *Manager) prepareStockDatabase(ctx context.Context, pool *pgxpool.Pool) error {
	// 1) View laporan menyentuh tabel penjualan; di sini tidak dibutuhkan.
	viewRows, err := pool.Query(ctx, `
		SELECT c.relname::text
		FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public' AND c.relkind = 'v'`)
	if err != nil {
		return err
	}
	var views []string
	for viewRows.Next() {
		var name string
		if err := viewRows.Scan(&name); err != nil {
			viewRows.Close()
			return err
		}
		views = append(views, name)
	}
	viewRows.Close()
	if err := viewRows.Err(); err != nil {
		return err
	}
	for _, name := range views {
		if _, err := pool.Exec(ctx, `DROP VIEW IF EXISTS `+pgx.Identifier{"public", name}.Sanitize()+` CASCADE`); err != nil {
			return err
		}
	}

	// 2) Buang FK dari tabel barang ke tabel non-barang.
	fkRows, err := pool.Query(ctx, `
		SELECT cl.relname::text, con.conname::text
		FROM pg_constraint con
		JOIN pg_class cl ON cl.oid = con.conrelid
		JOIN pg_class rf ON rf.oid = con.confrelid
		JOIN pg_namespace n ON n.oid = cl.relnamespace
		WHERE con.contype = 'f'
		  AND n.nspname = 'public'
		  AND cl.relname::text = ANY($1::text[])
		  AND NOT (rf.relname::text = ANY($1::text[]))`, stockTables)
	if err != nil {
		return err
	}
	type fk struct{ table, name string }
	var fks []fk
	for fkRows.Next() {
		var item fk
		if err := fkRows.Scan(&item.table, &item.name); err != nil {
			fkRows.Close()
			return err
		}
		fks = append(fks, item)
	}
	fkRows.Close()
	if err := fkRows.Err(); err != nil {
		return err
	}
	for _, item := range fks {
		sql := fmt.Sprintf(`ALTER TABLE %s DROP CONSTRAINT %s`,
			pgx.Identifier{"public", item.table}.Sanitize(), pgx.Identifier{item.name}.Sanitize())
		if _, err := pool.Exec(ctx, sql); err != nil {
			return err
		}
	}

	// 3) Buang semua tabel yang bukan milik barang.
	tableRows, err := pool.Query(ctx, `SELECT tablename::text FROM pg_tables WHERE schemaname = 'public'`)
	if err != nil {
		return err
	}
	var drop []string
	for tableRows.Next() {
		var name string
		if err := tableRows.Scan(&name); err != nil {
			tableRows.Close()
			return err
		}
		if isStockTable(name) || name == "schema_migrations" {
			continue
		}
		drop = append(drop, pgx.Identifier{"public", name}.Sanitize())
	}
	tableRows.Close()
	if err := tableRows.Err(); err != nil {
		return err
	}
	if len(drop) > 0 {
		if _, err := pool.Exec(ctx, `DROP TABLE IF EXISTS `+strings.Join(drop, ", ")+` CASCADE`); err != nil {
			return err
		}
	}

	return nil
}

type savedView struct {
	name string
	def  string
}

func sqlLiteral(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "''") + "'"
}

// linkSalesToStock mengganti tabel barang di database _penjualan dengan foreign
// table yang menunjuk ke database _barang (nama tabel sama, kolom sama).
func (m *Manager) linkSalesToStock(ctx context.Context, pool *pgxpool.Pool, stockName string) error {
	parsed, err := url.Parse(m.cfg.ProvisionURL)
	if err != nil {
		return err
	}
	host := parsed.Hostname()
	if host == "" {
		host = "localhost"
	}
	port := parsed.Port()
	if port == "" {
		port = "5432"
	}
	user := ""
	password := ""
	if parsed.User != nil {
		user = parsed.User.Username()
		password, _ = parsed.User.Password()
	}

	if _, err := pool.Exec(ctx, `CREATE EXTENSION IF NOT EXISTS postgres_fdw`); err != nil {
		return fmt.Errorf("postgres_fdw gagal dibuat (pakai superuser di PROVISION_DATABASE_URL dan pasang postgresql-contrib): %w", err)
	}

	// Simpan definisi view agar bisa dibuat ulang setelah tabel diganti.
	viewRows, err := pool.Query(ctx, `
		SELECT c.relname::text, pg_get_viewdef(c.oid, true)
		FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public' AND c.relkind = 'v'
		ORDER BY c.oid`)
	if err != nil {
		return err
	}
	var views []savedView
	for viewRows.Next() {
		var item savedView
		if err := viewRows.Scan(&item.name, &item.def); err != nil {
			viewRows.Close()
			return err
		}
		views = append(views, item)
	}
	viewRows.Close()
	if err := viewRows.Err(); err != nil {
		return err
	}

	// Tabel barang lokal (kosong) dibuang; FK yang menunjuk ke sana ikut lepas.
	quoted := make([]string, len(stockTables))
	plain := make([]string, len(stockTables))
	for i, table := range stockTables {
		quoted[i] = pgx.Identifier{"public", table}.Sanitize()
		plain[i] = pgx.Identifier{table}.Sanitize()
	}
	if _, err := pool.Exec(ctx, `DROP TABLE IF EXISTS `+strings.Join(quoted, ", ")+` CASCADE`); err != nil {
		return err
	}

	server := pgx.Identifier{stockServerName}.Sanitize()
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`CREATE SERVER IF NOT EXISTS %s FOREIGN DATA WRAPPER postgres_fdw OPTIONS (host %s, port %s, dbname %s)`,
		server, sqlLiteral(host), sqlLiteral(port), sqlLiteral(stockName))); err != nil {
		return err
	}

	var isSuper bool
	_ = pool.QueryRow(ctx, `SELECT rolsuper FROM pg_roles WHERE rolname = current_user::text`).Scan(&isSuper)

	options := []string{"user " + sqlLiteral(user)}
	if password != "" {
		options = append(options, "password "+sqlLiteral(password))
	}
	if isSuper {
		options = append(options, "password_required 'false'")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`CREATE USER MAPPING IF NOT EXISTS FOR CURRENT_USER SERVER %s OPTIONS (%s)`,
		server, strings.Join(options, ", "))); err != nil {
		return err
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`IMPORT FOREIGN SCHEMA public LIMIT TO (%s) FROM SERVER %s INTO public OPTIONS (import_default 'true')`,
		strings.Join(plain, ", "), server)); err != nil {
		return err
	}

	for _, item := range views {
		def := strings.TrimSpace(item.def)
		def = strings.TrimSuffix(def, ";")
		sql := fmt.Sprintf(`CREATE OR REPLACE VIEW %s AS %s`, pgx.Identifier{"public", item.name}.Sanitize(), def)
		if _, err := pool.Exec(ctx, sql); err != nil {
			return fmt.Errorf("buat ulang view %s: %w", item.name, err)
		}
	}

	return nil
}

// copySplitMaster menyalin master pusat: tabel barang ke database _barang,
// sisanya ke database _penjualan. Urutan masterTables (induk dulu) dipertahankan.
func (m *Manager) copySplitMaster(ctx context.Context, salesPool, stockPool *pgxpool.Pool) error {
	if err := EnsureSyncMeta(ctx, m.central); err != nil {
		return err
	}
	for _, table := range masterTables {
		target := salesPool
		if isStockTable(table) {
			target = stockPool
		}
		if err := copyTable(ctx, m.central, target, table); err != nil {
			return err
		}
	}
	return nil
}

// upsertByKey melakukan "insert atau update" tanpa ON CONFLICT DO UPDATE,
// karena PostgreSQL tidak mengizinkannya pada foreign table (tabel barang
// di database _penjualan). Hasil akhirnya sama dengan upsert biasa.
func upsertByKey(ctx context.Context, pool *pgxpool.Pool, target, keyColumn string, columns []string, values []any) error {
	keyPos := -1
	sets := make([]string, 0, len(columns))
	placeholders := make([]string, len(columns))
	for i, column := range columns {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
		if column == keyColumn {
			keyPos = i
			continue
		}
		sets = append(sets, fmt.Sprintf("%s = $%d", pgx.Identifier{column}.Sanitize(), i+1))
	}
	if keyPos < 0 {
		return fmt.Errorf("kolom kunci %s tidak ada", keyColumn)
	}

	insertSQL := fmt.Sprintf(`INSERT INTO %s (%s) VALUES (%s)`, target, quoteColumns(columns), strings.Join(placeholders, ", "))
	if len(sets) == 0 {
		_, err := pool.Exec(ctx, insertSQL+` ON CONFLICT DO NOTHING`, values...)
		return err
	}
	updateSQL := fmt.Sprintf(`UPDATE %s SET %s WHERE %s = $%d`,
		target, strings.Join(sets, ", "), pgx.Identifier{keyColumn}.Sanitize(), keyPos+1)

	for attempt := 0; attempt < 2; attempt++ {
		tag, err := pool.Exec(ctx, updateSQL, values...)
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 {
			return nil
		}
		if _, err := pool.Exec(ctx, insertSQL, values...); err != nil {
			var pgErr *pgconn.PgError
			if attempt == 0 && errors.As(err, &pgErr) && pgErr.Code == "23505" {
				continue
			}
			return err
		}
		return nil
	}
	return nil
}