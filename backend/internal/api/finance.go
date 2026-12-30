package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (h *Handler) mountFinance(r chi.Router) {
	h.mountPayroll(r)
	r.Route("/daily-spends", func(r chi.Router) {
		r.Get("/", h.handleListDailySpends)
		r.Post("/", h.handleCreateDailySpend)
		r.Put("/{id}", h.handleUpdateDailySpend)
		r.Delete("/{id}", h.handleDeleteDailySpend)
	})
	r.Route("/finance-store-days", func(r chi.Router) {
		r.Get("/", h.handleListFinanceDays)
		r.Post("/", h.handleCreateFinanceDay)
		r.Get("/{id}", h.handleGetFinanceDay)
		r.Put("/{id}", h.handleUpdateFinanceDay)
		r.Post("/{id}/close", h.handleCloseFinanceDay)
	})
	r.Route("/invoices", func(r chi.Router) {
		r.Get("/", h.handleListInvoices)
		r.Post("/", h.handleCreateInvoice)
		r.Get("/{id}", h.handleGetInvoice)
		r.Put("/{id}", h.handleUpdateInvoice)
	})
}

func (h *Handler) handleListDailySpends(w http.ResponseWriter, r *http.Request) {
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
		where = append(where, "ds.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	restricted, ids, err := h.spendScope(r.Context(), claim)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "permission_check_failed", "Gagal memeriksa permission.")
		return
	}
	if restricted {
		args = append(args, ids, claim.StoreID)
		where = append(where, "sec.created_by::text = ANY($"+itoa(len(args)-1)+") AND sec.store_id::text = $"+itoa(len(args)))
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	var raw []byte
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
		SELECT ds.*, sec.store_id, sec.category_id, sec.employee_id, sc.name AS category_name, st.store_name
		FROM daily_spends ds
		LEFT JOIN daily_spend_sections sec ON sec.id = ds.section_id
		LEFT JOIN spend_categories sc ON sc.id = sec.category_id
		LEFT JOIN stores st ON st.id = sec.store_id` + whereSQL + `
		ORDER BY ds.spend_date DESC, ds.created_at DESC
	) t`
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleListFinanceDays(w http.ResponseWriter, r *http.Request) {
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
		where = append(where, "fd.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	var raw []byte
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
		SELECT fd.*, sec.store_id, st.store_name
		FROM finance_store_days fd
		LEFT JOIN finance_store_sections sec ON sec.id = fd.section_id
		LEFT JOIN stores st ON st.id = sec.store_id` + whereSQL + `
		ORDER BY fd.day_date DESC
	) t`
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleGetFinanceDay(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT fd.*, sec.store_id, st.store_name,
			COALESCE((SELECT json_agg(row_to_json(e)) FROM finance_ledger_entries e WHERE e.finance_day_id = fd.id), '[]'::json) AS entries
		FROM finance_store_days fd
		LEFT JOIN finance_store_sections sec ON sec.id = fd.section_id
		LEFT JOIN stores st ON st.id = sec.store_id
		WHERE fd.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Finance day tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// Database lama (pusat maupun cabang) belum punya kolom meta untuk rincian manual.
const ledgerMetaColumnSQL = `ALTER TABLE finance_ledger_entries ADD COLUMN IF NOT EXISTS meta jsonb`

func insertLedgerEntry(ctx context.Context, tx pgx.Tx, tenantID, dayID, storeID string, entry map[string]any) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO finance_ledger_entries (tenant_id, finance_day_id, store_id, type, ref, description, amount, source, meta)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, NULLIF($3,'')::uuid, $4, NULLIF($5,''), NULLIF($6,''), $7, NULLIF($8,''), $9::jsonb)`,
		tenantID, dayID, storeID, firstNonEmpty(pick(entry, "type"), "adjustment"), pick(entry, "ref"),
		pick(entry, "description"), asFloat(firstAny(entry, "amount")), pick(entry, "source"), metaJSON(entry))
	return err
}

func (h *Handler) handleCreateFinanceDay(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 2<<20)
	if !ok {
		return
	}
	if _, err := pool.Exec(r.Context(), ledgerMetaColumnSQL); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	tenantID := tenantFor(claim, body)
	storeID := firstNonEmpty(asString(body["store_id"]), claim.StoreID)
	if storeID == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Store wajib diisi.")
		return
	}
	dayDate := firstNonEmpty(asString(body["day_date"]), time.Now().Format("2006-01-02"))
	number := firstNonEmpty(asString(body["number"]))
	if number == "" {
		number, err = documentNumber(r.Context(), tx, tenantID, "finance_day", "FD")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
			return
		}
	}
	var sectionID string
	if err := tx.QueryRow(r.Context(), `INSERT INTO finance_store_sections (store_id, closed_by, created_by) VALUES ($1::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid) RETURNING id`,
		storeID, asString(body["closed_by"]), claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	payments := asFloat(firstAny(body, "payments"))
	purchases := asFloat(firstAny(body, "purchases"))
	sales := asFloat(firstAny(body, "sales"))
	spends := asFloat(firstAny(body, "spends"))
	adjustments := asFloat(firstAny(body, "adjustments"))
	remainder := asFloat(firstAny(body, "remainder"))
	if !hasAny(body, "remainder") {
		remainder = payments + sales - purchases - spends + adjustments
	}
	var id string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO finance_store_days (tenant_id, section_id, number, day_date, payments, purchases, sales, spends, adjustments, remainder, details, status, closed_by_name)
		VALUES (NULLIF($1,'')::uuid, $2::uuid, $3, $4::date, $5, $6, $7, $8, $9, $10, NULLIF($11,''), $12, NULLIF($13,''))
		RETURNING id`,
		tenantID, sectionID, number, dayDate, payments, purchases, sales, spends, adjustments, remainder,
		asString(body["details"]), firstNonEmpty(asString(body["status"]), "Open"), asString(body["closed_by_name"])).Scan(&id); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	for _, entry := range itemsFrom(body, "entries", "ledger") {
		if err := insertLedgerEntry(r.Context(), tx, tenantID, id, storeID, entry); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("finance-days.created", map[string]string{"id": id})
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "number": number})
}

func (h *Handler) handleUpdateFinanceDay(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var body map[string]any
	if err := decodeBody(w, r, &body, 2<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	args := []any{id}
	set := []string{}
	for _, column := range []string{"payments", "purchases", "sales", "spends", "adjustments", "remainder"} {
		if hasAny(body, column) {
			args = append(args, asFloat(body[column]))
			set = append(set, column+" = $"+itoa(len(args))+"::numeric")
		}
	}
	if value := asString(body["day_date"]); value != "" {
		args = append(args, value)
		set = append(set, "day_date = $"+itoa(len(args))+"::date")
	}
	for _, column := range []string{"status", "details", "closed_by_name"} {
		if value := asString(body[column]); value != "" {
			args = append(args, value)
			set = append(set, column+" = $"+itoa(len(args)))
		}
	}
	if len(set) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	var currentStatus string
	if err := pool.QueryRow(r.Context(), `SELECT status FROM finance_store_days WHERE id = $1::uuid`, id).Scan(&currentStatus); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Finance day tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if strings.EqualFold(currentStatus, "Closed") {
		writeError(w, http.StatusConflict, "finance_day_closed", "Hari sudah ditutup (Closed) dan tidak bisa diubah.")
		return
	}
	set = append(set, "updated_at = now()")
	if _, err := pool.Exec(r.Context(), ledgerMetaColumnSQL); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	// Angka hari dan rincian manualnya disimpan dalam satu transaksi.
	err := inTx(r.Context(), pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(r.Context(), `UPDATE finance_store_days SET `+strings.Join(set, ", ")+` WHERE id = $1::uuid`, args...); err != nil {
			return err
		}
		if !hasAny(body, "entries") {
			return nil
		}
		// Hanya baris manual (punya meta) yang diganti; baris otomatis tidak disentuh.
		if _, err := tx.Exec(r.Context(), `DELETE FROM finance_ledger_entries WHERE finance_day_id = $1::uuid AND meta IS NOT NULL`, id); err != nil {
			return err
		}
		var tenantID, storeID string
		if err := tx.QueryRow(r.Context(), `SELECT COALESCE(fd.tenant_id::text,''), COALESCE(sec.store_id::text,'')
			FROM finance_store_days fd LEFT JOIN finance_store_sections sec ON sec.id = fd.section_id
			WHERE fd.id = $1::uuid`, id).Scan(&tenantID, &storeID); err != nil {
			return err
		}
		for _, entry := range itemsFrom(body, "entries") {
			if err := insertLedgerEntry(r.Context(), tx, tenantID, id, storeID, entry); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("finance-days.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleCloseFinanceDay(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	id := chi.URLParam(r, "id")
	var body map[string]any
	_ = decodeBody(w, r, &body, 1<<20)
	var raw []byte
	err := pool.QueryRow(r.Context(), `
		WITH upd AS (
			UPDATE finance_store_days SET status = 'Closed', closed_at = now(), closed_by = NULLIF($2,'')::uuid,
				closed_by_name = COALESCE(NULLIF($3,''), closed_by_name), updated_at = now()
			WHERE id = $1::uuid RETURNING *
		) SELECT row_to_json(upd) FROM upd`, id, claim.UserID, asString(body["closed_by_name"])).Scan(&raw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Finance day tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	h.broadcast("finance-days.closed", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleListInvoices(w http.ResponseWriter, r *http.Request) {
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
		where = append(where, "i.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	var raw []byte
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
		SELECT i.*, COALESCE((SELECT json_agg(row_to_json(l)) FROM invoice_lines l WHERE l.invoice_id = i.id), '[]'::json) AS lines
		FROM invoices i` + whereSQL + ` ORDER BY i.invoice_date DESC
	) t`
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleGetInvoice(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT i.*, COALESCE((SELECT json_agg(row_to_json(l)) FROM invoice_lines l WHERE l.invoice_id = i.id), '[]'::json) AS lines
		FROM invoices i WHERE i.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Invoice tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateInvoice(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 2<<20)
	if !ok {
		return
	}
	lines := itemsFrom(body, "lines", "items")
	if len(lines) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Item invoice wajib diisi.")
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	tenantID := tenantFor(claim, body)
	number := firstNonEmpty(asString(body["number"]), asString(body["invoice_number"]))
	if number == "" {
		number, err = documentNumber(r.Context(), tx, tenantID, "invoice", "INV")
		if err != nil {
			writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
			return
		}
	}
	subtotal := 0.0
	for _, line := range lines {
		qty := int(asInt(firstAny(line, "qty", "quantity")))
		price := asFloat(firstAny(line, "price", "harga"))
		lineTotal := asFloat(firstAny(line, "subtotal", "total"))
		if lineTotal == 0 {
			lineTotal = price * float64(qty)
		}
		subtotal += lineTotal
	}
	discount := asFloat(firstAny(body, "discount"))
	total := subtotal - discount
	if total < 0 {
		total = 0
	}
	var id string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO invoices (tenant_id, sellout_id, number, invoice_date, due_date, subtotal, discount, total, paid_amount, status, notes, created_by)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, $3, COALESCE(NULLIF($4,'')::date, CURRENT_DATE), NULLIF($5,'')::date,
			$6, $7, $8, $9, $10, NULLIF($11,''), NULLIF($12,'')::uuid)
		RETURNING id`,
		tenantID, asString(body["sellout_id"]), number, asString(body["invoice_date"]), asString(body["due_date"]),
		subtotal, discount, total, asFloat(firstAny(body, "paid_amount")), firstNonEmpty(asString(body["status"]), "Proses"),
		asString(body["notes"]), claim.UserID).Scan(&id); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	for _, line := range lines {
		qty := int(asInt(firstAny(line, "qty", "quantity")))
		price := asFloat(firstAny(line, "price", "harga"))
		lineTotal := asFloat(firstAny(line, "subtotal", "total"))
		if lineTotal == 0 {
			lineTotal = price * float64(qty)
		}
		_, err := tx.Exec(r.Context(), `
			INSERT INTO invoice_lines (invoice_id, product_id, service_id, description, qty, price, subtotal)
			VALUES ($1::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, $4, $5, $6, $7)`,
			id, asString(line["product_id"]), asString(line["service_id"]),
			firstNonEmpty(pick(line, "description", "name"), "Item"), qty, price, lineTotal)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("invoices.created", map[string]string{"id": id})
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "number": number})
}

func (h *Handler) handleUpdateInvoice(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var body map[string]any
	if err := decodeBody(w, r, &body, 2<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	args := []any{id}
	set := []string{}
	for _, column := range []string{"subtotal", "discount", "total", "paid_amount"} {
		if hasAny(body, column) {
			args = append(args, asFloat(body[column]))
			set = append(set, column+" = $"+itoa(len(args))+"::numeric")
		}
	}
	for _, column := range []string{"status", "notes"} {
		if value := asString(body[column]); value != "" {
			args = append(args, value)
			set = append(set, column+" = $"+itoa(len(args)))
		}
	}
	if len(set) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	set = append(set, "updated_at = now()")
	if _, err := pool.Exec(r.Context(), `UPDATE invoices SET `+strings.Join(set, ", ")+` WHERE id = $1::uuid`, args...); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.broadcast("invoices.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
