package api

// Asal PO stok hasil movement: barang di cabang peminta memakai tanggal PO
// milik cabang pemberi. Hanya membaca, tidak mengubah stok atau harga.

import (
	"context"
	"errors"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type originLot struct {
	Date     string `json:"date"`
	Qty      int    `json:"qty"`
	PONumber string `json:"poNumber"`
}

// PO diterima milik satu barang. Aturan pencocokannya SAMA dengan tampilan cabang
// pemberi (lib/stock-age.ts, lotsOf): nomor PO yang tersimpan di barang, id barang,
// kode barang, lalu kategori + nama. Kolom meta didahulukan, seperti di frontend.
const originProductSQL = `
	SELECT COALESCE(p.meta->>'poNumber', ''),
		lower(btrim(COALESCE(NULLIF(p.meta->>'kodeBarang', ''), row_to_json(p)->>'item_code', ''))),
		lower(btrim(COALESCE(NULLIF(p.meta->>'namaBarang', ''), p.name))),
		COALESCE(NULLIF(p.meta->>'kategoriUtama', ''), p.kind),
		COALESCE(NULLIF(p.meta->>'branchScope', ''), p.meta->>'stockOwner', '')
	FROM products p WHERE p.id = $1::uuid`

const originLotsSQL = `
	SELECT po.number,
		COALESCE(po.meta->>'date', ''),
		COALESCE(po.po_date::text, ''),
		COALESCE(NULLIF(po.meta->>'deliverTo', ''), po.deliver_to, ''),
		COALESCE(
			NULLIF(po.meta->>'qty', '')::numeric,
			(SELECT SUM(i.qty) FROM purchase_order_items i WHERE i.purchase_order_id = po.id AND i.product_id = $1::uuid),
			(SELECT SUM(i.qty) FROM purchase_order_items i WHERE i.purchase_order_id = po.id),
			0)::int
	FROM purchase_orders po
	WHERE (po.received OR po.meta->>'received' = 'true') AND (
		($2 <> '' AND po.number = $2)
		OR EXISTS (SELECT 1 FROM purchase_order_items i WHERE i.purchase_order_id = po.id AND i.product_id = $1::uuid)
		OR po.meta->>'productId' = $1::text
		OR (COALESCE(po.meta->>'productId', '') = '' AND CASE
			WHEN $3 <> '' AND btrim(COALESCE(po.meta->>'kodeBarang', '')) <> ''
				THEN lower(btrim(po.meta->>'kodeBarang')) = $3
			ELSE lower(btrim(COALESCE(po.meta->>'item', ''))) = $4
				AND COALESCE(NULLIF(po.meta->>'category', ''), po.category) = $5
		END))`

var originMonths = map[string]time.Month{
	"jan": 1, "feb": 2, "mar": 3, "apr": 4, "mei": 5, "may": 5, "jun": 6, "jul": 7,
	"agu": 8, "aug": 8, "sep": 9, "okt": 10, "oct": 10, "nov": 11, "des": 12, "dec": 12,
}

// originDate membaca tanggal PO seperti parseDisplayDate di frontend
// (2026-12-28, 28/12/2026, atau 28 Des 2026). Hasil kosong bila tidak terbaca.
func originDate(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 10 {
		if _, err := time.Parse("2006-01-02", value[:10]); err == nil {
			return value[:10]
		}
	}
	if t, err := time.Parse("2/1/2006", value); err == nil {
		return t.Format("2006-01-02")
	}
	parts := strings.Fields(value)
	if len(parts) != 3 || len(parts[1]) < 3 {
		return ""
	}
	month, ok := originMonths[strings.ToLower(parts[1][:3])]
	day, errDay := strconv.Atoi(parts[0])
	year, errYear := strconv.Atoi(parts[2])
	if !ok || errDay != nil || errYear != nil {
		return ""
	}
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
}

// newestFirst: urutan yang dipakai movedLots.
func newestFirst(lots []originLot) {
	sort.SliceStable(lots, func(i, j int) bool { return lots[i].Date > lots[j].Date })
}

func originLots(ctx context.Context, db *pgxpool.Pool, productID string) ([]originLot, error) {
	var poNumber, code, name, kind, owner string
	err := db.QueryRow(ctx, originProductSQL, productID).Scan(&poNumber, &code, &name, &kind, &owner)
	if errors.Is(err, pgx.ErrNoRows) {
		return []originLot{}, nil
	}
	if err != nil {
		return nil, err
	}
	rows, err := db.Query(ctx, originLotsSQL, productID, poNumber, code, name, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	all, own := []originLot{}, []originLot{}
	for rows.Next() {
		var lot originLot
		var metaDate, columnDate, deliverTo string
		if err := rows.Scan(&lot.PONumber, &metaDate, &columnDate, &deliverTo, &lot.Qty); err != nil {
			return nil, err
		}
		if lot.Date = originDate(metaDate); lot.Date == "" {
			lot.Date = originDate(columnDate)
		}
		if lot.Qty <= 0 || lot.Date == "" {
			continue
		}
		all = append(all, lot)
		if owner != "" && deliverTo == owner {
			own = append(own, lot)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Utamakan PO toko pemilik stok, sama seperti di frontend.
	if len(own) > 0 {
		all = own
	}
	newestFirst(all)
	return all, nil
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
			// Barang pemberi yang sendirinya hasil movement sudah membawa asal PO,
			// jadi tidak dicari lagi di pusat (bisa kena PO cabang lain).
			if err == nil && len(lots) == 0 && len(all[item.ProductID]) == 0 && pool != central {
				lots, err = originLots(ctx, central, item.ProductID)
			}
			if err != nil {
				log.Printf("movement: asal PO %s: %v", t.Number, err)
				continue
			}
			// Barang pemberi yang juga hasil movement membawa asal PO-nya.
			lots = append(lots, all[item.ProductID]...)
			newestFirst(lots)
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
