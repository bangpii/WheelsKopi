package api

import (
	"fmt"
	"net/http"
	"strings"
)

type resetDataRequest struct {
	Confirm string `json:"confirm"`
}

func (h *Handler) handleResetData(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	if claim == nil || !isCentralRole(claim.Role) {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya Administrator pusat yang boleh melakukan reset data.")
		return
	}

	var body resetDataRequest
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	if strings.TrimSpace(body.Confirm) != "HAPUS DATA" {
		writeError(w, http.StatusBadRequest, "invalid_confirm", "Ketik HAPUS DATA untuk konfirmasi.")
		return
	}

	ctx := r.Context()
	tx, err := pool.Begin(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '5s'`); err != nil {
		writeError(w, http.StatusInternalServerError, "reset_failed", err.Error())
		return
	}

	statements := []string{
		`DELETE FROM daily_ops_activities`,
		`DELETE FROM daily_ops_sections`,
		`DELETE FROM receipt_items`,
		`DELETE FROM receipts`,
		`DELETE FROM receipt_sections`,
		`DELETE FROM purchase_order_items`,
		`DELETE FROM purchase_orders`,
		`DELETE FROM purchase_order_sections`,
		`DELETE FROM branch_transfers`,
		`DELETE FROM movement_items`,
		`DELETE FROM movements`,
		`DELETE FROM movement_sections`,
		`DELETE FROM daily_spends`,
		`DELETE FROM daily_spend_sections`,
		`DELETE FROM invoice_lines`,
		`DELETE FROM invoices`,
		`DELETE FROM sellout_trade_ins`,
		`DELETE FROM sellout_items`,
		`DELETE FROM sellout_services`,
		`DELETE FROM discount_redemptions`,
		`DELETE FROM sellouts`,
		`DELETE FROM sellout_sections`,
		`DELETE FROM trades`,
		`DELETE FROM trade_in_sections`,
		`DELETE FROM work_orders`,
		`DELETE FROM work_order_sections`,
		`DELETE FROM finance_store_snapshots`,
		`DELETE FROM finance_ledger_entries`,
		`DELETE FROM finance_store_days`,
		`DELETE FROM finance_store_sections`,
		`DELETE FROM stock_movements`,
		`DELETE FROM inventory_stocks`,
		`DELETE FROM product_tire_details`,
		`DELETE FROM product_wheel_details`,
		`DELETE FROM products`,
		`DELETE FROM product_brand_types`,
		`DELETE FROM product_brands`,
		`DELETE FROM product_rings`,
		`DELETE FROM product_categories`,
		`DELETE FROM library_car_sizes`,
		`DELETE FROM library_cars`,
		`DELETE FROM services`,
		`DELETE FROM discounts`,
		`DELETE FROM payments`,
		`DELETE FROM suppliers`,
		`DELETE FROM customers`,
		`DELETE FROM customer_types`,
		`DELETE FROM communities`,
		`DELETE FROM spend_categories`,
		`DELETE FROM audit_logs`,
		`DELETE FROM otp_codes`,
		`DELETE FROM refresh_tokens WHERE user_id NOT IN (SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE lower(r.name) = 'administrator')`,
		`DELETE FROM users WHERE id NOT IN (SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE lower(r.name) = 'administrator')`,
		`DELETE FROM stores WHERE lower(trim(store_name)) <> 'wheelskopi'`,
		`DELETE FROM tenants WHERE id NOT IN (SELECT tenant_id FROM stores WHERE tenant_id IS NOT NULL) AND id NOT IN (SELECT tenant_id FROM users WHERE tenant_id IS NOT NULL)`,
		`DELETE FROM branch_sync.rows`,
		`DELETE FROM branch_sync.state`,
		`DELETE FROM branch_databases WHERE store_id NOT IN (SELECT id FROM stores)`,
	}

	for i, stmt := range statements {
		sp := fmt.Sprintf("sp_%d", i)
		if _, err := tx.Exec(ctx, "SAVEPOINT "+sp); err != nil {
			writeError(w, http.StatusInternalServerError, "reset_failed", err.Error())
			return
		}
		if _, err := tx.Exec(ctx, stmt); err != nil {
			msg := strings.ToLower(err.Error())
			if strings.Contains(msg, "does not exist") {
				if _, rbErr := tx.Exec(ctx, "ROLLBACK TO SAVEPOINT "+sp); rbErr != nil {
					writeError(w, http.StatusInternalServerError, "reset_failed", rbErr.Error())
					return
				}
				continue
			}
			writeError(w, http.StatusInternalServerError, "reset_failed", err.Error())
			return
		}
		if _, err := tx.Exec(ctx, "RELEASE SAVEPOINT "+sp); err != nil {
			writeError(w, http.StatusInternalServerError, "reset_failed", err.Error())
			return
		}
	}

	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}

	h.audit(r.Context(), claim.TenantID, claim.UserID, "reset_data", "system", "", "Reset data kecuali Administrator dan store WheelsKopi", map[string]any{"scope": "central"})
	h.broadcast("system.reset", map[string]string{"scope": "central"})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
