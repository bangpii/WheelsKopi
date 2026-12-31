package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/auth"
)

func (h *Handler) mountTransactions(r chi.Router) {
	r.Route("/transactions", func(r chi.Router) {
		r.Get("/", h.handleListTransactions)
		r.Post("/purchase-orders", h.handleCreatePurchaseOrder)
		r.Get("/purchase-orders", h.handleListPurchaseOrders)
		r.Get("/purchase-orders/{id}", h.handleGetPurchaseOrder)
		r.Put("/purchase-orders/{id}", h.handleUpdatePurchaseOrder)
		r.Delete("/purchase-orders/{id}", h.handleDeletePurchaseOrder)
		r.Post("/receipts", h.handleCreateReceipt)
		r.Get("/receipts", h.handleListReceipts)
		r.Get("/receipts/{id}", h.handleGetReceipt)
		r.Put("/receipts/{id}", h.handleUpdateReceipt)
		r.Delete("/receipts/{id}", h.handleDeleteReceipt)
		r.With(h.requireStoreNetwork).Post("/sellouts", h.handleCreateSellout)
		r.Post("/sellouts/price-approval", h.handlePriceApproval)
		r.Get("/sellouts", h.handleListSellouts)
		r.Get("/sellouts/{id}", h.handleGetSellout)
		r.With(h.requireStoreNetwork).Put("/sellouts/{id}", h.handleUpdateSellout)
		r.With(h.requireStoreNetwork).Delete("/sellouts/{id}", h.handleDeleteSellout)
		r.With(h.requireStoreNetwork).Post("/movements", h.handleCreateMovement)
		r.Get("/movements", h.handleListMovements)
		h.mountMovementRequests(r)
		r.Post("/trades", h.handleCreateTrade)
		r.Get("/trades", h.handleListTrades)
		r.Put("/trades/{id}", h.handleUpdateTradeStatus)
		r.With(h.requireStoreNetwork).Post("/trades/exchange", h.handleCreateExchange)
		r.With(h.requireStoreNetwork).Put("/trades/{id}/sell", h.handleSellUsed)
		r.With(h.requireStoreNetwork).Put("/trades/{id}/exchange", h.handleChangeExchange)
		r.With(h.requireStoreNetwork).Put("/trades/{id}/invoice", h.handleInvoiceExchange)
		r.With(h.requireStoreNetwork).Delete("/trades/{id}", h.handleChangeExchange)
	})
}

func (h *Handler) handleListTransactions(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	tenantTID := ""
	if claim != nil {
		tenantTID = claim.TenantID
	}
	args := []any{}
	wherePO, whereSO, whereMV, whereTR := "", "", "", ""
	if tenantTID != "" && !isCentralRole(claim.Role) {
		args = append(args, tenantTID)
		n := "$" + itoa(len(args)) + "::uuid"
		wherePO = " WHERE po.tenant_id = " + n
		whereSO = " WHERE so.tenant_id = " + n
		whereMV = " WHERE mv.tenant_id = " + n
		whereTR = " WHERE tr.tenant_id = " + n
	}
	sql := `
		SELECT COALESCE(json_agg(t ORDER BY date DESC NULLS LAST), '[]'::json) FROM (
			SELECT 'purchase_order' AS type, po.id, po.number, po.po_date AS date, po.grand_total AS amount, po.status, po.created_at
			FROM purchase_orders po` + wherePO + `
			UNION ALL
			SELECT 'sellout', so.id, so.number, so.sellout_date, so.total, so.status, so.created_at
			FROM sellouts so` + whereSO + `
			UNION ALL
			SELECT 'movement', mv.id, mv.number, mv.movement_date, 0, 'Selesai', mv.created_at
			FROM movements mv` + whereMV + `
			UNION ALL
			SELECT 'trade', tr.id, tr.bon_number, tr.trade_date, tr.price, tr.status, tr.created_at
			FROM trades tr` + whereTR + `
		) t`
	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreatePurchaseOrder(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 4<<20)
	if !ok {
		return
	}
	managed := asBool(body["frontend_managed"])
	items := itemsFrom(body, "items", "barang", "products")
	if len(items) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Item purchase order wajib diisi.")
		return
	}
	supplierID, err := ensureSupplier(r.Context(), pool, tenantFor(claim, body), pick(body, "supplier_id", "supplier", "supplier_name"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	storeID := firstNonEmpty(asString(body["store_id"]), claim.StoreID)
	kind := firstNonEmpty(pick(body, "category", "kategori"), "Others")
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	number := firstNonEmpty(asString(body["number"]), asString(body["po_number"]))
	if number == "" {
		number, err = documentNumber(r.Context(), tx, tenantFor(claim, body), "purchase_order", "PO")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
			return
		}
	}
	var sectionID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO purchase_order_sections (store_id, supplier_id, payment_id, created_by)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, NULLIF($4,'')::uuid)
		RETURNING id`, storeID, supplierID, asString(body["payment_id"]), claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	subtotal := 0.0
	lines := make([]purchaseLine, 0, len(items))
	for index, item := range items {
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
		subtotal += total
		name := firstNonEmpty(pick(item, "name", "namaBarang", "product_name"), "Item "+itoa(index+1))
		var productID string
		if managed {
			productID, err = lookupProduct(r.Context(), tx, item, name)
		} else {
			productID, err = ensureProduct(r.Context(), tx, tenantFor(claim, body), kind, item, name)
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		lines = append(lines, purchaseLine{item: item, productID: productID, name: name, qty: qty, price: price, discount: discount, total: total})
	}

	shipping := asFloat(firstAny(body, "shipping_fee", "shippingFee"))
	additionalDiscount := asFloat(firstAny(body, "additional_discount", "additionalDiscount"))
	grandTotal := subtotal + shipping - additionalDiscount
	if grandTotal < 0 {
		grandTotal = 0
	}
	status := firstNonEmpty(asString(body["status"]), "Draft")
	received := asBool(firstAny(body, "received", "diterima")) || status == "Completed"
	var poID string
	err = tx.QueryRow(r.Context(), `
		INSERT INTO purchase_orders (
			tenant_id, section_id, number, category, channel, po_date, deliver_to, invoice_number,
			status, receipt_status, raw_price_after_disc, shipping_fee_percent, additional_discount,
			cashback_percent, subtotal, grand_total, received, notes, bon_number, manual_up, payment_tipe,
			stock_owner, bulan, lunas, shipping_fee, total_price, arrival_date, payment_date, invoice_date, meta
		) VALUES (
			NULLIF($1,'')::uuid, $2::uuid, $3, $4, $5, COALESCE(NULLIF($6,'')::date, CURRENT_DATE), NULLIF($7,''), NULLIF($8,''),
			$9, CASE WHEN $10 THEN 'Diterima' ELSE 'Menunggu' END, $11, $12, $13, $14, $15, $16, $10, NULLIF($17,''),
			NULLIF($18,''), $19, NULLIF($20,''), NULLIF($21,''), NULLIF($22,''), NULLIF($23,''), $24, $15,
			NULLIF($25,'')::date, NULLIF($26,'')::date, NULLIF($27,'')::date, $28::jsonb
		) RETURNING id`,
		tenantFor(claim, body), sectionID, number, kind, firstNonEmpty(asString(body["channel"]), "Distributor"),
		asString(body["po_date"]), asString(body["deliver_to"]), asString(body["invoice_number"]), status, received,
		asFloat(firstAny(body, "raw_price_after_disc", "rawPriceAfterDisc")), asFloat(firstAny(body, "shipping_fee_percent", "shippingFeePercent")),
		additionalDiscount, asFloat(firstAny(body, "cashback_percent", "cashbackPercent")), subtotal, grandTotal,
		asString(body["notes"]), asString(body["bon_number"]), asFloat(firstAny(body, "manual_up", "manualUp")),
		firstNonEmpty(asString(body["payment_tipe"]), asString(body["payment_type"])), asString(body["stock_owner"]), asString(body["bulan"]), asString(body["lunas"]), shipping,
		asString(body["arrival_date"]), asString(body["payment_date"]), asString(body["invoice_date"]), metaJSON(body),
	).Scan(&poID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	for _, line := range lines {
		if err := insertPurchaseItem(r.Context(), tx, poID, line); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if !managed && received && line.productID != "" && storeID != "" && line.qty != 0 {
			if err := adjustStock(r.Context(), tx, tenantFor(claim, body), storeID, line.productID, line.qty, number, claim.UserID, "Penerimaan PO", false); err != nil {
				writeError(w, http.StatusInternalServerError, "stock_failed", err.Error())
				return
			}
		}
	}
	_, _ = tx.Exec(r.Context(), `UPDATE receipt_sections SET purchase_order_id = $1::uuid
		WHERE purchase_order_id IS NULL AND id IN (SELECT section_id FROM receipts WHERE po_number = $2)`, poID, number)
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.purchase_order.created", map[string]string{"id": poID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": poID, "number": number})
}

func (h *Handler) handleGetPurchaseOrder(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT po.*, (SELECT row_to_json(sec) FROM purchase_order_sections sec WHERE sec.id = po.section_id) AS section,
			COALESCE((SELECT json_agg(row_to_json(i)) FROM purchase_order_items i WHERE i.purchase_order_id = po.id), '[]'::json) AS items
		FROM purchase_orders po WHERE po.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Purchase order tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateReceipt(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 4<<20)
	if !ok {
		return
	}
	managed := asBool(body["frontend_managed"])
	items := itemsFrom(body, "items", "barang")
	storeID := firstNonEmpty(asString(body["store_id"]), claim.StoreID)
	poID := asString(body["purchase_order_id"])
	poNumber := asString(body["po_number"])
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	// Id PO sementara dari frontend bukan UUID; cari lewat id valid atau nomor PO.
	poID = resolvePurchaseOrderID(r.Context(), tx, poID, poNumber)
	if !managed && len(items) == 0 && poID != "" {
		rows, err := tx.Query(r.Context(), `SELECT product_id::text, name, qty, price FROM purchase_order_items WHERE purchase_order_id = $1::uuid`, poID)
		if err == nil {
			for rows.Next() {
				var productID, name string
				var qty int
				var price float64
				if rows.Scan(&productID, &name, &qty, &price) == nil {
					items = append(items, map[string]any{"product_id": productID, "name": name, "qty": qty, "price": price})
				}
			}
			rows.Close()
		}
	}
	if !managed && len(items) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Item receipt wajib diisi.")
		return
	}

	number := firstNonEmpty(asString(body["number"]), asString(body["receipt_number"]))
	if number == "" {
		number, err = documentNumber(r.Context(), tx, tenantFor(claim, body), "receipt", "RC")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
			return
		}
	}
	supplierID, _ := ensureSupplier(r.Context(), tx, tenantFor(claim, body), pick(body, "supplier_id", "supplier"))
	var sectionID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO receipt_sections (store_id, supplier_id, purchase_order_id, received_by)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, NULLIF($4,'')::uuid)
		RETURNING id`, storeID, supplierID, poID, claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	var receiptID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO receipts (tenant_id, section_id, number, po_number, receipt_date, status, shipping_fee, notes, sent_to_distribusi, manual_up, address, meta)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3, NULLIF($4,''), COALESCE(NULLIF($5,'')::date, CURRENT_DATE), $6, $7, NULLIF($8,''), $9, $10, NULLIF($11,''), $12::jsonb)
		RETURNING id`,
		tenantFor(claim, body), sectionID, number, poNumber, asString(body["receipt_date"]),
		firstNonEmpty(asString(body["status"]), "Pending"), asFloat(firstAny(body, "shipping_fee", "shippingFee")),
		asString(body["notes"]), asBool(body["sent_to_distribusi"]), asFloat(firstAny(body, "manual_up", "manualUp")),
		asString(body["address"]), metaJSON(body)).Scan(&receiptID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	for _, item := range items {
		name := firstNonEmpty(pick(item, "name", "namaBarang"), "Item")
		productID := asString(item["product_id"])
		if productID == "" && !managed {
			productID, _ = ensureProduct(r.Context(), tx, tenantFor(claim, body), "Others", item, name)
		}
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if _, err := tx.Exec(r.Context(), `INSERT INTO receipt_items (receipt_id, product_id, name, qty, price) VALUES ($1::uuid, NULLIF($2,'')::uuid, $3, $4, $5)`,
			receiptID, productID, name, qty, asFloat(firstAny(item, "price", "harga"))); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if !managed && productID != "" && storeID != "" && qty != 0 {
			if err := adjustStock(r.Context(), tx, tenantFor(claim, body), storeID, productID, qty, number, claim.UserID, "Penerimaan barang", false); err != nil {
				writeError(w, http.StatusInternalServerError, "stock_failed", err.Error())
				return
			}
		}
	}
	if !managed && poID != "" {
		_, _ = tx.Exec(r.Context(), `UPDATE purchase_orders SET receipt_status = 'Diterima', received = true, updated_at = now() WHERE id = $1::uuid`, poID)
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.receipt.created", map[string]string{"id": receiptID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": receiptID, "number": number})
}

func (h *Handler) handleGetReceipt(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT rc.*, (SELECT row_to_json(sec) FROM receipt_sections sec WHERE sec.id = rc.section_id) AS section,
			COALESCE((SELECT json_agg(row_to_json(i)) FROM receipt_items i WHERE i.receipt_id = rc.id), '[]'::json) AS items
		FROM receipts rc WHERE rc.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Receipt tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// selloutStatus: tidak ada lagi tahap approval, sellout langsung siap invoice.
func selloutStatus(requested string) string {
	if requested == "Sudah Invoice" {
		return requested
	}

	return "Siap Invoice"
}

func (h *Handler) handleCreateSellout(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 4<<20)
	if !ok {
		return
	}
	items := itemsFrom(body, "items", "barang", "products")
	services := itemsFrom(body, "services", "jasa")
	// Input manual tanpa item barang hanya untuk Administrator.
	manual := isAdministrator(claim.Role) && asBool(body["manual"]) && len(items) == 0 && len(services) == 0
	if !manual && len(items) == 0 && len(services) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Item atau jasa sellout wajib diisi.")
		return
	}
	storeID := firstNonEmpty(asString(body["store_id"]), claim.StoreID)
	if storeID == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Store wajib dipilih.")
		return
	}
	// Toko Pusat hanya mengelola cabang, tidak berjualan.
	var central bool
	if err := pool.QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM stores s WHERE s.id = $1::uuid AND `+centralStoreCondition+`)`, storeID).Scan(&central); err != nil {
		writeError(w, http.StatusBadRequest, "validation_error", "Store tidak valid.")
		return
	}
	if central {
		writeError(w, http.StatusBadRequest, "validation_error", "Toko Pusat tidak bisa membuat sellout. Pilih cabang.")
		return
	}
	// Sellout manual hanya untuk divisi Penjualan.
	if !isCentralRole(claim.Role) {
		if user, err := h.actorOf(r.Context(), claim.UserID); err != nil || user.Division == divisionBackoffice {
			writeError(w, http.StatusForbidden, "forbidden", "Sellout manual hanya untuk divisi Penjualan.")
			return
		}
	}
	saleDate := firstNonEmpty(asString(body["sellout_date"]), storeToday())
	body["sellout_date"] = saleDate
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	if err := lockDay(r.Context(), tx, storeID, saleDate, false); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	closed, err := h.isClosed(r.Context(), storeID, saleDate)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if closed && !isAdministrator(claim.Role) {
		writeError(w, http.StatusConflict, "book_closed", "Buku tanggal ini sudah ditutup.")
		return
	}

	number := firstNonEmpty(asString(body["number"]), asString(body["sellout_number"]), asString(body["bon_number"]), asString(body["codeBon"]))
	if number == "" {
		prefix := "K"
		if strings.EqualFold(strings.TrimSpace(pick(body, "sellout_kind", "kind", "kategori")), "others-velg") {
			prefix = ""
		}
		// Cari nomor terakhir per jenis bon. Umum = K0001 (diawali K);
		// Others Velg = 00001 (angka murni). Dua urutan ini terpisah.
		var maxNum int
		if prefix == "" {
			_ = tx.QueryRow(r.Context(), `SELECT COALESCE(MAX(number::int),0) FROM sellouts WHERE number ~ '^[0-9]{1,9}$'`).Scan(&maxNum)
		} else {
			_ = tx.QueryRow(r.Context(), `SELECT COALESCE(MAX((regexp_replace(number,'[^0-9]','','g'))::int),0) FROM sellouts WHERE number ~ ('^' || $1 || '[0-9]{1,9}$')`, prefix).Scan(&maxNum)
		}
		next := maxNum + 1
		if prefix == "" {
			number = fmt.Sprintf("%05d", next)
		} else {
			number = fmt.Sprintf("%s%04d", prefix, next)
		}
	}
	customerID, err := ensureCustomer(r.Context(), tx, tenantFor(claim, body), body)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	vehicleID, _ := resolveVehicle(r.Context(), tx, tenantFor(claim, body), body)
	// Frontend mengirim nama metode bayar, bukan id.
	paymentID := asString(body["payment_id"])
	if paymentID == "" {
		paymentID, err = paymentIDByName(r.Context(), tx, asString(body["payment_method"]))
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}
	var sectionID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO sellout_sections (store_id, customer_id, payment_id, discount_id, mechanic_id, vehicle_id, community_id, created_by)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, NULLIF($4,'')::uuid, NULLIF($5,'')::uuid, NULLIF($6,'')::uuid, NULLIF($7,'')::uuid, NULLIF($8,'')::uuid)
		RETURNING id`,
		storeID, customerID, paymentID, asString(body["discount_id"]), asString(body["mechanic_id"]),
		vehicleID, asString(body["community_id"]), claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	subtotal := 0.0
	type line struct {
		productID string
		name      string
		qty       int
		price     float64
		discount  float64
		subtotal  float64
		kind      string
		note      string
		payKind   string
		payMethod string
	}
	lines := make([]line, 0, len(items))
	mechanics := []mechanicLine{}
	for index, item := range items {
		name := firstNonEmpty(pick(item, "name", "namaBarang"), "Item "+itoa(index+1))
		productID := asString(item["product_id"])
		if productID == "" {
			productID, _ = findProduct(r.Context(), tx, pick(item, "sku", "kodeBarang"), name)
		}
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if qty == 0 {
			qty = 1
		}
		price := asFloat(firstAny(item, "price", "harga", "hargaJual"))
		discount := asFloat(firstAny(item, "discount", "disc"))
		total := asFloat(firstAny(item, "subtotal", "total"))
		if total == 0 {
			total = price*float64(qty) - discount
		}
		subtotal += total
		kind := firstNonEmpty(asString(item["item_kind"]), "barang")
		if kind != "jasa" {
			// Harga bersih per unit (setelah diskon item).
			net := total / float64(qty)
			id, err := belowCost(r.Context(), tx, "", productID, name, net)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
				return
			}
			if id != "" && !priceGranted(claim.UserID, id, net) {
				writeError(w, http.StatusForbidden, "below_cost", name+": di bawah modal toko, perlu persetujuan Supervisor.")
				return
			}
		}
		lines = append(lines, line{productID, name, qty, price, discount, total, kind, asString(item["note"]), asString(item["payment_kind"]), asString(item["payment_method"])})
		if kind == "jasa" {
			mechanics = append(mechanics, mechanicLine{name: name, qty: qty, price: price, id: asString(item["mechanic_id"]), mechanic: asString(item["mechanic_name"])})
		}
	}
	serviceSubtotal := 0.0
	for _, item := range services {
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if qty == 0 {
			qty = 1
		}
		price := asFloat(firstAny(item, "price", "harga"))
		serviceSubtotal += price * float64(qty)
	}
	discountAmount := asFloat(firstAny(body, "discount_amount", "discountAmount", "disc"))
	if manual {
		subtotal = asFloat(body["total"]) + discountAmount
	}
	total := subtotal + serviceSubtotal - discountAmount
	if total < 0 {
		total = 0
	}
	paymentKind := strings.ToLower(firstNonEmpty(asString(body["payment_kind"]), asString(body["paymentKind"])))
	debitAmount := asFloat(firstAny(body, "debit_amount", "debitAmount"))
	kreditAmount := asFloat(firstAny(body, "kredit_amount", "kreditAmount"))
	if paymentKind == "debit" || paymentKind == "tf" {
		if debitAmount == 0 { debitAmount = total }
		kreditAmount = 0
	} else if paymentKind == "kredit" || paymentKind == "cash" {
		if kreditAmount == 0 { kreditAmount = total }
		debitAmount = 0
	}
	var selloutID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO sellouts (tenant_id, section_id, number, bon_number, sellout_date, sellout_time, description, work_description, car_text, license_plate, unit_text,
			subtotal, discount_amount, total, debit_amount, kredit_amount, payment_kind, status, mechanic_status, notes, is_validated, validated_at)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3, $3, COALESCE(NULLIF($4,'')::date, CURRENT_DATE), NULLIF($5,'')::time,
			NULLIF($6,''), NULLIF($7,''), NULLIF($8,''), NULLIF($9,''), NULLIF($10,''), $11, $12, $13, $14, $15, NULLIF($16,''), $17, $18, NULLIF($19,''), $20, CASE WHEN $20 THEN now() ELSE NULL END)
		RETURNING id`,
		tenantFor(claim, body), sectionID, number, asString(body["sellout_date"]), asString(body["sellout_time"]),
		asString(body["description"]), pick(body, "work_description", "workDescription", "keterangan"), pick(body, "car_text", "mobil", "merek"), pick(body, "license_plate", "platNomor", "noPolisi"), pick(body, "unit_text", "unit"),
		subtotal, discountAmount, total, debitAmount, kreditAmount, paymentKind,
		selloutStatus(asString(body["status"])),
		firstNonEmpty(asString(body["mechanic_status"]), "Menunggu"), asString(body["notes"]), asBool(body["is_validated"])).Scan(&selloutID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	for _, item := range lines {
		if _, err := tx.Exec(r.Context(), `INSERT INTO sellout_items (sellout_id, product_id, name, qty, price, discount, subtotal, item_kind, note, payment_kind, payment_method) VALUES ($1::uuid, NULLIF($2,'')::uuid, $3, $4, $5, $6, $7, $8, NULLIF($9,''), NULLIF($10,''), NULLIF($11,''))`,
			selloutID, item.productID, item.name, item.qty, item.price, item.discount, item.subtotal, item.kind, item.note, item.payKind, item.payMethod); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if item.productID != "" && item.kind != "jasa" {
			if err := sellStock(r.Context(), tx, tenantFor(claim, body), storeID, item.productID, item.qty, number, claim.UserID, "Penjualan sellout"); err != nil {
				writeStockError(w, err)
				return
			}
		}
	}
	for _, item := range services {
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if qty == 0 {
			qty = 1
		}
		price := asFloat(firstAny(item, "price", "harga"))
		name := firstNonEmpty(pick(item, "name", "namaJasa"), "Jasa")
		_, err := tx.Exec(r.Context(), `INSERT INTO sellout_items (sellout_id, product_id, name, qty, price, discount, subtotal, item_kind, note, payment_kind, payment_method) VALUES ($1::uuid, NULLIF($2,'')::uuid, $3, $4, $5, 0, $6, 'jasa', NULLIF($7,''), NULLIF($8,''), NULLIF($9,''))`,
			selloutID, asString(item["product_id"]), name, qty, price, price*float64(qty), asString(item["note"]), asString(item["payment_kind"]), asString(item["payment_method"]))
		mechanics = append(mechanics, mechanicLine{name: name, qty: qty, price: price, id: asString(item["mechanic_id"]), mechanic: asString(item["mechanic_name"])})
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}
	if err := assignMechanics(r.Context(), tx, selloutID, mechanics); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	if closed {
		h.refreshClosedDay(r.Context(), storeID, saleDate)
	}
	h.broadcast("transactions.sellout.created", map[string]string{"id": selloutID})
	// Customer dan mobil dibuat otomatis dari sellout: minta layar Customers / Library Cars memuat ulang.
	h.broadcast("customers.created", map[string]string{"id": customerID})
	if vehicleID != "" {
		h.broadcast("library-cars.created", map[string]string{"id": vehicleID})
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": selloutID, "number": number})
}

func (h *Handler) handleGetSellout(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT so.*, (SELECT row_to_json(sec) FROM sellout_sections sec WHERE sec.id = so.section_id) AS section,
			COALESCE((SELECT json_agg(row_to_json(i)) FROM sellout_items i WHERE i.sellout_id = so.id), '[]'::json) AS items,
			COALESCE((SELECT json_agg(row_to_json(s)) FROM sellout_services s WHERE s.sellout_id = so.id), '[]'::json) AS services
		FROM sellouts so WHERE so.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Sellout tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateMovement(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 2<<20)
	if !ok {
		return
	}
	items := itemsFrom(body, "items", "barang")
	if len(items) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Item movement wajib diisi.")
		return
	}
	sourceStoreID := firstNonEmpty(asString(body["source_store_id"]), asString(body["from_store_id"]))
	destinationStoreID := firstNonEmpty(asString(body["destination_store_id"]), asString(body["to_store_id"]), asString(body["store_id"]))
	if sourceStoreID == "" || destinationStoreID == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Store asal dan tujuan wajib diisi.")
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	number := firstNonEmpty(asString(body["number"]), asString(body["movement_number"]))
	if number == "" {
		number, err = documentNumber(r.Context(), tx, tenantFor(claim, body), "movement", "MV")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
			return
		}
	}
	var sectionID string
	if err := tx.QueryRow(r.Context(), `INSERT INTO movement_sections (source_store_id, destination_store_id, created_by) VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid) RETURNING id`,
		sourceStoreID, destinationStoreID, claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	var movementID string
	if err := tx.QueryRow(r.Context(), `INSERT INTO movements (tenant_id, section_id, number, movement_date, notes) VALUES (NULLIF($1,'')::uuid, $2::uuid, $3, COALESCE(NULLIF($4,'')::date, CURRENT_DATE), NULLIF($5,'')) RETURNING id`,
		tenantFor(claim, body), sectionID, number, asString(body["movement_date"]), asString(body["notes"])).Scan(&movementID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	for _, item := range items {
		name := firstNonEmpty(pick(item, "name", "namaBarang"), "Item")
		productID := asString(item["product_id"])
		if productID == "" {
			productID, _ = findProduct(r.Context(), tx, pick(item, "sku", "kodeBarang"), name)
		}
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if productID == "" || qty == 0 {
			writeError(w, http.StatusBadRequest, "validation_error", "Produk movement tidak valid.")
			return
		}
		if _, err := tx.Exec(r.Context(), `INSERT INTO movement_items (movement_id, product_id, name, qty) VALUES ($1::uuid, $2::uuid, $3, $4)`, movementID, productID, name, qty); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if err := adjustStock(r.Context(), tx, tenantFor(claim, body), sourceStoreID, productID, -qty, number, claim.UserID, "Mutasi keluar", false); err != nil {
			writeError(w, http.StatusInternalServerError, "stock_failed", err.Error())
			return
		}
		if err := adjustStock(r.Context(), tx, tenantFor(claim, body), destinationStoreID, productID, qty, number, claim.UserID, "Mutasi masuk", false); err != nil {
			writeError(w, http.StatusInternalServerError, "stock_failed", err.Error())
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.movement.created", map[string]string{"id": movementID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": movementID, "number": number})
}

func (h *Handler) handleListMovements(w http.ResponseWriter, r *http.Request) {
	h.listTransactionTable(w, r, "movements", "movement_date")
}

func (h *Handler) handleCreateTrade(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 1<<20)
	if !ok {
		return
	}
	product := firstNonEmpty(pick(body, "product", "product_name", "namaBarang"), "Trade In")
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	number := firstNonEmpty(asString(body["bon_number"]), asString(body["number"]))
	if number == "" {
		number, err = documentNumber(r.Context(), tx, tenantFor(claim, body), "trade", "TR")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
			return
		}
	}
	customerID, _ := ensureCustomer(r.Context(), tx, tenantFor(claim, body), body)
	var sectionID string
	if err := tx.QueryRow(r.Context(), `INSERT INTO trade_in_sections (store_id, customer_id, created_by) VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid) RETURNING id`,
		firstNonEmpty(asString(body["store_id"]), claim.StoreID), customerID, claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	var tradeID string
	if err := tx.QueryRow(r.Context(), `INSERT INTO trades (tenant_id, section_id, bon_number, trade_date, product, price, notes, status) VALUES (NULLIF($1,'')::uuid, $2::uuid, $3, COALESCE(NULLIF($4,'')::date, CURRENT_DATE), $5, $6, NULLIF($7,''), $8) RETURNING id`,
		tenantFor(claim, body), sectionID, number, asString(body["trade_date"]), product, asFloat(firstAny(body, "price", "harga")), asString(body["notes"]), firstNonEmpty(asString(body["status"]), "Available")).Scan(&tradeID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.trade.created", map[string]string{"id": tradeID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": tradeID, "number": number})
}

// handleListTrades menyertakan nama toko (disimpan di trade_in_sections).
func (h *Handler) handleListTrades(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	tenantID := ""
	if claim != nil && !isCentralRole(claim.Role) {
		tenantID = claim.TenantID
	}
	limit := queryInt(r, "limit", 100)
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	if err := h.ensureTradeColumns(r.Context(), pool); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	var raw []byte
	if err := pool.QueryRow(r.Context(), `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
		SELECT tr.*, sec.store_id, st.store_name
		FROM trades tr
		LEFT JOIN trade_in_sections sec ON sec.id = tr.section_id
		LEFT JOIN stores st ON st.id = sec.store_id
		WHERE ($1 = '' OR tr.tenant_id = NULLIF($1, '')::uuid)
		ORDER BY tr.trade_date DESC, tr.created_at DESC
		LIMIT $2 OFFSET $3
	) t`, tenantID, limit, max(queryInt(r, "offset", 0), 0)).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// handleUpdateTradeStatus menyimpan tombol Set Sold / Set Available.
func (h *Handler) handleUpdateTradeStatus(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 1<<20)
	if !ok {
		return
	}
	status := asString(body["status"])
	if status != "Available" && status != "Sold" {
		writeError(w, http.StatusBadRequest, "validation_error", "Status tidak valid.")
		return
	}
	tenantID := ""
	if claim != nil && !isCentralRole(claim.Role) {
		tenantID = claim.TenantID
	}
	id := chi.URLParam(r, "id")
	tag, err := pool.Exec(r.Context(), `UPDATE trades SET status = $2
		WHERE id = $1::uuid AND full_price = 0 AND ($3 = '' OR tenant_id = NULLIF($3, '')::uuid)`, id, status, tenantID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Data tidak ditemukan.")
		return
	}
	h.broadcast("transactions.trade.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"id": id})
}

func (h *Handler) listTransactionTable(w http.ResponseWriter, r *http.Request, table, dateColumn string) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	args := []any{}
	where := []string{}
	if claim != nil && claim.TenantID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.TenantID)
		where = append(where, "tenant_id = $"+itoa(len(args))+"::uuid")
	}
	limit := queryInt(r, "limit", 100)
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	offset := queryInt(r, "offset", 0)
	if offset < 0 {
		offset = 0
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	dataArgs := append(append([]any{}, args...), limit, offset)
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
		SELECT * FROM ` + table + whereSQL + ` ORDER BY ` + dateColumn + ` DESC, created_at DESC
		LIMIT $` + itoa(len(args)+1) + ` OFFSET $` + itoa(len(args)+2) + `
	) t`
	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, dataArgs...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) transactionInput(w http.ResponseWriter, r *http.Request, limit int64) (*pgxpool.Pool, *auth.Claims, map[string]any, bool) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return nil, nil, nil, false
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return nil, nil, nil, false
	}
	var body map[string]any
	if err := decodeBody(w, r, &body, limit); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return nil, nil, nil, false
	}
	return pool, claim, body, true
}

func documentNumber(ctx context.Context, tx pgx.Tx, tenantID, docType, prefix string) (string, error) {
	date := time.Now().Format("20060102")
	if tenantID == "" {
		return fmt.Sprintf("%s-%s-%06d", prefix, date, time.Now().UnixNano()%1000000), nil
	}
	period := time.Now().Format("200601")
	var number int
	err := tx.QueryRow(ctx, `
		INSERT INTO document_sequences (tenant_id, doc_type, period, last_number)
		VALUES ($1::uuid, $2, $3, 1)
		ON CONFLICT (tenant_id, doc_type, period)
		DO UPDATE SET last_number = document_sequences.last_number + 1, updated_at = now()
		RETURNING last_number`, tenantID, docType, period).Scan(&number)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s-%s-%04d", prefix, date, number), nil
}

func ensureSupplier(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, tenantID, value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	var id string
	_, uuidErr := uuid.Parse(value)
	uuidLike := uuidErr == nil
	err := db.QueryRow(ctx, `SELECT id::text FROM suppliers WHERE id::text = $1 OR lower(name) = lower($1) LIMIT 1`, value).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	if uuidLike {
		return "", nil
	}
	err = db.QueryRow(ctx, `INSERT INTO suppliers (tenant_id, name, status) VALUES (NULLIF($1,'')::uuid, $2, 'Aktif') RETURNING id::text`, tenantID, value).Scan(&id)
	return id, err
}

func ensureCustomer(ctx context.Context, tx pgx.Tx, tenantID string, body map[string]any) (string, error) {
	id := asString(body["customer_id"])
	name := pick(body, "customer", "customer_name", "namaPelanggan", "name")
	phone := pick(body, "phone", "customer_phone", "telepon")
	if id != "" {
		var existing string
		if err := tx.QueryRow(ctx, `SELECT id::text FROM customers WHERE id = $1::uuid`, id).Scan(&existing); err == nil {
			return existing, nil
		}
	}
	if name == "" {
		return "", nil
	}
	var existing string
	err := tx.QueryRow(ctx, `SELECT id::text FROM customers WHERE lower(name) = lower($1) OR ($2 <> '' AND phone = $2) LIMIT 1`, name, phone).Scan(&existing)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	err = tx.QueryRow(ctx, `INSERT INTO customers (tenant_id, name, phone, status) VALUES (NULLIF($1,'')::uuid, $2, NULLIF($3,''), 'Aktif') RETURNING id::text`, tenantID, name, phone).Scan(&existing)
	return existing, err
}

func resolveVehicle(ctx context.Context, tx pgx.Tx, tenantID string, body map[string]any) (string, error) {
	id := asString(body["vehicle_id"])
	if id != "" {
		var existing string
		if err := tx.QueryRow(ctx, `SELECT id::text FROM library_cars WHERE id = $1::uuid`, id).Scan(&existing); err == nil {
			return existing, nil
		}
	}
	brand := pick(body, "car_brand", "merkMobil", "merk")
	model := pick(body, "car_model", "typeMobil", "type")
	// Form Sellout mengirim satu teks "Merek Model" (car_text); pecah bila merek/model belum ada.
	if brand == "" {
		text := strings.Join(strings.Fields(pick(body, "car_text", "mobil", "merek")), " ")
		if text != "" {
			if space := strings.Index(text, " "); space > 0 {
				brand, model = text[:space], strings.TrimSpace(text[space+1:])
			} else {
				brand = text
			}
		}
	}
	plate := strings.ToUpper(strings.Join(strings.Fields(pick(body, "license_plate", "plate_number", "platNomor", "noPolisi")), " "))
	if brand == "" && plate == "" {
		return "", nil
	}
	if brand == "" {
		brand = "-"
	}
	var existing string
	var err error
	if plate != "" {
		// Satu No Polisi = satu mobil di Library Cars.
		err = tx.QueryRow(ctx, `SELECT id::text FROM library_cars WHERE upper(replace(COALESCE(plate_number,''),' ','')) = upper(replace($1,' ','')) LIMIT 1`, plate).Scan(&existing)
	} else {
		err = tx.QueryRow(ctx, `SELECT id::text FROM library_cars WHERE lower(brand) = lower($1) AND lower(model) = lower($2) AND COALESCE(plate_number,'') = '' LIMIT 1`, brand, model).Scan(&existing)
	}
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	err = tx.QueryRow(ctx, `INSERT INTO library_cars (tenant_id, brand, model, plate_number) VALUES (NULLIF($1,'')::uuid, $2, $3, NULLIF($4,'')) RETURNING id::text`, tenantID, brand, model, plate).Scan(&existing)
	return existing, err
}

func ensureProduct(ctx context.Context, tx pgx.Tx, tenantID, kind string, item map[string]any, fallbackName string) (string, error) {
	productID := asString(item["product_id"])
	if productID != "" {
		var existing string
		if err := tx.QueryRow(ctx, `SELECT id::text FROM products WHERE id = $1::uuid`, productID).Scan(&existing); err == nil {
			return existing, nil
		}
	}
	sku := pick(item, "sku", "kodeBarang", "item_code")
	name := firstNonEmpty(pick(item, "name", "namaBarang", "product_name"), fallbackName)
	if name == "" {
		return "", nil
	}
	if found, err := findProduct(ctx, tx, sku, name); err == nil && found != "" {
		return found, nil
	}
	var id string
	err := tx.QueryRow(ctx, `
		INSERT INTO products (tenant_id, sku, kind, name, item_code, brand, capital_price, standard_price, status)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,''), $3, $4, NULLIF($2,''), NULLIF($5,''), $6, $7, 'Aktif')
		RETURNING id::text`,
		tenantID, sku, firstNonEmpty(kind, "Others"), name, pick(item, "brand", "merek"),
		asFloat(firstAny(item, "price", "harga", "raw_price")), asFloat(firstAny(item, "standard_price", "standarPrice"))).Scan(&id)
	return id, err
}

func findProduct(ctx context.Context, tx pgx.Tx, sku, name string) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `SELECT id::text FROM products WHERE ($1 <> '' AND (sku = $1 OR item_code = $1)) OR lower(name) = lower($2) LIMIT 1`, sku, name).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}

func adjustStock(ctx context.Context, tx pgx.Tx, tenantID, storeID, productID string, delta int, reference, userID, notes string, markSold bool) error {
	if storeID == "" || productID == "" || delta == 0 {
		return nil
	}
	var before int
	_ = tx.QueryRow(ctx, `SELECT qty FROM inventory_stocks WHERE store_id = $1::uuid AND product_id = $2::uuid`, storeID, productID).Scan(&before)
	soldDelta := 0
	if markSold && delta < 0 {
		soldDelta = -delta
	}
	after, err := applyStockDelta(ctx, tx, tenantID, storeID, productID, delta, soldDelta)
	if err != nil {
		return err
	}
	if before == 0 && delta > 0 {
		before = 0
	}
	movementType := "Penyesuaian"
	qty := delta
	if delta > 0 {
		movementType = "Masuk"
	} else {
		movementType = "Keluar"
		qty = -delta
	}
	_, err = tx.Exec(ctx, `
		UPDATE products
		SET meta = jsonb_set(meta, '{stok}', to_jsonb($2::int), true), updated_at = now()
		WHERE id = $1::uuid AND meta IS NOT NULL`, productID, after)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO stock_movements (tenant_id, store_id, product_id, type, qty, qty_before, qty_after, reference, user_id, notes)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, NULLIF($8,''), NULLIF($9,'')::uuid, NULLIF($10,''))`,
		tenantID, storeID, productID, movementType, qty, before, after, reference, userID, notes)
	return err
}

func itemsFrom(body map[string]any, keys ...string) []map[string]any {
	for _, key := range keys {
		raw, ok := body[key]
		if !ok || raw == nil {
			continue
		}
		switch value := raw.(type) {
		case []any:
			out := make([]map[string]any, 0, len(value))
			for _, item := range value {
				if mapped, ok := item.(map[string]any); ok {
					out = append(out, mapped)
				}
			}
			return out
		case []map[string]any:
			return value
		}
	}
	return nil
}

func tenantFor(claim *auth.Claims, body map[string]any) string {
	if claim != nil && claim.TenantID != "" {
		return claim.TenantID
	}
	return asString(body["tenant_id"])
}