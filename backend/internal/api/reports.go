package api

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) handleReport(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	report := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "report")))
	claim, _ := claims(r)
	tenantID := ""
	if claim != nil && !isCentralRole(claim.Role) {
		tenantID = claim.TenantID
	}
	args := []any{}
	filter := func(column string) string {
		if tenantID == "" {
			return ""
		}
		args = append(args, tenantID)
		return " WHERE " + column + " = $" + itoa(len(args)) + "::uuid"
	}
	query := ""
	switch report {
	case "sellout", "sales":
		query = `
			SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
				SELECT so.id, so.number, so.sellout_date AS date, so.total, so.status,
					COALESCE((SELECT json_agg(row_to_json(i)) FROM sellout_items i WHERE i.sellout_id = so.id), '[]'::json) AS items
				FROM sellouts so` + filter("so.tenant_id") + ` ORDER BY so.sellout_date DESC
			) t`
	case "profit":
		query = `
			SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
				SELECT so.id, so.number, so.sellout_date AS date,
					COALESCE(SUM(si.subtotal), 0) AS revenue,
					COALESCE(SUM(si.qty * COALESCE(NULLIF(p.store_capital, 0), p.capital_price, 0)), 0) AS cost,
					COALESCE(SUM(si.subtotal), 0) - COALESCE(SUM(si.qty * COALESCE(NULLIF(p.store_capital, 0), p.capital_price, 0)), 0) AS profit
				FROM sellouts so
				LEFT JOIN sellout_items si ON si.sellout_id = so.id
				LEFT JOIN products p ON p.id = si.product_id` + filter("so.tenant_id") + `
				GROUP BY so.id, so.number, so.sellout_date
				ORDER BY so.sellout_date DESC
			) t`
	case "trade-sellout":
		query = `
			SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
				SELECT tr.id, tr.bon_number AS number, tr.trade_date AS date, tr.product, tr.price, tr.status,
					COALESCE((SELECT SUM(sti.amount) FROM sellout_trade_ins sti WHERE sti.trade_id = tr.id), 0) AS sellout_amount
				FROM trades tr` + filter("tr.tenant_id") + ` ORDER BY tr.trade_date DESC
			) t`
	case "daily-spend":
		if restricted, _, err := h.spendScope(r.Context(), claim); err != nil || restricted {
			writeError(w, http.StatusForbidden, "forbidden", "Laporan Daily Spend hanya untuk Backoffice.")
			return
		}
		query = `
			SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
				SELECT ds.*, sec.store_id, sc.name AS category_name
				FROM daily_spends ds
				LEFT JOIN daily_spend_sections sec ON sec.id = ds.section_id
				LEFT JOIN spend_categories sc ON sc.id = sec.category_id` + filter("ds.tenant_id") + `
				ORDER BY ds.spend_date DESC
			) t`
	case "stock":
		query = `
			SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
				SELECT inv.*, p.name AS product_name, p.sku, p.kind, s.store_name
				FROM inventory_stocks inv
				JOIN products p ON p.id = inv.product_id
				JOIN stores s ON s.id = inv.store_id` + filter("inv.tenant_id") + `
				ORDER BY s.store_name, p.name
			) t`
	case "finance":
		query = `
			SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
				SELECT fd.*, sec.store_id
				FROM finance_store_days fd
				LEFT JOIN finance_store_sections sec ON sec.id = fd.section_id` + filter("fd.tenant_id") + `
				ORDER BY fd.day_date DESC
			) t`
	case "summary", "":
		query = `
			SELECT row_to_json(t) FROM (
				SELECT
					(SELECT COUNT(*) FROM products` + filter("products.tenant_id") + `) AS products,
					(SELECT COUNT(*) FROM customers` + filter("customers.tenant_id") + `) AS customers,
					(SELECT COUNT(*) FROM stores` + filter("stores.tenant_id") + `) AS stores,
					(SELECT COALESCE(SUM(total), 0) FROM sellouts` + filter("sellouts.tenant_id") + `) AS sellout_total,
					(SELECT COALESCE(SUM(grand_total), 0) FROM purchase_orders` + filter("purchase_orders.tenant_id") + `) AS purchase_total,
					(SELECT COALESCE(SUM(amount), 0) FROM daily_spends` + filter("daily_spends.tenant_id") + `) AS spend_total
			) t`
	default:
		writeError(w, http.StatusNotFound, "report_not_found", "Jenis laporan tidak dikenal.")
		return
	}
	var raw []byte
	if err := pool.QueryRow(r.Context(), query, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"report": report, "data": json.RawMessage(raw)})
}
