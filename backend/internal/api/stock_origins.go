package api

// Asal PO stok hasil movement: barang di cabang peminta memakai tanggal PO
// milik cabang pemberi. Hanya membaca, tidak mengubah stok atau harga.

import (
	"context"
	"log"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
)

type originLot struct {
	Date     string `json:"date"`
	Qty      int    `json:"qty"`
	PONumber string `json:"poNumber"`
}

// PO diterima milik satu barang, terbaru dulu.
const originLotsSQL = `
	SELECT po.po_date::text, po.number,
		COALESCE(
			(SELECT SUM(i.qty) FROM purchase_order_items i WHERE i.purchase_order_id = po.id AND i.product_id = $1::uuid),
			NULLIF(po.meta->>'qty', '')::numeric, 0)::int
	FROM purchase_orders po
	WHERE po.received AND (
		EXISTS (SELECT 1 FROM purchase_order_items i WHERE i.purchase_order_id = po.id AND i.product_id = $1::uuid)
		OR po.meta->>'productId' = $1
		OR (COALESCE(po.meta->>'productId', '') = '' AND lower(po.meta->>'item') = (SELECT lower(name) FROM products WHERE id = $1::uuid)))
	ORDER BY po.po_date DESC, po.number DESC`

func originLots(ctx context.Context, db *pgxpool.Pool, productID string) ([]originLot, error) {
	rows, err := db.Query(ctx, originLotsSQL, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []originLot{}
	for rows.Next() {
		var lot originLot
		if err := rows.Scan(&lot.Date, &lot.PONumber, &lot.Qty); err != nil {
			return nil, err
		}
		if lot.Qty > 0 {
			out = append(out, lot)
		}
	}
	return out, rows.Err()
}

// movedLots: FIFO. Sisa stok pemberi (skip) dianggap dari PO terbaru, unit yang
// dipindah berasal dari PO tepat sebelumnya. Bila PO tidak cukup, pakai PO tertua.
func movedLots(lots []originLot, skip, qty int) []originLot {
	out := []originLot{}
	for _, lot := range lots {
		used := min(skip, lot.Qty)
		skip -= used
		if n := min(lot.Qty-used, qty); n > 0 {
			out = append(out, originLot{lot.Date, n, lot.PONumber})
			qty -= n
		}
	}
	if qty > 0 && len(lots) > 0 {
		oldest := lots[len(lots)-1]
		out = append(out, originLot{oldest.Date, qty, oldest.PONumber})
	}
	return out
}

func (h *Handler) handleStockOrigins(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	central, err := h.centralPool(ctx)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	stores, err := branchStores(ctx, central)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	// Semua movement dibaca (urut lama ke baru) supaya pindahan berantai ikut terbawa.
	rows, err := central.Query(ctx, transferSelect+` WHERE status = $1 ORDER BY approved_date, number`, transferApproved)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	defer rows.Close()
	list := []transfer{}
	for rows.Next() {
		t, err := scanTransfer(rows)
		if err != nil {
			writeTransferError(w, err)
			return
		}
		list = append(list, t)
	}
	if err := rows.Err(); err != nil {
		writeTransferError(w, err)
		return
	}
	rows.Close()

	all := map[string][]originLot{}
	visible := map[string][]originLot{}
	for _, t := range list {
		source, found := findStore(stores, t.SourceStoreID)
		if !found {
			continue
		}
		pool, err := h.storePool(ctx, source.ID)
		if err != nil {
			log.Printf("movement: asal PO %s: %v", source.Name, err)
			continue
		}
		for _, item := range t.Items {
			if item.DestProductID == "" {
				continue
			}
			lots, err := originLots(ctx, pool, item.ProductID)
			if err == nil && len(lots) == 0 && pool != central {
				lots, err = originLots(ctx, central, item.ProductID)
			}
			if err != nil {
				log.Printf("movement: asal PO %s: %v", t.Number, err)
				continue
			}
			// Barang pemberi yang juga hasil movement membawa asal PO-nya.
			lots = append(lots, all[item.ProductID]...)
			stock := 0
			if current, err := sourceCatalog(ctx, pool, source, item.ProductID); err == nil && len(current) > 0 {
				stock = max(current[0].Stock, 0)
			}
			moved := movedLots(lots, stock, item.Qty)
			all[item.DestProductID] = append(all[item.DestProductID], moved...)
			if isCentralRole(claim.Role) || t.RequesterStoreID == claim.StoreID {
				visible[item.DestProductID] = append(visible[item.DestProductID], moved...)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": visible})
}
