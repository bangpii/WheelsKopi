package branch

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func propagationKeyColumn(table string) string {
	switch table {
	case "product_tire_details", "product_wheel_details":
		return "product_id"
	default:
		return "id"
	}
}

func (m *Manager) PropagateCentralRow(ctx context.Context, table, key string, deleted bool) error {
	return m.propagateCentralRows(ctx, table, key, deleted, nil)
}

func (m *Manager) PropagateCentralRowTo(ctx context.Context, table, key string, deleted bool, storeIDs []uuid.UUID) error {
	if len(storeIDs) == 0 {
		return m.PropagateCentralRow(ctx, table, key, deleted)
	}
	return m.propagateCentralRows(ctx, table, key, deleted, storeIDs)
}

func (m *Manager) propagateCentralRows(ctx context.Context, table, key string, deleted bool, storeIDs []uuid.UUID) error {
	if m == nil || !m.Ready() || strings.TrimSpace(key) == "" {
		return nil
	}
	if err := EnsureSyncMeta(ctx, m.central); err != nil {
		return err
	}

	branches, err := m.List(ctx)
	if err != nil {
		return err
	}

	wanted := make(map[uuid.UUID]bool, len(storeIDs))
	for _, storeID := range storeIDs {
		if storeID != uuid.Nil {
			wanted[storeID] = true
		}
	}
	if len(storeIDs) > 0 && len(wanted) == 0 {
		return nil
	}

	keyColumn := propagationKeyColumn(table)

	for _, info := range branches {
		if info.Status != "active" {
			continue
		}
		storeID, parseErr := uuid.Parse(info.StoreID)
		if parseErr != nil {
			continue
		}
		if len(wanted) > 0 && !wanted[storeID] {
			continue
		}
		pool, routed, poolErr := m.Pool(ctx, storeID)
		if poolErr != nil {
			m.logger.Warn("propagasi pusat: pool cabang gagal", "store_id", info.StoreID, "err", poolErr)
			continue
		}
		if !routed || pool == nil {
			continue
		}

		schema := "public"
		if !strings.EqualFold(info.Mode, "database") && info.DatabaseName != "" {
			schema = info.DatabaseName
		}

		if err := m.propagateCentralToBranch(ctx, pool, schema, storeID, table, keyColumn, key, deleted); err != nil {
			m.logger.Warn("propagasi pusat ke cabang gagal", "store_id", info.StoreID, "table", table, "err", err)
		}
	}

	return nil
}

func (m *Manager) MarkRowsFromBranch(ctx context.Context, storeID uuid.UUID, table string, keys ...string) error {
	if m == nil || !m.Ready() || storeID == uuid.Nil || len(keys) == 0 {
		return nil
	}
	if err := EnsureSyncMeta(ctx, m.central); err != nil {
		return err
	}
	query := `INSERT INTO branch_sync.rows (store_id, table_name, row_key, source)
		VALUES ($1, $2, $3, 'branch')
		ON CONFLICT (store_id, table_name, row_key)
		DO UPDATE SET source = 'branch', synced_at = now()`
	for _, key := range keys {
		if strings.TrimSpace(key) == "" {
			continue
		}
		if _, err := m.central.Exec(ctx, query, storeID, table, key); err != nil {
			return err
		}
	}
	return nil
}

func (m *Manager) propagateCentralToBranch(
	ctx context.Context,
	pool *pgxpool.Pool,
	schema string,
	storeID uuid.UUID,
	table, keyColumn, key string,
	deleted bool,
) error {
	target := pgx.Identifier{schema, table}.Sanitize()
	keyIdent := pgx.Identifier{keyColumn}.Sanitize()

	if deleted {
		if _, err := pool.Exec(ctx, fmt.Sprintf(`DELETE FROM %s WHERE %s = $1::uuid`, target, keyIdent), key); err != nil {
			return err
		}
		if _, err := m.central.Exec(ctx, `DELETE FROM branch_sync.rows WHERE store_id = $1 AND table_name = $2 AND row_key = $3`, storeID, table, key); err != nil {
			return err
		}
		return nil
	}

	source := pgx.Identifier{"public", table}.Sanitize()
	sourceCols, err := tableColumns(ctx, m.central, source)
	if err != nil {
		return err
	}
	targetCols, err := tableColumns(ctx, pool, target)
	if err != nil {
		return err
	}
	columns := sharedColumns(sourceCols, targetCols)
	if len(columns) == 0 || !hasColumn(columns, keyColumn) {
		return fmt.Errorf("kolom %s tidak tersedia untuk %s", keyColumn, table)
	}

	rows, err := m.central.Query(ctx, fmt.Sprintf(
		`SELECT %s FROM %s WHERE %s = $1::uuid`,
		quoteColumns(columns), source, keyIdent,
	), key)
	if err != nil {
		return err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil
	}
	values, err := rows.Values()
	if err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for i, column := range columns {
		if column == "tenant_id" {
			values[i] = nil
		}
	}

	placeholders := make([]string, len(columns))
	for i := range columns {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
	}
	updates := make([]string, 0, len(columns))
	for _, column := range columns {
		if column == keyColumn {
			continue
		}
		ident := pgx.Identifier{column}.Sanitize()
		updates = append(updates, ident+" = EXCLUDED."+ident)
	}

	if isStockTable(table) {
		// Tabel barang bisa berupa foreign table (database cabang dipecah),
		// yang tidak mendukung ON CONFLICT DO UPDATE.
		if err := upsertByKey(ctx, pool, target, keyColumn, columns, values); err != nil {
			return err
		}
	} else {
		upsert := fmt.Sprintf(
			`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) DO UPDATE SET %s`,
			target, quoteColumns(columns), strings.Join(placeholders, ", "), keyIdent, strings.Join(updates, ", "),
		)
		if _, err := pool.Exec(ctx, upsert, values...); err != nil {
			return err
		}
	}

	_, err = m.central.Exec(ctx, `INSERT INTO branch_sync.rows (store_id, table_name, row_key, source)
		VALUES ($1, $2, $3, 'central')
		ON CONFLICT (store_id, table_name, row_key)
		DO UPDATE SET source = 'central', synced_at = now()`, storeID, table, key)
	return err
}

func (m *Manager) PropagateBranchRow(ctx context.Context, storeID uuid.UUID, table, key string, deleted bool) error {
	if m == nil || !m.Ready() || storeID == uuid.Nil || strings.TrimSpace(key) == "" {
		return nil
	}
	if err := EnsureSyncMeta(ctx, m.central); err != nil {
		return err
	}
	pool, routed, err := m.Pool(ctx, storeID)
	if err != nil {
		return err
	}
	if !routed || pool == nil {
		return nil
	}

	var info BranchInfo
	infos, err := m.List(ctx)
	if err != nil {
		return err
	}
	for _, item := range infos {
		if item.StoreID == storeID.String() {
			info = item
			break
		}
	}
	schema := "public"
	if !strings.EqualFold(info.Mode, "database") && info.DatabaseName != "" {
		schema = info.DatabaseName
	}

	keyColumn := propagationKeyColumn(table)
	if err := m.propagateBranchToCentral(ctx, pool, schema, storeID, table, keyColumn, key, deleted); err != nil {
		return err
	}
	return nil
}

func (m *Manager) propagateBranchToCentral(
	ctx context.Context,
	pool *pgxpool.Pool,
	schema string,
	storeID uuid.UUID,
	table, keyColumn, key string,
	deleted bool,
) error {
	source := pgx.Identifier{schema, table}.Sanitize()
	target := pgx.Identifier{"public", table}.Sanitize()
	keyIdent := pgx.Identifier{keyColumn}.Sanitize()

	if deleted {
		if _, err := m.central.Exec(ctx, fmt.Sprintf(`DELETE FROM %s WHERE %s = $1::uuid`, target, keyIdent), key); err != nil {
			return err
		}
		_, err := m.central.Exec(ctx, `DELETE FROM branch_sync.rows WHERE store_id = $1 AND table_name = $2 AND row_key = $3`, storeID, table, key)
		return err
	}

	sourceCols, err := tableColumns(ctx, pool, source)
	if err != nil {
		return err
	}
	targetCols, err := tableColumns(ctx, m.central, target)
	if err != nil {
		return err
	}
	columns := sharedColumns(sourceCols, targetCols)
	if len(columns) == 0 || !hasColumn(columns, keyColumn) {
		return fmt.Errorf("kolom %s tidak tersedia untuk %s", keyColumn, table)
	}

	rows, err := pool.Query(ctx, fmt.Sprintf(
		`SELECT %s FROM %s WHERE %s = $1::uuid`,
		quoteColumns(columns), source, keyIdent,
	), key)
	if err != nil {
		return err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil
	}
	values, err := rows.Values()
	if err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()

	placeholders := make([]string, len(columns))
	for i := range columns {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
	}
	updates := make([]string, 0, len(columns))
	for _, column := range columns {
		if column == keyColumn {
			continue
		}
		ident := pgx.Identifier{column}.Sanitize()
		updates = append(updates, ident+" = EXCLUDED."+ident)
	}
	upsert := fmt.Sprintf(
		`INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) DO UPDATE SET %s`,
		target, quoteColumns(columns), strings.Join(placeholders, ", "), keyIdent, strings.Join(updates, ", "),
	)
	if _, err := m.central.Exec(ctx, upsert, values...); err != nil {
		return err
	}

	_, err = m.central.Exec(ctx, `INSERT INTO branch_sync.rows (store_id, table_name, row_key, source)
		VALUES ($1, $2, $3, 'branch')
		ON CONFLICT (store_id, table_name, row_key)
		DO UPDATE SET source = 'branch', synced_at = now()`, storeID, table, key)
	return err
}