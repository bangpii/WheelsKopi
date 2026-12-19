package api

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Helper di file ini menggantikan "INSERT ... ON CONFLICT DO UPDATE" pada
// tabel barang (inventory_stocks, product_tire_details, product_wheel_details).
//
// Pada cabang yang databasenya dipecah (<toko>_penjualan + <toko>_barang),
// tabel barang di database penjualan adalah foreign table, dan PostgreSQL tidak
// mengizinkan ON CONFLICT DO UPDATE pada foreign table. Pola UPDATE lalu INSERT
// di bawah ini menghasilkan data yang sama persis, dan juga jalan di database
// biasa (pusat / cabang yang tidak dipecah).

// execer dipenuhi oleh pgx.Tx maupun *pgxpool.Pool.
type execer interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

// setStockQty menetapkan qty stok sebuah produk di sebuah toko (bukan menambah).
func setStockQty(ctx context.Context, db execer, tenantID, storeID, productID string, qty int64) error {
	tag, err := db.Exec(ctx, `
		UPDATE inventory_stocks
		SET qty = $3, updated_at = now()
		WHERE store_id = $1::uuid AND product_id = $2::uuid`,
		storeID, productID, qty)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		return nil
	}
	_, err = db.Exec(ctx, `
		INSERT INTO inventory_stocks (tenant_id, store_id, product_id, qty)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::uuid, $4)`,
		tenantID, storeID, productID, qty)
	return err
}

// applyStockDelta menambah/mengurangi stok (delta bisa negatif) dan mengembalikan
// qty terbaru. soldDelta ditambahkan ke kolom sold. Dipakai adjustStock.
func applyStockDelta(ctx context.Context, tx pgx.Tx, tenantID, storeID, productID string, delta, soldDelta int) (int, error) {
	// Kunci per (toko, produk) supaya dua transaksi bersamaan tidak berebut
	// membuat baris stok yang sama untuk pertama kali.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "stock:"+storeID+":"+productID); err != nil {
		return 0, err
	}

	var after int
	err := tx.QueryRow(ctx, `
		UPDATE inventory_stocks
		SET qty = qty + $3,
			sold = sold + $4,
			updated_at = now()
		WHERE store_id = $1::uuid AND product_id = $2::uuid
		RETURNING qty`,
		storeID, productID, delta, soldDelta).Scan(&after)
	if err == nil {
		return after, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return 0, err
	}

	err = tx.QueryRow(ctx, `
		INSERT INTO inventory_stocks (tenant_id, store_id, product_id, qty, sold)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::uuid, $4, $5)
		RETURNING qty`,
		tenantID, storeID, productID, delta, soldDelta).Scan(&after)
	return after, err
}

// upsertTireDetails menyimpan detail ban; field kosong tidak menimpa nilai lama.
func upsertTireDetails(ctx context.Context, db execer, productID, brand, tireType, treadSize, heightSize string, storeBilling float64) error {
	tag, err := db.Exec(ctx, `
		UPDATE product_tire_details SET
			tire_brand = COALESCE(NULLIF($2,''), tire_brand),
			tire_type = COALESCE(NULLIF($3,''), tire_type),
			tread_size = COALESCE(NULLIF($4,''), tread_size),
			height_size = COALESCE(NULLIF($5,''), height_size),
			store_billing = $6
		WHERE product_id = $1::uuid`,
		productID, brand, tireType, treadSize, heightSize, storeBilling)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		return nil
	}
	_, err = db.Exec(ctx, `
		INSERT INTO product_tire_details (product_id, tire_brand, tire_type, tread_size, height_size, store_billing)
		VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''), $6)`,
		productID, brand, tireType, treadSize, heightSize, storeBilling)
	return err
}

// upsertWheelDetails menyimpan detail velg; field kosong tidak menimpa nilai lama.
func upsertWheelDetails(ctx context.Context, db execer, productID, brand, wheelType, wide, hole, et, colour, nobes, itemCode string) error {
	tag, err := db.Exec(ctx, `
		UPDATE product_wheel_details SET
			brand = COALESCE(NULLIF($2,''), brand),
			wheel_type = COALESCE(NULLIF($3,''), wheel_type),
			wide = COALESCE(NULLIF($4,''), wide),
			hole = COALESCE(NULLIF($5,''), hole),
			et = COALESCE(NULLIF($6,''), et),
			colour = COALESCE(NULLIF($7,''), colour),
			nobes = COALESCE(NULLIF($8,''), nobes),
			item_code = COALESCE(NULLIF($9,''), item_code)
		WHERE product_id = $1::uuid`,
		productID, brand, wheelType, wide, hole, et, colour, nobes, itemCode)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		return nil
	}
	_, err = db.Exec(ctx, `
		INSERT INTO product_wheel_details (product_id, brand, wheel_type, wide, hole, et, colour, nobes, item_code)
		VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''), NULLIF($6,''), NULLIF($7,''), NULLIF($8,''), NULLIF($9,''))`,
		productID, brand, wheelType, wide, hole, et, colour, nobes, itemCode)
	return err
}