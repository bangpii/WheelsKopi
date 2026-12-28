package api

// Ubah / hapus Movement oleh Administrator, Owner, atau Owner cabang peminta,
// termasuk yang sudah di-ACC. Stok kedua cabang dikembalikan dulu, lalu (untuk
// ubah) dipindahkan lagi dengan isi yang baru.
//
// Dikunci bila sudah ada barang yang terjual atau sudah ada pembayaran.

import (
	"context"
	"errors"
	"net/http"

	"wheelskopi-backend/internal/auth"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func canOverrideTransfer(claim *auth.Claims, t transfer) bool {
	if claim == nil {
		return false
	}
	return isCentralRole(claim.Role) || (isBranchOwner(claim.Role) && claim.StoreID == t.RequesterStoreID)
}

// stockMoved: stok sudah (atau sebagian sudah) berpindah.
func stockMoved(t transfer) bool {
	return t.Status == transferApproved || t.Status == transferProcessing
}

// guardTransferChange menolak perubahan yang akan merusak penjualan atau uang.
func (h *Handler) guardTransferChange(ctx context.Context, central *pgxpool.Pool, t transfer) error {
	if len(t.Payments) > 0 || t.Paid {
		return refuse(http.StatusConflict, "Movement %s sudah ada pembayaran. Batalkan pembayarannya dulu.", t.Number)
	}
	if t.Status != transferApproved {
		return nil
	}
	ids := []string{}
	for _, item := range t.Items {
		if item.DestProductID != "" {
			ids = append(ids, item.DestProductID)
		}
	}
	// Database cabang peminta harus bisa dibaca; kalau tidak, jangan diubah.
	if _, err := h.soldQty(ctx, t.RequesterStoreID, ids); err != nil {
		return err
	}
	// Penjualan dibagi ke movement paling lama dulu (sama seperti kolom Terjual).
	rows, err := central.Query(ctx, transferSelect+` WHERE status = $1 AND requester_store_id::text = $2`,
		transferApproved, t.RequesterStoreID)
	if err != nil {
		return err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (transfer, error) { return scanTransfer(row) })
	if err != nil {
		return err
	}
	h.fillSold(ctx, list)
	for _, other := range list {
		if other.ID != t.ID {
			continue
		}
		for _, item := range other.Items {
			if item.SoldQty > 0 {
				return refuse(http.StatusConflict, "%s sudah ada yang terjual, movement %s tidak bisa diubah atau dihapus.", item.Name, t.Number)
			}
		}
	}
	return nil
}

// revertTransferStock mengembalikan stok ke cabang pemberi. Aman diulang:
// catatan stok asli dihapus setelah dibalik, sehingga tidak dibalik dua kali
// dan ACC berikutnya mencatat ulang dari awal.
func (h *Handler) revertTransferStock(ctx context.Context, central *pgxpool.Pool, t transfer) error {
	stores, err := branchStores(ctx, central)
	if err != nil {
		return err
	}
	source, okSource := findStore(stores, t.SourceStoreID)
	dest, okDest := findStore(stores, t.RequesterStoreID)
	if !okSource || !okDest {
		return refuse(http.StatusConflict, "Salah satu cabang sudah tidak aktif.")
	}
	sourcePool, err := h.storePool(ctx, source.ID)
	if err != nil {
		return err
	}
	destPool, err := h.storePool(ctx, dest.ID)
	if err != nil {
		return err
	}
	unlock := lockPools(sourcePool, destPool)
	defer unlock()

	reference := t.Number + "-batal"
	undo := func(ctx context.Context, tx pgx.Tx, store branchStore, productID, movementType string, delta int, note string) error {
		done, err := stockRecorded(ctx, tx, t.Number, store.ID, productID, movementType)
		if err != nil || !done {
			return err
		}
		if delta < 0 {
			var have int
			err := tx.QueryRow(ctx, `SELECT qty FROM inventory_stocks WHERE store_id = $1::uuid AND product_id = $2::uuid`,
				store.ID, productID).Scan(&have)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			if have < -delta {
				return refuse(http.StatusConflict, "Stok di %s tinggal %d, sebagian barang movement sudah keluar.", store.Name, have)
			}
		}
		if err := adjustStock(ctx, tx, store.TenantID, store.ID, productID, delta, reference, "", note, false); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `DELETE FROM stock_movements WHERE reference = $1 AND store_id = $2::uuid
			AND product_id = $3::uuid AND type = $4`, t.Number, store.ID, productID, movementType)
		return err
	}

	// Cabang peminta lebih dulu: bila stoknya kurang, belum ada yang berubah.
	if err := inTx(ctx, destPool, func(tx pgx.Tx) error {
		for _, item := range t.Items {
			if item.DestProductID == "" {
				continue
			}
			if err := undo(ctx, tx, dest, item.DestProductID, "Masuk", -item.Qty, "Batal movement dari "+source.Name); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	// Status "Diproses": bila terputus di sini, "Lanjutkan ACC" atau ulangi aksinya.
	if _, err := central.Exec(ctx, `UPDATE branch_transfers SET status = $2, updated_at = now() WHERE id = $1::uuid`,
		t.ID, transferProcessing); err != nil {
		return err
	}
	if err := inTx(ctx, sourcePool, func(tx pgx.Tx) error {
		for _, item := range t.Items {
			if err := undo(ctx, tx, source, item.ProductID, "Keluar", item.Qty, "Batal movement ke "+dest.Name); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	if _, err := central.Exec(ctx, `UPDATE branch_transfers SET status = $2, approved_date = NULL, arrival_date = NULL,
		approved_by = NULL, updated_at = now() WHERE id = $1::uuid`, t.ID, transferWaiting); err != nil {
		return err
	}
	h.syncStores(source.ID, dest.ID)
	h.broadcast("products.updated", map[string]string{"id": t.ID})
	return nil
}

// removeEmptyTransferred menghapus baris barang titipan di cabang peminta yang
// sudah kosong dan tidak dipakai movement lain.
func (h *Handler) removeEmptyTransferred(ctx context.Context, central *pgxpool.Pool, t transfer) {
	pool, err := h.storePool(ctx, t.RequesterStoreID)
	if err != nil {
		return
	}
	for _, item := range t.Items {
		if item.DestProductID == "" {
			continue
		}
		var used bool
		if err := central.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM branch_transfers b, jsonb_array_elements(b.items) e
			WHERE b.id <> $1::uuid AND (e->>'destProductId' = $2 OR e->>'productId' = $2))`,
			t.ID, item.DestProductID).Scan(&used); err != nil || used {
			continue
		}
		if sold, err := h.soldQty(ctx, t.RequesterStoreID, []string{item.DestProductID}); err != nil || sold[item.DestProductID] > 0 {
			continue
		}
		// Gagal hapus (mis. dipakai data lain) dibiarkan: stoknya sudah 0.
		_ = inTx(ctx, pool, func(tx pgx.Tx) error {
			var qty int
			if err := tx.QueryRow(ctx, `SELECT COALESCE(SUM(qty), 0)::int FROM inventory_stocks WHERE product_id = $1::uuid`,
				item.DestProductID).Scan(&qty); err != nil || qty != 0 {
				return err
			}
			if _, err := tx.Exec(ctx, `DELETE FROM inventory_stocks WHERE product_id = $1::uuid`, item.DestProductID); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `DELETE FROM products WHERE id = $1::uuid`, item.DestProductID)
			return err
		})
	}
}

// overrideEditTransfer mengubah movement yang stoknya sudah berpindah.
func (h *Handler) overrideEditTransfer(ctx context.Context, central *pgxpool.Pool, claim *auth.Claims, t transfer, body map[string]any) error {
	if err := h.guardTransferChange(ctx, central, t); err != nil {
		return err
	}
	if err := h.revertTransferStock(ctx, central, t); err != nil {
		return err
	}

	// Barang yang tetap ada memakai harga ACC semula.
	old := map[string]transferItem{}
	for _, item := range t.Items {
		old[item.ProductID] = item
	}
	input := map[string]any{}
	for key, value := range body {
		input[key] = value
	}
	input["requester_store_id"] = t.RequesterStoreID

	dates := map[string]any{"approved_date": t.ApprovedDate, "arrival_date": t.ArrivalDate}
	reapply := func(next transfer) error {
		if _, err := central.Exec(ctx, `UPDATE branch_transfers SET source_store_id = $2::uuid, source_name = $3,
			request_date = $4::date, notes = $5, items = $6::jsonb, total = $7, updated_at = now() WHERE id = $1::uuid`,
			t.ID, next.SourceStoreID, next.SourceName, next.RequestDate, next.Notes, jsonValue(next.Items), next.Total); err != nil {
			return err
		}
		if t.Status != transferApproved {
			return nil // belum selesai di-ACC: tetap Menunggu
		}
		next.ID, next.Number, next.Status = t.ID, t.Number, transferWaiting
		return h.approveTransfer(ctx, central, claim, next, dates)
	}

	next, err := h.draftTransfer(ctx, central, claim, input)
	if err != nil {
		// Isian baru ditolak: pasang lagi isi semula.
		restore := t
		for i := range restore.Items {
			restore.Items[i].Locked = true
		}
		if restoreErr := reapply(restore); restoreErr != nil {
			return restoreErr
		}
		return err
	}
	next.Total = 0
	for i := range next.Items {
		item := &next.Items[i]
		if prev, ok := old[item.ProductID]; ok && next.SourceStoreID == t.SourceStoreID {
			item.Price, item.UnitCost, item.Locked = prev.Price, prev.UnitCost, true
		}
		next.Total += item.Price * float64(item.Qty)
	}
	if err := reapply(next); err != nil {
		return err
	}
	// Barang yang dikeluarkan dari movement: baris titipannya sudah kosong.
	h.removeEmptyTransferred(ctx, central, t)
	return nil
}
