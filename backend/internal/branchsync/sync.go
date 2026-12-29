// Package branchsync menyalin data operasional dan data master yang dibuat di
// cabang ke database pusat. Sumber kebenaran tetap database cabang; pusat hanya
// menerima salinan agar opsi "Pusat (All)" bisa menampilkan seluruh data.
package branchsync

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/branch"
)

const (
	sourceBranch  = "branch"
	sourceCentral = "central"
	maxBatchRows  = 500
)

// Syncer menjalankan sinkronisasi periodik dari semua database cabang aktif.
type Syncer struct {
	central  *pgxpool.Pool
	branches *branch.Manager
	interval time.Duration
	logger   *slog.Logger

	queue    chan request
	onSynced func(event string)

	// busy dipegang selama satu pekerjaan sinkron berjalan.
	busy sync.Mutex
}

// Pause menunggu sinkron yang sedang berjalan selesai lalu menahan sinkron
// berikutnya sampai fungsi hasil dipanggil. Dipakai saat reset data agar
// baris cabang yang baru dihapus tidak disalin lagi ke pusat.
func (s *Syncer) Pause() (resume func()) {
	s.busy.Lock()
	return s.busy.Unlock
}

type request struct {
	storeID uuid.UUID
	event   string
}

// OnSynced dipanggil setelah sinkron yang dipicu Trigger selesai.
func (s *Syncer) OnSynced(fn func(event string)) { s.onSynced = fn }

// Trigger meminta sinkron segera untuk satu cabang tanpa menunggu interval.
// Bila antrean penuh, sinkron periodik tetap menyusulkan datanya.
func (s *Syncer) Trigger(storeID uuid.UUID, event string) {
	select {
	case s.queue <- request{storeID, event}:
	default:
		s.logger.Warn("antrean sinkron penuh", "store_id", storeID)
	}
}

func (s *Syncer) syncOne(ctx context.Context, req request) error {
	branches, err := s.listBranches(ctx)
	if err != nil {
		return err
	}
	for _, ref := range branches {
		if ref.StoreID == req.storeID {
			ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
			defer cancel()
			return s.syncBranch(ctx, ref)
		}
	}
	return nil
}

func New(central *pgxpool.Pool, branches *branch.Manager, interval time.Duration, logger *slog.Logger) *Syncer {
	if logger == nil {
		logger = slog.Default()
	}
	if interval <= 0 {
		interval = 30 * time.Second
	}

	return &Syncer{
		central:  central,
		branches: branches,
		interval: interval,
		logger:   logger,
		queue:    make(chan request, 256),
	}
}

// Run menjalankan sinkronisasi pertama setelah startup lalu berulang sesuai
// interval. Berhenti saat context dibatalkan.
func (s *Syncer) Run(ctx context.Context) {
	if s == nil || s.central == nil || s.branches == nil {
		return
	}

	timer := time.NewTimer(3 * time.Second)
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case req := <-s.queue:
			// Satu goroutine dengan sinkron periodik, jadi tidak pernah tumpang tindih.
			s.busy.Lock()
			err := s.syncOne(ctx, req)
			s.busy.Unlock()
			if err != nil {
				s.logger.Warn("sinkron langsung gagal", "store_id", req.storeID, "err", err)
			} else if s.onSynced != nil {
				s.onSynced(req.event)
			}
		case <-timer.C:
			s.busy.Lock()
			err := s.SyncOnce(ctx)
			s.busy.Unlock()
			if err != nil && !errors.Is(err, context.Canceled) {
				s.logger.Warn("sinkron cabang gagal", "err", err)
			}

			timer.Reset(s.interval)
		}
	}
}

// SyncOnce menyinkronkan seluruh cabang aktif satu kali.
func (s *Syncer) SyncOnce(ctx context.Context) error {
	if s == nil || s.central == nil || s.branches == nil {
		return nil
	}

	if err := branch.EnsureSyncMeta(ctx, s.central); err != nil {
		return fmt.Errorf("siapkan metadata sinkron: %w", err)
	}

	// Nomor bon dibuat per cabang (K0001 bisa ada di dua cabang), jadi di pusat
	// nomor tidak boleh UNIQUE. Kalau tidak, salinan cabang kedua ditolak.
	if _, err := s.central.Exec(ctx, dropCentralNumberUnique); err != nil {
		return fmt.Errorf("lepas unique nomor di pusat: %w", err)
	}

	branches, err := s.listBranches(ctx)
	if err != nil {
		return err
	}

	for _, ref := range branches {
		branchCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
		err := s.syncBranch(branchCtx, ref)

		if err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Warn("sinkron cabang dilewati", "store_id", ref.StoreID, "err", err)
		}

		cancel()
	}

	return nil
}

const dropCentralNumberUnique = `
DO $$
DECLARE c record;
BEGIN
	FOR c IN
		SELECT con.conrelid::regclass AS tbl, con.conname, a.attname
		FROM pg_constraint con
		JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
		WHERE con.contype = 'u' AND array_length(con.conkey, 1) = 1
		  AND con.connamespace = 'public'::regnamespace
		  AND a.attname IN ('number', 'bon_number')
	LOOP
		EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
		EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %s (%I)', c.conname || '_idx', c.tbl, c.attname);
	END LOOP;
END $$`

type branchRef struct {
	StoreID   uuid.UUID
	TenantID  uuid.UUID
	HasTenant bool
	Schema    string
}

func (s *Syncer) listBranches(ctx context.Context) ([]branchRef, error) {
	rows, err := s.central.Query(ctx, `
		SELECT store_id, tenant_id, database_name, database_mode
		FROM branch_databases
		WHERE status = 'active'
		ORDER BY store_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]branchRef, 0)

	for rows.Next() {
		var (
			storeID      uuid.UUID
			tenantID     pgtype.UUID
			databaseName string
			mode         string
		)
		if err := rows.Scan(&storeID, &tenantID, &databaseName, &mode); err != nil {
			return nil, err
		}

		ref := branchRef{StoreID: storeID, Schema: "public"}
		if mode != "database" {
			ref.Schema = databaseName
		}
		if tenantID.Valid {
			ref.TenantID = uuid.UUID(tenantID.Bytes)
			ref.HasTenant = true
		}

		out = append(out, ref)
	}

	return out, rows.Err()
}

func (s *Syncer) syncBranch(ctx context.Context, ref branchRef) error {
	pool, routed, err := s.branches.Pool(ctx, ref.StoreID)
	if err != nil {
		return fmt.Errorf("ambil pool cabang: %w", err)
	}
	if !routed || pool == nil {
		return nil
	}

	plan, err := s.buildPlan(ctx, pool, ref.Schema)
	if err != nil {
		return err
	}
	if len(plan) == 0 {
		return nil
	}

	order := s.orderTables(ctx, plan)
	byName := make(map[string]tableMeta, len(plan))
	for _, meta := range plan {
		byName[meta.Name] = meta
	}

	synced := make(map[string]map[string]struct{}, len(plan))
	totalRows := 0

	for _, name := range order {
		meta := byName[name]

		if meta.Scope == scopeTenant && !ref.HasTenant {
			continue
		}

		var parentIDs []uuid.UUID
		if meta.Kind == kindMasterChild {
			for key := range synced[meta.Parent] {
				id, parseErr := uuid.Parse(key)
				if parseErr == nil {
					parentIDs = append(parentIDs, id)
				}
			}
			if len(parentIDs) == 0 {
				continue
			}
		}

		keys, syncErr := s.syncTable(ctx, ref, pool, meta, parentIDs)
		if syncErr != nil {
			s.logger.Warn("sinkron tabel gagal", "store_id", ref.StoreID, "table", name, "err", syncErr)
			continue
		}

		synced[name] = keys
		totalRows += len(keys)
	}

	// Hapus baris pusat yang sudah tidak ada di cabang. Urutan dibalik agar
	// tabel anak (yang punya foreign key ke induk) dihapus lebih dulu.
	for i := len(order) - 1; i >= 0; i-- {
		name := order[i]
		keys, ok := synced[name]
		if !ok {
			continue
		}

		if err := s.deleteStale(ctx, ref, byName[name], keys); err != nil {
			s.logger.Warn("hapus data sinkron gagal", "store_id", ref.StoreID, "table", name, "err", err)
		}
	}

	if totalRows > 0 {
		s.logger.Info("sinkron cabang selesai", "store_id", ref.StoreID, "tables", len(plan), "rows", totalRows)
	}

	return nil
}

type tableKind int

const (
	kindOperational tableKind = iota
	kindMaster
	kindMasterChild
)

type scopeKind int

const (
	scopeAll scopeKind = iota
	scopeTenant
	scopeStore
	scopeParent
)

type tableMeta struct {
	Name      string
	Columns   []string
	Key       string
	Kind      tableKind
	Scope     scopeKind
	Parent    string
	ParentCol string
}

var excludedTables = map[string]struct{}{
	// Absensi hanya ditulis di database pusat.
	"attendances":        {},
	"activity_logs":      {},
	"audit_logs":         {},
	"auth_sessions":      {},
	"branch_databases":   {},
	"document_sequences": {},
	"otp_codes":          {},
	"permissions":        {},
	// Daftar bersama Merek/Tipe/Ring/Kategori hanya ditulis di pusat.
	"product_brand_types": {},
	"product_brands":      {},
	"product_categories":  {},
	"product_rings":       {},
	"refresh_tokens":     {},
	"role_permissions":   {},
	"roles":              {},
	"schema_migrations":  {},
	"stores":             {},
	"tenants":            {},
	"users":              {},
}

// Tabel yang ada di daftar master tetapi datanya milik cabang (bukan master
// global) sehingga harus disalin penuh sebagai data operasional.
var operationalOverrides = map[string]struct{}{
	"discounts":        {},
	"inventory_stocks": {},
}

func (s *Syncer) buildPlan(ctx context.Context, pool *pgxpool.Pool, branchSchema string) ([]tableMeta, error) {
	centralCols, err := s.tableColumns(ctx, s.central, "public")
	if err != nil {
		return nil, err
	}
	branchCols, err := s.tableColumns(ctx, pool, branchSchema)
	if err != nil {
		return nil, err
	}

	master := make(map[string]struct{}, len(branch.MasterTables()))
	for _, name := range branch.MasterTables() {
		master[name] = struct{}{}
	}

	plan := make([]tableMeta, 0, len(branchCols))

	for name, cols := range branchCols {
		central, ok := centralCols[name]
		if !ok {
			continue
		}
		if _, skip := excludedTables[name]; skip {
			continue
		}

		shared := intersectColumns(cols, central)
		if len(shared) == 0 {
			continue
		}

		key := ""
		if hasColumn(shared, "id") {
			key = "id"
		} else if hasColumn(shared, "product_id") {
			key = "product_id"
		}
		if key == "" {
			continue
		}

		meta := tableMeta{Name: name, Columns: shared, Key: key}
		_, isMaster := master[name]

		if isMaster && !isOperationalOverride(name) {
			switch name {
			case "product_brand_types":
				if !hasColumn(shared, "brand_id") {
					continue
				}
				meta.Kind = kindMasterChild
				meta.Scope = scopeParent
				meta.Parent = "product_brands"
				meta.ParentCol = "brand_id"
			case "product_tire_details", "product_wheel_details":
				if !hasColumn(shared, "product_id") {
					continue
				}
				meta.Kind = kindMasterChild
				meta.Scope = scopeParent
				meta.Parent = "products"
				meta.ParentCol = "product_id"
			case "library_car_sizes":
				if !hasColumn(shared, "car_id") {
					continue
				}
				meta.Kind = kindMasterChild
				meta.Scope = scopeParent
				meta.Parent = "library_cars"
				meta.ParentCol = "car_id"
			default:
				meta.Kind = kindMaster
				meta.Scope = scopeAll
			}
		} else {
			meta.Kind = kindOperational
			switch {
			case hasColumn(shared, "store_id"):
				meta.Scope = scopeStore
			case hasColumn(shared, "tenant_id"):
				meta.Scope = scopeTenant
			default:
				meta.Scope = scopeAll
			}
		}

		plan = append(plan, meta)
	}

	sort.Slice(plan, func(i, j int) bool { return plan[i].Name < plan[j].Name })

	return plan, nil
}

func isOperationalOverride(name string) bool {
	_, ok := operationalOverrides[name]
	return ok
}

func (s *Syncer) tableColumns(ctx context.Context, pool *pgxpool.Pool, schema string) (map[string][]string, error) {
	rows, err := pool.Query(ctx, `
		SELECT c.table_name, c.column_name
		FROM information_schema.columns c
		JOIN information_schema.tables t
		  ON t.table_schema = c.table_schema AND t.table_name = c.table_name
		WHERE t.table_type IN ('BASE TABLE', 'FOREIGN', 'FOREIGN TABLE') AND t.table_schema = $1
		ORDER BY c.table_name, c.ordinal_position`, schema)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string][]string)

	for rows.Next() {
		var table, column string
		if err := rows.Scan(&table, &column); err != nil {
			return nil, err
		}
		out[table] = append(out[table], column)
	}

	return out, rows.Err()
}

func (s *Syncer) syncTable(
	ctx context.Context,
	ref branchRef,
	pool *pgxpool.Pool,
	meta tableMeta,
	parentIDs []uuid.UUID,
) (map[string]struct{}, error) {
	rows, err := s.readBranchRows(ctx, ref, pool, meta, parentIDs)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return map[string]struct{}{}, nil
	}

	var tracked map[string]string
	if meta.Kind != kindOperational {
		tracked, err = s.loadTracked(ctx, ref.StoreID, meta.Name)
		if err != nil {
			return nil, err
		}
	}

	var centralKeys map[string]struct{}
	if meta.Kind == kindMaster {
		centralKeys, err = s.loadCentralKeys(ctx, meta)
		if err != nil {
			return nil, err
		}
	}

	var upserted, inserted []branchRow
	branchKeys := make([]string, 0, len(rows))
	centralKeysToTrack := make([]string, 0)

	branchTenant := ""
	if ref.HasTenant {
		branchTenant = ref.TenantID.String()
	}

	for _, row := range rows {
		switch meta.Kind {
		case kindOperational:
			upserted = append(upserted, row)
			branchKeys = append(branchKeys, row.Key)
		case kindMaster, kindMasterChild:
			source := tracked[row.Key]
			if source == sourceCentral {
				continue
			}
			if source == sourceBranch {
				upserted = append(upserted, row)
				branchKeys = append(branchKeys, row.Key)
				continue
			}

			if meta.Kind == kindMaster {
				// Baris master milik cabang ditandai tenant_id cabang. Baris
				// master tanpa tenant (data pusat lama) tetap dianggap milik
				// pusat agar ikut tersalin ke cabang baru.
				branchOwned := branchTenant != "" && row.Tenant == branchTenant
				if branchOwned {
					if _, exists := centralKeys[row.Key]; exists {
						upserted = append(upserted, row)
					} else {
						inserted = append(inserted, row)
					}
					branchKeys = append(branchKeys, row.Key)
					continue
				}

				if _, exists := centralKeys[row.Key]; exists {
					centralKeysToTrack = append(centralKeysToTrack, row.Key)
					continue
				}

				inserted = append(inserted, row)
				centralKeysToTrack = append(centralKeysToTrack, row.Key)
				continue
			}

			inserted = append(inserted, row)
			branchKeys = append(branchKeys, row.Key)
		}
	}

	tx, err := s.central.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if len(upserted) > 0 {
		if err := execRows(ctx, tx, upsertSQL(meta), upserted); err != nil {
			return nil, err
		}
	}
	if len(inserted) > 0 {
		if err := execRows(ctx, tx, insertSQL(meta), inserted); err != nil {
			return nil, err
		}
	}
	if len(centralKeysToTrack) > 0 {
		if err := trackRows(ctx, tx, ref.StoreID, meta.Name, centralKeysToTrack, sourceCentral, false); err != nil {
			return nil, err
		}
	}
	if len(branchKeys) > 0 {
		updateSource := meta.Kind == kindOperational
		if err := trackRows(ctx, tx, ref.StoreID, meta.Name, branchKeys, sourceBranch, updateSource); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	out := make(map[string]struct{}, len(branchKeys))
	for _, key := range branchKeys {
		out[key] = struct{}{}
	}

	return out, nil
}

type branchRow struct {
	Values []any
	Key    string
	Tenant string
}

func (s *Syncer) readBranchRows(
	ctx context.Context,
	ref branchRef,
	pool *pgxpool.Pool,
	meta tableMeta,
	parentIDs []uuid.UUID,
) ([]branchRow, error) {
	table := pgx.Identifier{ref.Schema, meta.Name}.Sanitize()
	tenantSelect := "NULL::text"
	if hasColumn(meta.Columns, "tenant_id") {
		tenantSelect = pgx.Identifier{"tenant_id"}.Sanitize() + "::text"
	}
	query := fmt.Sprintf(
		`SELECT %s, %s AS __tenant, %s::text FROM %s`,
		quoteColumns(meta.Columns),
		tenantSelect,
		pgx.Identifier{meta.Key}.Sanitize(),
		table,
	)

	args := make([]any, 0, 1)
	switch meta.Scope {
	case scopeTenant:
		if !ref.HasTenant {
			return nil, nil
		}
		query += ` WHERE tenant_id = $1`
		args = append(args, ref.TenantID)
	case scopeStore:
		query += ` WHERE store_id = $1`
		args = append(args, ref.StoreID)
	case scopeParent:
		if len(parentIDs) == 0 {
			return nil, nil
		}
		query += fmt.Sprintf(` WHERE %s = ANY($1)`, pgx.Identifier{meta.ParentCol}.Sanitize())
		args = append(args, parentIDs)
	case scopeAll:
	}

	rows, err := pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]branchRow, 0)

	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return nil, err
		}
		if len(values) < len(meta.Columns)+2 {
			continue
		}

		key, ok := values[len(values)-1].(string)
		if !ok {
			continue
		}

		tenant := ""
		if raw := values[len(values)-2]; raw != nil {
			if text, ok := raw.(string); ok {
				tenant = text
			}
		}

		out = append(out, branchRow{
			Values: values[:len(meta.Columns)],
			Key:    key,
			Tenant: tenant,
		})
	}

	return out, rows.Err()
}

func (s *Syncer) loadTracked(ctx context.Context, storeID uuid.UUID, table string) (map[string]string, error) {
	rows, err := s.central.Query(ctx, `
		SELECT row_key, source
		FROM branch_sync.rows
		WHERE store_id = $1 AND table_name = $2`, storeID, table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string]string)

	for rows.Next() {
		var key, source string
		if err := rows.Scan(&key, &source); err != nil {
			return nil, err
		}
		out[key] = source
	}

	return out, rows.Err()
}

func (s *Syncer) loadCentralKeys(ctx context.Context, meta tableMeta) (map[string]struct{}, error) {
	table := pgx.Identifier{"public", meta.Name}.Sanitize()
	query := fmt.Sprintf(`SELECT %s::text FROM %s`, pgx.Identifier{meta.Key}.Sanitize(), table)

	rows, err := s.central.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string]struct{})

	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		out[key] = struct{}{}
	}

	return out, rows.Err()
}

func (s *Syncer) deleteStale(
	ctx context.Context,
	ref branchRef,
	meta tableMeta,
	current map[string]struct{},
) error {
	rows, err := s.central.Query(ctx, `
		SELECT row_key
		FROM branch_sync.rows
		WHERE store_id = $1 AND table_name = $2 AND source = $3`,
		ref.StoreID, meta.Name, sourceBranch)
	if err != nil {
		return err
	}

	stale := make([]string, 0)
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			rows.Close()
			return err
		}
		if _, ok := current[key]; !ok {
			stale = append(stale, key)
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	if len(stale) == 0 {
		return nil
	}

	ids := make([]uuid.UUID, 0, len(stale))
	validKeys := make([]string, 0, len(stale))

	for _, key := range stale {
		id, parseErr := uuid.Parse(key)
		if parseErr != nil {
			s.logger.Warn("kunci sinkron bukan uuid", "table", meta.Name, "key", key)
			continue
		}
		ids = append(ids, id)
		validKeys = append(validKeys, key)
	}
	if len(ids) == 0 {
		return nil
	}

	tx, err := s.central.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	table := pgx.Identifier{"public", meta.Name}.Sanitize()
	keyColumn := pgx.Identifier{meta.Key}.Sanitize()

	for start := 0; start < len(ids); start += maxBatchRows {
		end := min(start+maxBatchRows, len(ids))
		if _, err := tx.Exec(ctx,
			fmt.Sprintf(`DELETE FROM %s WHERE %s = ANY($1)`, table, keyColumn),
			ids[start:end]); err != nil {
			return err
		}
	}

	for start := 0; start < len(validKeys); start += maxBatchRows {
		end := min(start+maxBatchRows, len(validKeys))
		if _, err := tx.Exec(ctx, `
			DELETE FROM branch_sync.rows
			WHERE store_id = $1 AND table_name = $2 AND source = $3 AND row_key = ANY($4)`,
			ref.StoreID, meta.Name, sourceBranch, validKeys[start:end]); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

func (s *Syncer) orderTables(ctx context.Context, plan []tableMeta) []string {
	names := make([]string, len(plan))
	inPlan := make(map[string]struct{}, len(plan))

	for i, meta := range plan {
		names[i] = meta.Name
		inPlan[meta.Name] = struct{}{}
	}
	sort.Strings(names)

	indegree := make(map[string]int, len(names))
	children := make(map[string]map[string]struct{}, len(names))

	for _, name := range names {
		indegree[name] = 0
	}

	rows, err := s.central.Query(ctx, `
		SELECT child.relname, parent.relname
		FROM pg_constraint c
		JOIN pg_class child ON child.oid = c.conrelid
		JOIN pg_namespace cn ON cn.oid = child.relnamespace
		JOIN pg_class parent ON parent.oid = c.confrelid
		JOIN pg_namespace pn ON pn.oid = parent.relnamespace
		WHERE c.contype = 'f' AND cn.nspname = 'public' AND pn.nspname = 'public'`)
	if err != nil {
		return names
	}
	defer rows.Close()

	for rows.Next() {
		var child, parent string
		if err := rows.Scan(&child, &parent); err != nil {
			return names
		}
		if child == parent {
			continue
		}
		if _, ok := inPlan[child]; !ok {
			continue
		}
		if _, ok := inPlan[parent]; !ok {
			continue
		}

		if children[parent] == nil {
			children[parent] = make(map[string]struct{})
		}
		if _, seen := children[parent][child]; seen {
			continue
		}
		children[parent][child] = struct{}{}
		indegree[child]++
	}
	if err := rows.Err(); err != nil {
		return names
	}

	queue := make([]string, 0)
	for _, name := range names {
		if indegree[name] == 0 {
			queue = append(queue, name)
		}
	}

	order := make([]string, 0, len(names))
	for len(queue) > 0 {
		name := queue[0]
		queue = queue[1:]
		order = append(order, name)

		kids := make([]string, 0, len(children[name]))
		for kid := range children[name] {
			kids = append(kids, kid)
		}
		sort.Strings(kids)

		for _, kid := range kids {
			indegree[kid]--
			if indegree[kid] == 0 {
				queue = append(queue, kid)
			}
		}
	}

	if len(order) < len(names) {
		seen := make(map[string]struct{}, len(order))
		for _, name := range order {
			seen[name] = struct{}{}
		}
		for _, name := range names {
			if _, ok := seen[name]; !ok {
				order = append(order, name)
			}
		}
	}

	return order
}

func upsertSQL(meta tableMeta) string {
	target := pgx.Identifier{"public", meta.Name}.Sanitize()
	cols := quoteColumns(meta.Columns)
	placeholders := make([]string, len(meta.Columns))
	for i := range placeholders {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
	}

	set := make([]string, 0, len(meta.Columns))
	for _, col := range meta.Columns {
		if col == meta.Key {
			continue
		}
		ident := pgx.Identifier{col}.Sanitize()
		set = append(set, ident+" = EXCLUDED."+ident)
	}

	conflict := pgx.Identifier{meta.Key}.Sanitize()
	if len(set) == 0 {
		return fmt.Sprintf(
			`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) DO NOTHING`,
			target, cols, strings.Join(placeholders, ", "), conflict)
	}

	return fmt.Sprintf(
		`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) DO UPDATE SET %s`,
		target, cols, strings.Join(placeholders, ", "), conflict, strings.Join(set, ", "))
}

func insertSQL(meta tableMeta) string {
	target := pgx.Identifier{"public", meta.Name}.Sanitize()
	cols := quoteColumns(meta.Columns)
	placeholders := make([]string, len(meta.Columns))
	for i := range placeholders {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
	}

	return fmt.Sprintf(
		`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) DO NOTHING`,
		target, cols, strings.Join(placeholders, ", "), pgx.Identifier{meta.Key}.Sanitize())
}

func execRows(ctx context.Context, tx pgx.Tx, query string, rows []branchRow) error {
	for start := 0; start < len(rows); start += maxBatchRows {
		end := min(start+maxBatchRows, len(rows))
		batch := &pgx.Batch{}

		for _, row := range rows[start:end] {
			batch.Queue(query, row.Values...)
		}

		results := tx.SendBatch(ctx, batch)
		for i := 0; i < batch.Len(); i++ {
			if _, err := results.Exec(); err != nil {
				_ = results.Close()
				return err
			}
		}
		if err := results.Close(); err != nil {
			return err
		}
	}

	return nil
}

func trackRows(
	ctx context.Context,
	tx pgx.Tx,
	storeID uuid.UUID,
	table string,
	keys []string,
	source string,
	updateSource bool,
) error {
	onConflict := `ON CONFLICT (store_id, table_name, row_key) DO NOTHING`
	if updateSource {
		onConflict = `ON CONFLICT (store_id, table_name, row_key) DO UPDATE SET source = EXCLUDED.source, synced_at = now()`
	}

	query := `INSERT INTO branch_sync.rows (store_id, table_name, row_key, source) VALUES ($1, $2, $3, $4) ` + onConflict

	for start := 0; start < len(keys); start += maxBatchRows {
		end := min(start+maxBatchRows, len(keys))
		batch := &pgx.Batch{}

		for _, key := range keys[start:end] {
			batch.Queue(query, storeID, table, key, source)
		}

		results := tx.SendBatch(ctx, batch)
		for i := 0; i < batch.Len(); i++ {
			if _, err := results.Exec(); err != nil {
				_ = results.Close()
				return err
			}
		}
		if err := results.Close(); err != nil {
			return err
		}
	}

	return nil
}

func intersectColumns(branchCols, centralCols []string) []string {
	available := make(map[string]struct{}, len(centralCols))
	for _, col := range centralCols {
		available[col] = struct{}{}
	}

	out := make([]string, 0, len(branchCols))
	for _, col := range branchCols {
		if _, ok := available[col]; ok {
			out = append(out, col)
		}
	}

	return out
}

func hasColumn(cols []string, name string) bool {
	for _, col := range cols {
		if col == name {
			return true
		}
	}

	return false
}

func quoteColumns(cols []string) string {
	quoted := make([]string, len(cols))
	for i, col := range cols {
		quoted[i] = pgx.Identifier{col}.Sanitize()
	}

	return strings.Join(quoted, ", ")
}