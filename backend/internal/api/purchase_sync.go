package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// Alur Distribusi -> Purchase Order -> Receipt PO dihitung dan dimiliki frontend
// (stok, UP, modal/pcs, shipping fee per set). Backend hanya menyimpan hasilnya
// apa adanya supaya angkanya sama persis setelah data dimuat ulang. Karena itu
// request dari frontend membawa "frontend_managed": true, dan pada mode itu
// backend TIDAK menambah stok atau membuat produk sendiri (sudah dilakukan
// frontend lewat endpoint /products), sehingga tidak ada stok ganda.

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func looksLikeUUID(value string) bool { return uuidPattern.MatchString(strings.TrimSpace(value)) }

// metaJSON mengambil objek "meta" dari body sebagai teks JSON untuk kolom jsonb.
// Mengembalikan nil (NULL) bila tidak ada.
func metaJSON(body map[string]any) any {
	value, ok := body["meta"]
	if !ok || value == nil {
		return nil
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return nil
	}
	return string(raw)
}

type purchaseLine struct {
	item      map[string]any
	productID string
	name      string
	qty       int
	price     float64
	discount  float64
	total     float64
}

// lookupProduct mencari produk yang sudah ada tanpa membuat produk baru.
func lookupProduct(ctx context.Context, tx pgx.Tx, item map[string]any, fallbackName string) (string, error) {
	if productID := asString(item["product_id"]); looksLikeUUID(productID) {
		var existing string
		if err := tx.QueryRow(ctx, `SELECT id::text FROM products WHERE id = $1::uuid`, productID).Scan(&existing); err == nil {
			return existing, nil
		}
	}
	sku := pick(item, "sku", "kodeBarang", "item_code")
	name := firstNonEmpty(pick(item, "name", "namaBarang", "product_name"), fallbackName)
	if name == "" && sku == "" {
		return "", nil
	}
	return findProduct(ctx, tx, sku, name)
}

func buildPurchaseLine(item map[string]any, index int) purchaseLine {
	qty := int(asInt(firstAny(item, "qty", "quantity")))
	price := asFloat(firstAny(item, "price", "harga", "raw_price"))
	discount := asFloat(firstAny(item, "discount", "disc"))
	total := asFloat(firstAny(item, "total_price", "total"))
	if total == 0 {
		total = price*float64(qty) - discount
	}
	if total < 0 {
		total = 0
	}
	name := firstNonEmpty(pick(item, "name", "namaBarang", "product_name"), "Item "+itoa(index+1))

	return purchaseLine{item: item, name: name, qty: qty, price: price, discount: discount, total: total}
}

func insertPurchaseItem(ctx context.Context, tx pgx.Tx, poID string, line purchaseLine) error {
	item := line.item
	_, err := tx.Exec(ctx, `
		INSERT INTO purchase_order_items (
			purchase_order_id, product_id, name, qty, price, discount, total_price,
			item_code, brand, product_type, ring, wide, hole, et, item_label,
			standard_price, discount_percent, raw_price, raw_case, raw_price_after_disc,
			shipping_fee, modal_per_set, modal_toko, notes
		) VALUES (
			$1::uuid, NULLIF($2,'')::uuid, $3, $4, $5, $6, $7,
			NULLIF($8,''), NULLIF($9,''), NULLIF($10,''), NULLIF($11,''), NULLIF($12,''), NULLIF($13,''), NULLIF($14,''), NULLIF($15,''),
			$16, $17, $18, $19, $20, $21, $22, $23, NULLIF($24,'')
		)`,
		poID, line.productID, line.name, line.qty, line.price, line.discount, line.total,
		pick(item, "item_code", "kodeBarang"), pick(item, "brand", "merek"), pick(item, "product_type", "type"),
		pick(item, "ring"), pick(item, "wide"), pick(item, "hole"), pick(item, "et"), pick(item, "item_label"),
		asFloat(firstAny(item, "standard_price", "standarPrice")), asFloat(firstAny(item, "discount_percent", "discPercent")),
		asFloat(firstAny(item, "raw_price", "rawPrice")), asFloat(firstAny(item, "raw_case", "rawCase")),
		asFloat(firstAny(item, "raw_price_after_disc", "rawPriceAfterDisc")), asFloat(firstAny(item, "shipping_fee", "shipFee")),
		asFloat(firstAny(item, "modal_per_set", "modalPerSet")), asFloat(firstAny(item, "modal_toko", "modalToko")),
		asString(item["notes"]))

	return err
}

// resolvePurchaseOrderID mencari id PO dari id (hanya bila UUID valid) atau nomor PO.
// Id sementara dari frontend (mis. "PO-001-1733...") diabaikan.
func resolvePurchaseOrderID(ctx context.Context, tx pgx.Tx, rawID, poNumber string) string {
	var id string
	if looksLikeUUID(rawID) {
		if err := tx.QueryRow(ctx, `SELECT id::text FROM purchase_orders WHERE id = $1::uuid`, rawID).Scan(&id); err == nil {
			return id
		}
	}
	if strings.TrimSpace(poNumber) != "" {
		if err := tx.QueryRow(ctx, `SELECT id::text FROM purchase_orders WHERE number = $1`, poNumber).Scan(&id); err == nil {
			return id
		}
	}

	return ""
}

/* ------------------------------------------------------------------ */
/*  Pembangun klausa SET untuk update parsial                          */
/* ------------------------------------------------------------------ */

type setBuilder struct {
	args []any
	set  []string
}

func newSetBuilder(id string) *setBuilder { return &setBuilder{args: []any{id}} }

func (b *setBuilder) add(expr string, value any) {
	b.args = append(b.args, value)
	b.set = append(b.set, strings.ReplaceAll(expr, "?", "$"+itoa(len(b.args))))
}

// keep: hanya diubah bila nilainya tidak kosong (kolom NOT NULL / enum).
func (b *setBuilder) keep(column string, body map[string]any, keys ...string) {
	if value := pick(body, keys...); strings.TrimSpace(value) != "" {
		b.add(column+" = ?", value)
	}
}

// clear: bila key dikirim, nilai kosong menghapus isi kolom (jadi NULL).
func (b *setBuilder) clear(column string, body map[string]any, keys ...string) {
	if hasAny(body, keys...) {
		b.add(column+" = NULLIF(?,'')", pick(body, keys...))
	}
}

func (b *setBuilder) number(column string, body map[string]any, keys ...string) {
	if hasAny(body, keys...) {
		b.add(column+" = ?::numeric", asFloat(firstAny(body, keys...)))
	}
}

func (b *setBuilder) date(column string, body map[string]any, keys ...string) {
	if value := pick(body, keys...); strings.TrimSpace(value) != "" {
		b.add(column+" = ?::date", value)
	}
}

func (b *setBuilder) boolean(column string, body map[string]any, keys ...string) {
	if hasAny(body, keys...) {
		b.add(column+" = ?::boolean", asBool(firstAny(body, keys...)))
	}
}

func (b *setBuilder) meta(body map[string]any) {
	if hasAny(body, "meta") {
		b.add("meta = ?::jsonb", metaJSON(body))
	}
}

/* ------------------------------------------------------------------ */
/*  Purchase Order: update, hapus, daftar                              */
/* ------------------------------------------------------------------ */

func (h *Handler) handleUpdatePurchaseOrder(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 8<<20)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Purchase order tidak ditemukan.")
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	var sectionID string
	var currentShipping, currentAdditional float64
	if err := tx.QueryRow(r.Context(),
		`SELECT section_id::text, shipping_fee, additional_discount FROM purchase_orders WHERE id = $1::uuid`, id,
	).Scan(&sectionID, &currentShipping, &currentAdditional); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Purchase order tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	sb := newSetBuilder(id)
	sb.keep("number", body, "number", "po_number")
	sb.keep("category", body, "category", "kategori")
	sb.keep("channel", body, "channel")
	sb.keep("status", body, "status")
	sb.clear("deliver_to", body, "deliver_to")
	sb.clear("invoice_number", body, "invoice_number")
	sb.clear("notes", body, "notes")
	sb.clear("bon_number", body, "bon_number")
	sb.clear("payment_tipe", body, "payment_tipe", "payment_type")
	sb.clear("stock_owner", body, "stock_owner")
	sb.clear("bulan", body, "bulan")
	sb.clear("lunas", body, "lunas")
	sb.number("raw_price_after_disc", body, "raw_price_after_disc", "rawPriceAfterDisc")
	sb.number("shipping_fee_percent", body, "shipping_fee_percent", "shippingFeePercent")
	sb.number("additional_discount", body, "additional_discount", "additionalDiscount")
	sb.number("cashback_percent", body, "cashback_percent", "cashbackPercent")
	sb.number("manual_up", body, "manual_up", "manualUp")
	sb.number("shipping_fee", body, "shipping_fee", "shippingFee")
	sb.date("po_date", body, "po_date")
	sb.date("arrival_date", body, "arrival_date")
	sb.date("payment_date", body, "payment_date")
	sb.date("invoice_date", body, "invoice_date")
	sb.boolean("received", body, "received", "diterima")
	if hasAny(body, "received", "diterima") {
		sb.add("receipt_status = CASE WHEN ?::boolean THEN 'Diterima' ELSE 'Menunggu' END", asBool(firstAny(body, "received", "diterima")))
	}
	sb.meta(body)

	items := itemsFrom(body, "items", "barang", "products")
	if len(items) > 0 {
		subtotal := 0.0
		lines := make([]purchaseLine, 0, len(items))
		for index, item := range items {
			line := buildPurchaseLine(item, index)
			productID, err := lookupProduct(r.Context(), tx, item, line.name)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
				return
			}
			line.productID = productID
			subtotal += line.total
			lines = append(lines, line)
		}
		shipping := currentShipping
		if hasAny(body, "shipping_fee", "shippingFee") {
			shipping = asFloat(firstAny(body, "shipping_fee", "shippingFee"))
		}
		additional := currentAdditional
		if hasAny(body, "additional_discount", "additionalDiscount") {
			additional = asFloat(firstAny(body, "additional_discount", "additionalDiscount"))
		}
		grandTotal := subtotal + shipping - additional
		if grandTotal < 0 {
			grandTotal = 0
		}
		sb.add("subtotal = ?::numeric", subtotal)
		sb.add("total_price = ?::numeric", subtotal)
		sb.add("grand_total = ?::numeric", grandTotal)

		if _, err := tx.Exec(r.Context(), `DELETE FROM purchase_order_items WHERE purchase_order_id = $1::uuid`, id); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		for _, line := range lines {
			if err := insertPurchaseItem(r.Context(), tx, id, line); err != nil {
				writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
				return
			}
		}
	}

	if supplier := pick(body, "supplier", "supplier_name", "supplier_id"); strings.TrimSpace(supplier) != "" {
		supplierID, err := ensureSupplier(r.Context(), tx, tenantFor(claim, body), supplier)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if _, err := tx.Exec(r.Context(), `UPDATE purchase_order_sections SET supplier_id = NULLIF($1,'')::uuid WHERE id = $2::uuid`, supplierID, sectionID); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}

	if len(sb.set) == 0 && len(items) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	if len(sb.set) > 0 {
		sb.set = append(sb.set, "updated_at = now()")
		if _, err := tx.Exec(r.Context(), `UPDATE purchase_orders SET `+strings.Join(sb.set, ", ")+` WHERE id = $1::uuid`, sb.args...); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.purchase_order.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

func (h *Handler) handleDeletePurchaseOrder(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Purchase order tidak ditemukan.")
		return
	}
	// Menghapus section ikut menghapus PO dan itemnya (ON DELETE CASCADE).
	// Stok TIDAK dikembalikan di sini: frontend yang menyesuaikan stok produk.
	tag, err := pool.Exec(r.Context(), `DELETE FROM purchase_order_sections WHERE id = (SELECT section_id FROM purchase_orders WHERE id = $1::uuid)`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Purchase order tidak ditemukan.")
		return
	}
	h.broadcast("transactions.purchase_order.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleListPurchaseOrders(w http.ResponseWriter, r *http.Request) {
	h.listWithJoins(w, r, `
		SELECT po.*,
			COALESCE((SELECT json_agg(row_to_json(i)) FROM purchase_order_items i WHERE i.purchase_order_id = po.id), '[]'::json) AS items,
			(SELECT su.name FROM purchase_order_sections sec JOIN suppliers su ON su.id = sec.supplier_id WHERE sec.id = po.section_id) AS supplier_name
		FROM purchase_orders po`, "po")
}

/* ------------------------------------------------------------------ */
/*  Receipt PO: update, hapus, daftar                                  */
/* ------------------------------------------------------------------ */

func (h *Handler) handleUpdateReceipt(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 4<<20)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Receipt tidak ditemukan.")
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	var sectionID string
	if err := tx.QueryRow(r.Context(), `SELECT section_id::text FROM receipts WHERE id = $1::uuid`, id).Scan(&sectionID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Receipt tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	sb := newSetBuilder(id)
	sb.keep("number", body, "number", "receipt_number")
	sb.keep("status", body, "status")
	sb.clear("po_number", body, "po_number")
	sb.clear("notes", body, "notes")
	sb.clear("address", body, "address")
	sb.number("shipping_fee", body, "shipping_fee", "shippingFee")
	sb.number("manual_up", body, "manual_up", "manualUp")
	sb.boolean("sent_to_distribusi", body, "sent_to_distribusi")
	sb.date("receipt_date", body, "receipt_date")
	sb.meta(body)

	if supplier := pick(body, "supplier", "supplier_name", "supplier_id"); strings.TrimSpace(supplier) != "" {
		supplierID, err := ensureSupplier(r.Context(), tx, tenantFor(claim, body), supplier)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if _, err := tx.Exec(r.Context(), `UPDATE receipt_sections SET supplier_id = NULLIF($1,'')::uuid WHERE id = $2::uuid`, supplierID, sectionID); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}
	if poID := resolvePurchaseOrderID(r.Context(), tx, asString(body["purchase_order_id"]), asString(body["po_number"])); poID != "" {
		if _, err := tx.Exec(r.Context(), `UPDATE receipt_sections SET purchase_order_id = $1::uuid WHERE id = $2::uuid`, poID, sectionID); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}

	if len(sb.set) > 0 {
		sb.set = append(sb.set, "updated_at = now()")
		if _, err := tx.Exec(r.Context(), `UPDATE receipts SET `+strings.Join(sb.set, ", ")+` WHERE id = $1::uuid`, sb.args...); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.receipt.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

func (h *Handler) handleDeleteReceipt(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Receipt tidak ditemukan.")
		return
	}
	tag, err := pool.Exec(r.Context(), `DELETE FROM receipt_sections WHERE id = (SELECT section_id FROM receipts WHERE id = $1::uuid)`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Receipt tidak ditemukan.")
		return
	}
	h.broadcast("transactions.receipt.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleListReceipts(w http.ResponseWriter, r *http.Request) {
	h.listWithJoins(w, r, `
		SELECT rc.*,
			(SELECT sec.purchase_order_id FROM receipt_sections sec WHERE sec.id = rc.section_id) AS purchase_order_id,
			(SELECT su.name FROM receipt_sections sec JOIN suppliers su ON su.id = sec.supplier_id WHERE sec.id = rc.section_id) AS supplier_name,
			COALESCE((SELECT json_agg(row_to_json(i)) FROM receipt_items i WHERE i.receipt_id = rc.id), '[]'::json) AS items
		FROM receipts rc`, "rc")
}

// listWithJoins menjalankan daftar dengan filter tenant dan urutan terbaru dulu.
// selectSQL adalah SELECT dasar tanpa WHERE/ORDER; alias adalah alias tabel utama.
func (h *Handler) listWithJoins(w http.ResponseWriter, r *http.Request, selectSQL, alias string) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	args := []any{}
	where := ""
	if claim != nil && claim.TenantID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.TenantID)
		where = " WHERE " + alias + ".tenant_id = $1::uuid"
	}
	limit := queryInt(r, "limit", 100)
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	offset := queryInt(r, "offset", 0)
	if offset < 0 {
		offset = 0
	}
	args = append(args, limit, offset)
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (` + selectSQL + where +
		` ORDER BY ` + alias + `.created_at DESC LIMIT $` + itoa(len(args)-1) + ` OFFSET $` + itoa(len(args)) + `) t`
	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}