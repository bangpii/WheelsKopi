package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// publicPool memilih pool database cabang berdasarkan query ?slug= (bila ada
// dan mode cabang = database), atau jatuh kembali ke database pusat.
func (h *Handler) publicPool(ctx context.Context, slug string) *pgxpool.Pool {
	if h.deps.DB == nil {
		return nil
	}
	central := h.deps.DB.Pool()
	if central == nil {
		return nil
	}

	slug = strings.TrimSpace(strings.ToLower(slug))
	if slug == "" || slug == "pusat" || h.deps.Branch == nil || h.deps.Branch.Mode() != "database" {
		return central
	}

	var storeID uuid.UUID
	err := central.QueryRow(ctx, `
		SELECT s.id
		FROM stores s
		LEFT JOIN tenants t ON t.id = s.tenant_id
		WHERE LOWER(COALESCE(t.slug, '')) = $1
		   OR LOWER(TRIM(BOTH '-' FROM REGEXP_REPLACE(s.store_name, '[^a-zA-Z0-9]+', '-', 'g'))) = $1
		   OR LOWER(REPLACE(s.store_name, ' ', '')) = REPLACE($1, '-', '')
		LIMIT 1`, slug).Scan(&storeID)
	if err != nil {
		return central
	}

	pool, routed, err := h.deps.Branch.Pool(ctx, storeID)
	if err != nil || !routed || pool == nil {
		return central
	}
	return pool
}

// handlePublicProducts mengembalikan daftar produk publik untuk halaman /pelanggan tanpa login.
// GET /api/v1/public/products
func (h *Handler) handlePublicProducts(w http.ResponseWriter, r *http.Request) {
	pool := h.publicPool(r.Context(), r.URL.Query().Get("slug"))
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}

	var raw []byte
	sql := `
		SELECT COALESCE(json_agg(t), '[]'::json) FROM (
			SELECT
				p.id, p.kind, p.name, p.sub_category, p.size, p.ring,
				p.brand, p.image, p.store_capital, p.capital_price,
				p.standard_price, p.store_billing, p.item_code, p.meta, p.created_at,
				(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id) AS tire_details,
				(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id) AS wheel_details,
				(SELECT COALESCE(json_agg(row_to_json(inv)), '[]'::json) FROM inventory_stocks inv WHERE inv.product_id = p.id) AS stocks
			FROM products p
			ORDER BY p.created_at DESC
			LIMIT 500
		) t`
	if err := pool.QueryRow(r.Context(), sql).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// handlePublicServices mengembalikan daftar layanan publik untuk halaman /pelanggan tanpa login.
// GET /api/v1/public/services
func (h *Handler) handlePublicServices(w http.ResponseWriter, r *http.Request) {
	pool := h.publicPool(r.Context(), r.URL.Query().Get("slug"))
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}

	var raw []byte
	sql := `
		SELECT COALESCE(json_agg(t), '[]'::json) FROM (
			SELECT id, name, service_value, created_at
			FROM services
			ORDER BY created_at DESC
			LIMIT 200
		) t`
	if err := pool.QueryRow(r.Context(), sql).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}
