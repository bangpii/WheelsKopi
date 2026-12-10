package branch

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/config"
)

var ErrNotProvisioned = errors.New("database cabang belum siap")

var nonSlug = regexp.MustCompile(`[^a-z0-9]+`)

type Info struct {
	StoreID      uuid.UUID `json:"storeId"`
	DatabaseName string    `json:"databaseName"`
	Mode         string    `json:"mode"`
	Status       string    `json:"status"`
	Error        string    `json:"error,omitempty"`
}

// BranchInfo merangkum satu database cabang untuk ditampilkan di UI pusat.
type BranchInfo struct {
	StoreID      string `json:"store_id"`
	StoreName    string `json:"store_name"`
	StoreCode    string `json:"store_code"`
	DatabaseName string `json:"database_name"`
	Mode         string `json:"mode"`
	Status       string `json:"status"`
	LastError    string `json:"last_error,omitempty"`
}

type Manager struct {
	central        *pgxpool.Pool
	centralURL     string
	cfg            config.BranchConfig
	migrationsPath string
	logger         *slog.Logger

	mu    sync.Mutex
	pools map[string]*pgxpool.Pool
}

func New(central *pgxpool.Pool, centralURL string, cfg config.BranchConfig, migrationsPath string, logger *slog.Logger) *Manager {
	if logger == nil {
		logger = slog.Default()
	}
	if cfg.Mode == "" {
		cfg.Mode = "schema"
	}
	if cfg.Prefix == "" {
		cfg.Prefix = "wheelskopi_branch_"
	}
	return &Manager{
		central:        central,
		centralURL:     centralURL,
		cfg:            cfg,
		migrationsPath: migrationsPath,
		logger:         logger,
		pools:          make(map[string]*pgxpool.Pool),
	}
}

func (m *Manager) Mode() string { return m.cfg.Mode }
func (m *Manager) Ready() bool  { return m != nil && m.central != nil }

func (m *Manager) Provision(ctx context.Context, tenantID, storeID uuid.UUID, code, name string) (Info, error) {
	if !m.Ready() {
		return Info{}, errors.New("database pusat tidak siap")
	}
	slug := slugify(code)
	if slug == "" {
		slug = slugify(name)
	}
	if slug == "" {
		slug = storeID.String()[:8]
	}
	dbName := truncateIdentifier(m.cfg.Prefix + slug)

	info := Info{StoreID: storeID, DatabaseName: dbName, Mode: m.cfg.Mode, Status: "provisioning"}

	if _, err := m.central.Exec(ctx, `
		INSERT INTO branch_databases (tenant_id, store_id, database_name, database_mode, status)
		VALUES ($1, $2, $3, $4, 'provisioning')
		ON CONFLICT (store_id) DO UPDATE
		SET database_name = EXCLUDED.database_name,
		    database_mode = EXCLUDED.database_mode,
		    status = 'provisioning',
		    last_error = NULL,
		    updated_at = now()`, tenantID, storeID, dbName, m.cfg.Mode); err != nil {
		return info, err
	}

	fail := func(err error) (Info, error) {
		info.Status = "failed"
		info.Error = err.Error()
		_, _ = m.central.Exec(context.Background(), `
			UPDATE branch_databases
			SET status = 'failed', last_error = $2, updated_at = now()
			WHERE store_id = $1`, storeID, err.Error())
		m.logger.Error("provisioning cabang gagal", "store_id", storeID, "err", err)
		return info, err
	}

	switch m.cfg.Mode {
	case "database":
		if strings.TrimSpace(m.cfg.ProvisionURL) == "" {
			return fail(errors.New("PROVISION_DATABASE_URL belum diisi untuk mode database"))
		}
		if err := m.provisionDatabase(ctx, dbName); err != nil {
			return fail(err)
		}
	default:
		if err := m.provisionSchema(ctx, dbName); err != nil {
			return fail(err)
		}
	}

	if _, err := m.central.Exec(ctx, `
		UPDATE branch_databases
		SET status = 'active', last_error = NULL, provisioned_at = now(), updated_at = now()
		WHERE store_id = $1`, storeID); err != nil {
		return fail(err)
	}

	info.Status = "active"
	m.logger.Info("database cabang siap", "store_id", storeID, "database", dbName, "mode", m.cfg.Mode)
	return info, nil
}

func (m *Manager) provisionSchema(ctx context.Context, schema string) error {
	ident := pgx.Identifier{schema}.Sanitize()
	if _, err := m.central.Exec(ctx, `CREATE SCHEMA IF NOT EXISTS `+ident); err != nil {
		return fmt.Errorf("buat schema %s: %w", schema, err)
	}

	dsn, err := withSearchPath(m.centralURL, schema)
	if err != nil {
		return err
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return err
	}
	cfg.MaxConns = 4
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return err
	}
	defer pool.Close()

	if err := m.runMigrations(ctx, pool); err != nil {
		return err
	}
	return m.copyMasterSchema(ctx, schema)
}

func (m *Manager) provisionDatabase(ctx context.Context, dbName string) error {
	admin, err := pgx.Connect(ctx, m.cfg.ProvisionURL)
	if err != nil {
		return fmt.Errorf("koneksi admin provisioning: %w", err)
	}
	defer admin.Close(ctx)

	var exists bool
	if err := admin.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)`, dbName).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		if _, err := admin.Exec(ctx, `CREATE DATABASE `+pgx.Identifier{dbName}.Sanitize()); err != nil {
			return fmt.Errorf("buat database %s: %w", dbName, err)
		}
	}

	dsn, err := withDatabase(m.cfg.ProvisionURL, dbName)
	if err != nil {
		return err
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return err
	}
	cfg.MaxConns = 4
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return err
	}
	defer pool.Close()

	if err := m.runMigrations(ctx, pool); err != nil {
		return err
	}
	return m.copyMasterDatabase(ctx, pool)
}

func (m *Manager) runMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	entries, err := os.ReadDir(m.migrationsPath)
	if err != nil {
		return fmt.Errorf("baca migrations: %w", err)
	}
	var files []string
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".up.sql") {
			continue
		}
		files = append(files, entry.Name())
	}
	sort.Strings(files)
	if len(files) == 0 {
		return fmt.Errorf("tidak ada file migrasi di %s", m.migrationsPath)
	}

	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	for _, file := range files {
		raw, err := os.ReadFile(filepath.Join(m.migrationsPath, file))
		if err != nil {
			return err
		}
		result := conn.Conn().PgConn().Exec(ctx, string(raw))
		if _, err := result.ReadAll(); err != nil {
			return fmt.Errorf("migrasi %s: %w", file, err)
		}
		m.logger.Info("migrasi cabang diterapkan", "file", file)
	}
	return nil
}

var masterTables = []string{
	"tenants", "stores", "roles", "permissions", "role_permissions", "users",
	"suppliers", "payments", "product_categories", "product_brands", "product_brand_types",
	"product_rings", "products", "product_tire_details", "product_wheel_details",
	"inventory_stocks", "services", "library_cars", "library_car_sizes",
	"communities", "customer_types", "customers", "discounts", "spend_categories",
	"document_sequences",
}

func (m *Manager) copyMasterSchema(ctx context.Context, schema string) error {
	for _, table := range masterTables {
		source := pgx.Identifier{"public", table}.Sanitize()
		target := pgx.Identifier{schema, table}.Sanitize()
		sourceCols, err := tableColumns(ctx, m.central, source)
		if err != nil {
			return fmt.Errorf("baca kolom master %s: %w", table, err)
		}
		targetCols, err := tableColumns(ctx, m.central, target)
		if err != nil {
			return fmt.Errorf("baca kolom cabang %s: %w", table, err)
		}
		cols := sharedColumns(sourceCols, targetCols)
		if len(cols) == 0 {
			return fmt.Errorf("tidak ada kolom yang sama untuk %s", table)
		}
		list := quoteColumns(cols)
		sql := fmt.Sprintf(`INSERT INTO %s (%s) SELECT %s FROM %s ON CONFLICT DO NOTHING`, target, list, list, source)
		if _, err := m.central.Exec(ctx, sql); err != nil {
			return fmt.Errorf("salin master %s: %w", table, err)
		}
	}
	return nil
}

func tableColumns(ctx context.Context, pool *pgxpool.Pool, qualified string) ([]string, error) {
	rows, err := pool.Query(ctx, `SELECT * FROM `+qualified+` LIMIT 0`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	fields := rows.FieldDescriptions()
	cols := make([]string, 0, len(fields))
	for _, field := range fields {
		cols = append(cols, field.Name)
	}
	return cols, rows.Err()
}

func sharedColumns(source, target []string) []string {
	available := make(map[string]struct{}, len(target))
	for _, col := range target {
		available[col] = struct{}{}
	}
	shared := make([]string, 0, len(source))
	for _, col := range source {
		if _, ok := available[col]; ok {
			shared = append(shared, col)
		}
	}
	return shared
}

func quoteColumns(cols []string) string {
	quoted := make([]string, len(cols))
	for i, col := range cols {
		quoted[i] = pgx.Identifier{col}.Sanitize()
	}
	return strings.Join(quoted, ", ")
}

func (m *Manager) copyMasterDatabase(ctx context.Context, target *pgxpool.Pool) error {
	for _, table := range masterTables {
		if err := copyTable(ctx, m.central, target, table); err != nil {
			return err
		}
	}
	return nil
}

func copyTable(ctx context.Context, source, target *pgxpool.Pool, table string) error {
	sourceName := pgx.Identifier{"public", table}.Sanitize()
	targetName := pgx.Identifier{"public", table}.Sanitize()
	sourceCols, err := tableColumns(ctx, source, sourceName)
	if err != nil {
		return fmt.Errorf("baca kolom %s: %w", table, err)
	}
	targetCols, err := tableColumns(ctx, target, targetName)
	if err != nil {
		return fmt.Errorf("baca kolom cabang %s: %w", table, err)
	}
	cols := sharedColumns(sourceCols, targetCols)
	if len(cols) == 0 {
		return fmt.Errorf("tidak ada kolom yang sama untuk %s", table)
	}
	list := quoteColumns(cols)

	rows, err := source.Query(ctx, `SELECT `+list+` FROM `+sourceName)
	if err != nil {
		return fmt.Errorf("baca %s: %w", table, err)
	}
	defer rows.Close()

	placeholders := make([]string, len(cols))
	for i := range cols {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
	}
	insertSQL := fmt.Sprintf(
		`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT DO NOTHING`,
		targetName,
		list,
		strings.Join(placeholders, ", "),
	)

	batch := &pgx.Batch{}
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return err
		}
		batch.Queue(insertSQL, values...)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if batch.Len() == 0 {
		return nil
	}
	results := target.SendBatch(ctx, batch)
	defer results.Close()
	for i := 0; i < batch.Len(); i++ {
		if _, err := results.Exec(); err != nil {
			return fmt.Errorf("salin %s: %w", table, err)
		}
	}
	return nil
}

// List mengembalikan daftar database cabang beserta nama tokonya.
func (m *Manager) List(ctx context.Context) ([]BranchInfo, error) {
	if !m.Ready() {
		return nil, ErrNotProvisioned
	}

	rows, err := m.central.Query(ctx, `
		SELECT b.store_id::text,
		       COALESCE(s.store_name, ''),
		       COALESCE(s.code, ''),
		       b.database_name,
		       b.database_mode,
		       b.status,
		       COALESCE(b.last_error, '')
		FROM branch_databases b
		LEFT JOIN stores s ON s.id = b.store_id
		ORDER BY s.store_name NULLS LAST, b.database_name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]BranchInfo, 0)
	for rows.Next() {
		var info BranchInfo
		if err := rows.Scan(&info.StoreID, &info.StoreName, &info.StoreCode,
			&info.DatabaseName, &info.Mode, &info.Status, &info.LastError); err != nil {
			return nil, err
		}
		out = append(out, info)
	}

	return out, rows.Err()
}

func (m *Manager) Pool(ctx context.Context, storeID uuid.UUID) (*pgxpool.Pool, bool, error) {
	if !m.Ready() {
		return nil, false, ErrNotProvisioned
	}
	var name, mode, status string
	err := m.central.QueryRow(ctx, `
		SELECT database_name, database_mode, status
		FROM branch_databases WHERE store_id = $1`, storeID).Scan(&name, &mode, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return m.central, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	if status != "active" {
		return m.central, false, nil
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if pool, ok := m.pools[name]; ok {
		return pool, true, nil
	}

	var dsn string
	if mode == "database" {
		dsn, err = withDatabase(m.cfg.ProvisionURL, name)
	} else {
		dsn, err = withSearchPath(m.centralURL, name)
	}
	if err != nil {
		return nil, false, err
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, false, err
	}
	cfg.MaxConns = 8
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, false, err
	}
	m.pools[name] = pool
	return pool, true, nil
}

func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, pool := range m.pools {
		pool.Close()
	}
	m.pools = nil
}

func withSearchPath(raw, schema string) (string, error) {
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", err
	}
	values := parsed.Query()
	values.Set("search_path", schema+",public")
	parsed.RawQuery = values.Encode()
	return parsed.String(), nil
}

func withDatabase(raw, database string) (string, error) {
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", err
	}
	parsed.Path = "/" + database
	return parsed.String(), nil
}

func slugify(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	value = nonSlug.ReplaceAllString(value, "_")
	return strings.Trim(value, "_")
}

func truncateIdentifier(value string) string {
	if len(value) <= 63 {
		return value
	}
	return strings.TrimRight(value[:63], "_")
}
