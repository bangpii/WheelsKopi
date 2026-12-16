package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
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

// handlePublicCheckoutOptions mengembalikan master Store, Payment, dan Library Cars
// untuk form checkout pelanggan tanpa login.
// GET /api/v1/public/checkout-options
func (h *Handler) handlePublicCheckoutOptions(w http.ResponseWriter, r *http.Request) {
	if h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	central := h.deps.DB.Pool()
	branchPool := h.publicPool(r.Context(), r.URL.Query().Get("slug"))
	if branchPool == nil {
		branchPool = central
	}

	var storesRaw, paymentsRaw, carsRaw []byte
	_ = central.QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(t), '[]'::json) FROM (
			SELECT s.id, s.store_name, COALESCE(s.code, '') AS code, COALESCE(s.city, '') AS city,
			       COALESCE(t.slug, '') AS tenant_slug
			FROM stores s
			LEFT JOIN tenants t ON t.id = s.tenant_id
			WHERE UPPER(COALESCE(s.status, 'ACTIVE')) = 'ACTIVE'
			ORDER BY s.store_name ASC
		) t`).Scan(&storesRaw)

	_ = branchPool.QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(t), '[]'::json) FROM (
			SELECT id, name, status
			FROM payments
			WHERE COALESCE(status, 'Aktif') = 'Aktif'
			ORDER BY name ASC
		) t`).Scan(&paymentsRaw)

	_ = branchPool.QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(t), '[]'::json) FROM (
			SELECT id, brand, model, COALESCE(pcd, '') AS pcd, COALESCE(cb, '') AS cb, COALESCE(et, '') AS et
			FROM library_cars
			ORDER BY brand ASC, model ASC
		) t`).Scan(&carsRaw)

	if len(storesRaw) == 0 {
		storesRaw = []byte("[]")
	}
	if len(paymentsRaw) == 0 {
		paymentsRaw = []byte("[]")
	}
	if len(carsRaw) == 0 {
		carsRaw = []byte("[]")
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"stores":      json.RawMessage(storesRaw),
		"payments":    json.RawMessage(paymentsRaw),
		"libraryCars": json.RawMessage(carsRaw),
	})
}

// handlePublicCreateSellout membuat data Customer + Sellout + memotong stok
// secara otomatis dari checkout halaman /pelanggan tanpa login.
// POST /api/v1/public/sellouts
func (h *Handler) handlePublicCreateSellout(w http.ResponseWriter, r *http.Request) {
	pool := h.publicPool(r.Context(), r.URL.Query().Get("slug"))
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}

	var body map[string]any
	if err := decodeBody(w, r, &body, 2<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}

	customerName := strings.TrimSpace(pick(body, "customer_name", "customer", "namaPelanggan"))
	if customerName == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Nama pelanggan wajib diisi.")
		return
	}

	items := itemsFrom(body, "items", "barang", "products")
	if len(items) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Keranjang belanja kosong.")
		return
	}

	storeID := strings.TrimSpace(asString(body["store_id"]))
	if storeID == "" || !looksLikeUUID(storeID) {
		writeError(w, http.StatusBadRequest, "validation_error", "Store wajib dipilih.")
		return
	}

	central := h.deps.DB.Pool()
	var tenantID string
	_ = central.QueryRow(r.Context(), `SELECT COALESCE(tenant_id::text, '') FROM stores WHERE id = $1::uuid`, storeID).Scan(&tenantID)
	if tenantID == "" {
		_ = central.QueryRow(r.Context(), `SELECT id::text FROM tenants ORDER BY created_at ASC LIMIT 1`).Scan(&tenantID)
	}

	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	number, err := documentNumber(r.Context(), tx, tenantID, "sellout", "SL")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "number_failed", err.Error())
		return
	}

	customerID, err := ensureCustomer(r.Context(), tx, tenantID, body)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "customer_failed", err.Error())
		return
	}

	vehicleID, _ := resolveVehicle(r.Context(), tx, tenantID, body)

	paymentID := strings.TrimSpace(asString(body["payment_id"]))
	if paymentID != "" && !looksLikeUUID(paymentID) {
		paymentID = ""
	}
	if paymentID == "" {
		if payName := strings.TrimSpace(pick(body, "payment_method", "paymentMethod")); payName != "" {
			_ = tx.QueryRow(r.Context(), `SELECT id::text FROM payments WHERE lower(name) = lower($1) LIMIT 1`, payName).Scan(&paymentID)
		}
	}

	var sectionID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO sellout_sections (store_id, customer_id, payment_id, vehicle_id)
		VALUES ($1::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, NULLIF($4,'')::uuid)
		RETURNING id`,
		storeID, customerID, paymentID, vehicleID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	type orderLine struct {
		productID string
		name      string
		qty       int
		price     float64
		subtotal  float64
	}
	lines := make([]orderLine, 0, len(items))
	subtotal := 0.0

	for idx, item := range items {
		productID := strings.TrimSpace(asString(item["product_id"]))
		if !looksLikeUUID(productID) {
			writeError(w, http.StatusBadRequest, "validation_error", "Produk tidak valid.")
			return
		}
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if qty <= 0 {
			writeError(w, http.StatusBadRequest, "validation_error", "Jumlah produk harus lebih dari 0.")
			return
		}

		var dbName string
		var dbPrice float64
		var currentStock int
		var hasStockRow bool
		err := tx.QueryRow(r.Context(), `
			SELECT p.name, COALESCE(p.store_capital, p.capital_price, 0),
			       COALESCE(inv.qty, 0), (inv.id IS NOT NULL)
			FROM products p
			LEFT JOIN inventory_stocks inv ON inv.product_id = p.id
			WHERE p.id = $1::uuid
			ORDER BY (inv.store_id = $2::uuid) DESC, inv.updated_at DESC
			LIMIT 1`, productID, storeID).Scan(&dbName, &dbPrice, &currentStock, &hasStockRow)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				writeError(w, http.StatusBadRequest, "product_not_found", "Produk tidak ditemukan.")
				return
			}
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if hasStockRow && qty > currentStock {
			writeError(w, http.StatusBadRequest, "insufficient_stock", "Stok "+dbName+" tidak mencukupi.")
			return
		}

		price := dbPrice
		if price == 0 {
			price = asFloat(firstAny(item, "price", "harga"))
		}
		if dbName == "" {
			dbName = firstNonEmpty(pick(item, "name", "namaBarang"), "Item "+itoa(idx+1))
		}
		lineTotal := price * float64(qty)
		subtotal += lineTotal
		lines = append(lines, orderLine{
			productID: productID,
			name:      dbName,
			qty:       qty,
			price:     price,
			subtotal:  lineTotal,
		})
	}

	selloutDate := strings.TrimSpace(pick(body, "sellout_date", "date", "dateISO"))
	selloutTime := strings.TrimSpace(pick(body, "sellout_time", "time"))
	if selloutTime == "" {
		selloutTime = time.Now().Format("15:04")
	}

	var selloutID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO sellouts (
			tenant_id, section_id, number, sellout_date, sellout_time,
			description, car_text, license_plate,
			subtotal, discount_amount, total, status, mechanic_status
		) VALUES (
			NULLIF($1,'')::uuid, $2::uuid, $3,
			COALESCE(NULLIF($4,'')::date, CURRENT_DATE),
			NULLIF($5,'')::time,
			NULLIF($6,''), NULLIF($7,''), NULLIF($8,''),
			$9, 0, $9, 'Menunggu Approval', 'Menunggu'
		) RETURNING id`,
		tenantID, sectionID, number, selloutDate, selloutTime,
		pick(body, "description", "notes"),
		pick(body, "car_text", "car", "mobil"),
		pick(body, "license_plate", "licensePlate", "platNomor"),
		subtotal).Scan(&selloutID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}

	for _, line := range lines {
		if _, err := tx.Exec(r.Context(), `
			INSERT INTO sellout_items (sellout_id, product_id, name, qty, price, discount, subtotal)
			VALUES ($1::uuid, $2::uuid, $3, $4, $5, 0, $6)`,
			selloutID, line.productID, line.name, line.qty, line.price, line.subtotal); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if err := adjustStock(r.Context(), tx, tenantID, storeID, line.productID, -line.qty, number, "", "Checkout pelanggan", true); err != nil {
			writeError(w, http.StatusInternalServerError, "stock_failed", err.Error())
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}

	h.broadcast("transactions.sellout.created", map[string]string{"id": selloutID})
	if customerID != "" {
		h.broadcast("customers.created", map[string]string{"id": customerID})
	}
	h.broadcast("products.updated", map[string]string{"sellout_id": selloutID})

	writeJSON(w, http.StatusCreated, map[string]any{
		"id":     selloutID,
		"number": number,
		"status": "Menunggu Approval",
		"total":  subtotal,
	})
}
