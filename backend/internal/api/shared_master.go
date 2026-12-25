package api

// Master "Kelola Merek, Tipe, Ring & Kategori": satu daftar bersama untuk pusat
// dan semua cabang. Selalu ditulis ke database pusat, lalu disalin ke cabang.

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

var sharedMasterTables = map[string]bool{
	"product_categories":  true,
	"product_brands":      true,
	"product_brand_types": true,
	"product_rings":       true,
}

// existingSharedRow mencari nilai yang sama (tanpa membedakan huruf besar/kecil)
// supaya dua cabang yang menginput nama yang sama memakai satu baris.
func existingSharedRow(ctx context.Context, pool *pgxpool.Pool, table string, body map[string]any) []byte {
	var condition string
	var args []any
	switch table {
	case "product_categories":
		condition = `lower(btrim(name)) = lower(btrim($1)) AND COALESCE(kind::text, 'Others') = COALESCE(NULLIF($2, ''), 'Others')`
		args = []any{asString(body["name"]), asString(body["kind"])}
	case "product_brands":
		condition = `lower(btrim(name)) = lower(btrim($1)) AND kind = COALESCE(NULLIF($2, ''), 'Ban')`
		args = []any{asString(body["name"]), asString(body["kind"])}
	case "product_brand_types":
		condition = `lower(btrim(name)) = lower(btrim($1)) AND brand_id = NULLIF($2, '')::uuid`
		args = []any{asString(body["name"]), asString(body["brand_id"])}
	case "product_rings":
		condition = `lower(btrim(size)) = lower(btrim($1))`
		args = []any{asString(body["size"])}
	default:
		return nil
	}
	var raw []byte
	query := "SELECT row_to_json(t) FROM " + sqlIdent(table) + " t WHERE " + condition + " ORDER BY t.created_at LIMIT 1"
	if err := pool.QueryRow(ctx, query, args...).Scan(&raw); err != nil {
		return nil
	}
	return raw
}
