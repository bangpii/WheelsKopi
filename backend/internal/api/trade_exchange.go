package api

// Tukar Tambah: barang baru keluar stok, barang bekas pelanggan menunggu pembeli.
// price = harga bekas dari pelanggan, full_price = harga barang baru.

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// addTradeSales menambah Sales, Payment, dan Sisa di Finance Store: uang TT diterima toko.
func addTradeSales(ctx context.Context, tx pgx.Tx, tenantID, storeID, date, userID string, amount float64) error {
	tag, err := tx.Exec(ctx, `UPDATE finance_store_days SET sales = sales + $3, payments = payments + $3, remainder = remainder + $3, updated_at = now()
		WHERE id = (SELECT fd.id FROM finance_store_days fd
			JOIN finance_store_sections s ON s.id = fd.section_id
			WHERE s.store_id = $1::uuid AND fd.day_date = $2::date AND fd.status <> 'Closed'
			LIMIT 1)`, storeID, date, amount)
	if err != nil || tag.RowsAffected() > 0 {
		return err
	}
	number, err := documentNumber(ctx, tx, tenantID, "finance_day", "FD")
	if err != nil {
		return err
	}
	var sectionID string
	if err := tx.QueryRow(ctx, `INSERT INTO finance_store_sections (store_id, created_by) VALUES ($1::uuid, NULLIF($2,'')::uuid) RETURNING id`,
		storeID, userID).Scan(&sectionID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO finance_store_days (tenant_id, section_id, number, day_date, payments, purchases, sales, spends, adjustments, remainder, details, status)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3, $4::date, $5, 0, $5, 0, 0, $5, 'Tukar Tambah', 'Open')`,
		tenantID, sectionID, number, date, amount)
	return err
}

// openDay mengunci tanggal dan menolak bila buku sudah ditutup.
func (h *Handler) openDay(w http.ResponseWriter, r *http.Request, tx pgx.Tx, storeID, date string) bool {
	if err := lockDay(r.Context(), tx, storeID, date, false); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return false
	}
	closed, err := h.isClosed(r.Context(), storeID, date)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return false
	}
	if claim, ok := claims(r); closed && !(ok && isAdministrator(claim.Role)) {
		writeError(w, http.StatusConflict, "book_closed", "Buku tanggal ini sudah ditutup.")
		return false
	}
	return true
}

func (h *Handler) handleCreateExchange(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, maxTradeBodyBytes)
	if !ok {
		return
	}
	storeID := firstNonEmpty(asString(body["store_id"]), claim.StoreID)
	if !isCentralRole(claim.Role) && claim.StoreID != "" {
		storeID = claim.StoreID
	}
	productID := asString(body["product_id"])
	full, old := asFloat(body["full_price"]), asFloat(body["price"])
	qty := max(int(asInt(body["qty"])), 1)
	if storeID == "" || productID == "" || old <= 0 || full <= old {
		writeError(w, http.StatusBadRequest, "validation_error", "Toko, barang, dan harga bekas (di bawah harga barang) wajib diisi.")
		return
	}
	ctx, date, tenantID := r.Context(), storeToday(), tenantFor(claim, body)
	bon, photos, err := tradeAttachments(body)
	if err == nil && bon == "" {
		err = errTradeBon
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}
	if err := h.ensureTradeColumns(ctx, pool); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(ctx)
	if !h.openDay(w, r, tx, storeID, date) {
		return
	}
	number, err := documentNumber(ctx, tx, tenantID, "trade", "TT")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
		return
	}
	if err := sellStock(ctx, tx, tenantID, storeID, productID, qty, number, claim.UserID, "Tukar Tambah"); err != nil {
		writeStockError(w, err)
		return
	}
	extras, err := parseExtras(ctx, tx, body["extras"], nil)
	if err != nil {
		writeError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}
	if err := sellExtras(ctx, tx, tenantID, storeID, number, claim.UserID, extras); err != nil {
		writeStockError(w, err)
		return
	}
	var id string
	err = tx.QueryRow(ctx, `WITH sec AS (
			INSERT INTO trade_in_sections (store_id, created_by) VALUES ($1::uuid, NULLIF($2,'')::uuid) RETURNING id)
		INSERT INTO trades (tenant_id, section_id, bon_number, trade_date, product, product_id, price, full_price, customer_name, notes, qty, extras)
		SELECT NULLIF($3,'')::uuid, sec.id, $4, $5::date, p.name, p.id, $7, $8, NULLIF($9,''), NULLIF($10,''), $11::int, $12::jsonb
		FROM sec, (SELECT id, name FROM products WHERE id = $6::uuid) p
		RETURNING id`,
		storeID, claim.UserID, tenantID, number, date, productID, old, full,
		asString(body["customer_name"]), asString(body["notes"]), qty, jsonValue(extras)).Scan(&id)
	if err == nil {
		// No. bon manual disimpan terpisah; bon_number tetap nomor sistem untuk stok.
		_, err = tx.Exec(ctx, `UPDATE trades SET manual_bon = $2, photos = $3::jsonb WHERE id = $1::uuid`, id, bon, jsonValue(photos))
	}
	if err == nil {
		err = addTradeSales(ctx, tx, tenantID, storeID, date, claim.UserID, full-old+extrasTotal(extras))
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("transactions.trade.created", map[string]string{"id": id})
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "number": number})
}

// handleSellUsed mencatat pembeli barang bekas.
func (h *Handler) handleSellUsed(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 1<<20)
	if !ok {
		return
	}
	ctx, id, date := r.Context(), chi.URLParam(r, "id"), storeToday()
	sale := asFloat(body["sale_price"])
	tenantID := ""
	if !isCentralRole(claim.Role) {
		tenantID = claim.TenantID
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(ctx)
	var storeID, rowTenant, status string
	var old, full float64
	if err := tx.QueryRow(ctx, `SELECT COALESCE(s.store_id::text,''), COALESCE(t.tenant_id::text,''), t.status, t.price::float8, t.full_price::float8
		FROM trades t JOIN trade_in_sections s ON s.id = t.section_id
		WHERE t.id = $1::uuid AND ($2 = '' OR t.tenant_id = NULLIF($2,'')::uuid) FOR UPDATE OF t`,
		id, tenantID).Scan(&storeID, &rowTenant, &status, &old, &full); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Data tidak ditemukan.")
		return
	}
	if status != "Available" || full <= 0 || sale <= 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Harga jual wajib diisi, dan barang belum terjual.")
		return
	}
	if !h.openDay(w, r, tx, storeID, date) {
		return
	}
	_, err = tx.Exec(ctx, `UPDATE trades SET status = 'Sold', sale_price = $2, sold_date = $3::date, buyer_name = NULLIF($4,''), updated_at = now()
		WHERE id = $1::uuid`, id, sale, date, asString(body["buyer_name"]))
	if err == nil {
		err = addTradeSales(ctx, tx, rowTenant, storeID, date, claim.UserID, sale)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("transactions.trade.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"id": id})
}

// handleChangeExchange mengedit (PUT) atau membatalkan (DELETE) Tukar Tambah.
// Batal: stok barang baru kembali dan Sales di Finance Store dikurangi.
func (h *Handler) handleChangeExchange(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	claim, ok := claims(r)
	if pool == nil || !ok {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var body map[string]any
	remove := r.Method == http.MethodDelete
	if !remove {
		if err := decodeBody(w, r, &body, maxTradeBodyBytes); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
			return
		}
	}
	ctx, id, tenantID := r.Context(), chi.URLParam(r, "id"), ""
	if !isCentralRole(claim.Role) {
		tenantID = claim.TenantID
	}
	var bon string
	var photos []string
	if !remove {
		var err error
		if bon, photos, err = tradeAttachments(body); err != nil {
			writeError(w, http.StatusBadRequest, "validation_error", err.Error())
			return
		}
		if err := h.ensureTradeColumns(ctx, pool); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(ctx)
	var storeID, rowTenant, productID, number, date, soldDate string
	var old, full, sale float64
	var qty int
	var rawExtras []byte
	if err := tx.QueryRow(ctx, `SELECT COALESCE(s.store_id::text,''), COALESCE(t.tenant_id::text,''), COALESCE(t.product_id::text,''),
			t.bon_number, t.trade_date::text, COALESCE(t.sold_date::text,''), t.price::float8, t.full_price::float8, t.sale_price::float8, t.qty, t.extras
		FROM trades t JOIN trade_in_sections s ON s.id = t.section_id
		WHERE t.id = $1::uuid AND t.full_price > 0 AND ($2 = '' OR t.tenant_id = NULLIF($2,'')::uuid) FOR UPDATE OF t`,
		id, tenantID).Scan(&storeID, &rowTenant, &productID, &number, &date, &soldDate, &old, &full, &sale, &qty, &rawExtras); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Data tidak ditemukan.")
		return
	}
	if !h.openDay(w, r, tx, storeID, date) {
		return
	}
	extras := []tradeExtra{}
	if err := json.Unmarshal(rawExtras, &extras); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if remove {
		if soldDate != "" && soldDate != date && !h.openDay(w, r, tx, storeID, soldDate) {
			return
		}
		source := stockSourceStore(ctx, tx, number, productID, storeID)
		err = adjustStock(ctx, tx, rowTenant, source, productID, qty, number, claim.UserID, "Batal Tukar Tambah", false)
		if err == nil {
			err = returnExtras(ctx, tx, rowTenant, storeID, number, claim.UserID, extras)
		}
		if err == nil {
			err = addTradeSales(ctx, tx, rowTenant, storeID, date, claim.UserID, old-full-extrasTotal(extras))
		}
		if err == nil && soldDate != "" {
			err = addTradeSales(ctx, tx, rowTenant, storeID, soldDate, claim.UserID, -sale)
		}
		if err == nil {
			// Menghapus section ikut menghapus baris trades (cascade).
			_, err = tx.Exec(ctx, `DELETE FROM trade_in_sections WHERE id = (SELECT section_id FROM trades WHERE id = $1::uuid)`, id)
		}
	} else {
		next := asFloat(body["price"])
		nextFull := full
		if hasAny(body, "full_price") {
			nextFull = asFloat(body["full_price"])
		}
		if next <= 0 || next >= nextFull {
			writeError(w, http.StatusBadRequest, "validation_error", "Harga bekas harus di bawah harga barang.")
			return
		}
		nextExtras := extras
		if hasAny(body, "extras") {
			if nextExtras, err = parseExtras(ctx, tx, body["extras"], extras); err != nil {
				writeError(w, http.StatusBadRequest, "validation_error", err.Error())
				return
			}
			if err = returnExtras(ctx, tx, rowTenant, storeID, number, claim.UserID, extras); err == nil {
				err = sellExtras(ctx, tx, rowTenant, storeID, number, claim.UserID, nextExtras)
			}
			if err != nil {
				writeStockError(w, err)
				return
			}
		}
		_, err = tx.Exec(ctx, `UPDATE trades SET extras = $6::jsonb, price = $2, customer_name = NULLIF($3,''), notes = NULLIF($4,''), full_price = $5, updated_at = now()
			WHERE id = $1::uuid`, id, next, asString(body["customer_name"]), asString(body["notes"]), nextFull, jsonValue(nextExtras))
		if err == nil && bon != "" {
			_, err = tx.Exec(ctx, `UPDATE trades SET manual_bon = $2 WHERE id = $1::uuid`, id, bon)
		}
		if err == nil && hasAny(body, "photos") {
			_, err = tx.Exec(ctx, `UPDATE trades SET photos = $2::jsonb WHERE id = $1::uuid`, id, jsonValue(photos))
		}
		if delta := (nextFull - next) - (full - old) + extrasTotal(nextExtras) - extrasTotal(extras); err == nil && delta != 0 {
			err = addTradeSales(ctx, tx, rowTenant, storeID, date, claim.UserID, delta)
		}
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("transactions.trade.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"id": id})
}
