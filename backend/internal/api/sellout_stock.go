package api

// Pemotongan stok untuk penjualan. Stok tidak boleh minus.

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"
)

// stockError berarti stok tidak cukup (bukan kerusakan server).
type stockError struct {
	name      string
	available int
}

func (e *stockError) Error() string {
	if e.available <= 0 {
		return fmt.Sprintf("Stok %s habis.", e.name)
	}

	return fmt.Sprintf("Stok %s tidak cukup, sisa %d.", e.name, e.available)
}

func writeStockError(w http.ResponseWriter, err error) {
	var shortage *stockError
	if errors.As(err, &shortage) {
		writeError(w, http.StatusConflict, "insufficient_stock", shortage.Error())
		return
	}
	writeError(w, http.StatusInternalServerError, "stock_failed", err.Error())
}

// sellStock memotong stok untuk penjualan.
//
// Urutan sumber stok:
//  1. baris stok milik toko yang dipilih di sellout;
//  2. bila toko itu belum punya baris stok, toko pemilik stok barang tersebut;
//  3. bila barang belum punya baris stok sama sekali, angka stok di Distribusi
//     (products.meta.stok) dipakai sebagai stok awal.
//
// Tanpa langkah 2 dan 3, baris baru dibuat mulai dari 0 lalu menjadi -1.
func sellStock(ctx context.Context, tx pgx.Tx, tenantID, storeID, productID string, qty int, reference, userID, notes string) error {
	if storeID == "" || productID == "" || qty <= 0 {
		return nil
	}
	// Dua penjualan bersamaan untuk barang yang sama antre di sini.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "sell:"+productID); err != nil {
		return err
	}

	var name string
	var listed int
	if err := tx.QueryRow(ctx, `
		SELECT name, COALESCE(NULLIF(meta->>'stok', '')::numeric, 0)::int
		FROM products WHERE id = $1::uuid`, productID).Scan(&name, &listed); err != nil {
		return err
	}

	var source string
	var available int
	err := tx.QueryRow(ctx, `
		SELECT store_id::text, qty FROM inventory_stocks
		WHERE product_id = $1::uuid
		ORDER BY (store_id = $2::uuid) DESC, qty DESC
		LIMIT 1`, productID, storeID).Scan(&source, &available)
	noRow := errors.Is(err, pgx.ErrNoRows)
	if err != nil && !noRow {
		return err
	}
	if noRow {
		source, available = storeID, listed
	}

	if available < qty {
		return &stockError{name: name, available: max(available, 0)}
	}
	if noRow {
		if err := setStockQty(ctx, tx, tenantID, source, productID, int64(available)); err != nil {
			return err
		}
	}

	return adjustStock(ctx, tx, tenantID, source, productID, -qty, reference, userID, notes, true)
}

// stockSourceStore mencari toko tempat stok sebuah sellout diambil.
func stockSourceStore(ctx context.Context, tx pgx.Tx, reference, productID, fallback string) string {
	var storeID string
	err := tx.QueryRow(ctx, `
		SELECT store_id::text FROM stock_movements
		WHERE reference = $1 AND product_id = $2::uuid AND type = 'Keluar' AND store_id IS NOT NULL
		ORDER BY created_at DESC LIMIT 1`, reference, productID).Scan(&storeID)
	if err != nil || storeID == "" {
		return fallback
	}

	return storeID
}
