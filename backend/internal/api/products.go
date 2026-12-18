package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Gambar produk dikirim sebagai data URL base64 (file maks 2MB di form -> ~2,7MB JSON).
const maxProductBodyBytes = 8 << 20

func (h *Handler) mountProducts(r chi.Router) {
	r.Route("/products", func(r chi.Router) {
		r.Get("/", h.handleListProducts)
		r.Post("/", h.handleCreateProduct)
		r.Get("/{id}", h.handleGetProduct)
		r.Put("/{id}", h.handleUpdateProduct)
		r.Delete("/{id}", h.handleDeleteProduct)
	})
}

const productSelect = `
	SELECT row_to_json(t) FROM (
		SELECT p.*,
			(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id) AS tire_details,
			(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id) AS wheel_details,
			(SELECT COALESCE(json_agg(row_to_json(inv)), '[]'::json) FROM inventory_stocks inv WHERE inv.product_id = p.id) AS stocks
		FROM products p
		%s
	) t`

func (h *Handler) handleListProducts(w http.ResponseWriter, r *http.Request) {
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
		where = append(where, "p.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" {
		args = append(args, q)
		n := itoa(len(args))
		where = append(where, "(p.name ILIKE '%'||$"+n+"||'%' OR p.sku ILIKE '%'||$"+n+"||'%' OR p.brand ILIKE '%'||$"+n+"||'%')")
	}
	if kind := r.URL.Query().Get("kind"); kind != "" {
		args = append(args, kind)
		where = append(where, "p.kind = $"+itoa(len(args)))
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	limit := queryInt(r, "limit", 100)
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	offset := queryInt(r, "offset", 0)
	if offset < 0 {
		offset = 0
	}
	var total int
	if err := pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM products p`+whereSQL, args...).Scan(&total); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	dataArgs := append(append([]any{}, args...), limit, offset)
	sql := `
		SELECT COALESCE(json_agg(t), '[]'::json) FROM (
			SELECT p.*,
				(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id) AS tire_details,
				(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id) AS wheel_details,
				(SELECT COALESCE(json_agg(row_to_json(inv)), '[]'::json) FROM inventory_stocks inv WHERE inv.product_id = p.id) AS stocks
			FROM products p` + whereSQL + `
			ORDER BY p.created_at DESC
			LIMIT $` + itoa(len(args)+1) + ` OFFSET $` + itoa(len(args)+2) + `
		) t`
	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, dataArgs...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw), "total": total, "limit": limit, "offset": offset})
}

func (h *Handler) handleGetProduct(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT p.*,
			(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id) AS tire_details,
			(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id) AS wheel_details,
			(SELECT COALESCE(json_agg(row_to_json(inv)), '[]'::json) FROM inventory_stocks inv WHERE inv.product_id = p.id) AS stocks
		FROM products p WHERE p.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Produk tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateProduct(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	var body map[string]any
	if err := decodeBody(w, r, &body, maxProductBodyBytes); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	name := pick(body, "namaBarang", "name")
	if strings.TrimSpace(name) == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Nama barang wajib diisi.")
		return
	}
	kind := firstNonEmpty(pick(body, "kategori", "kind"), "Others")
	tenantID := firstNonEmpty(asString(body["tenant_id"]), claim.TenantID)
	supplierID, err := resolveSupplier(r.Context(), pool, firstNonEmpty(asString(body["supplier_id"]), asString(body["supplier"])))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_supplier", "Supplier tidak ditemukan: "+err.Error())
		return
	}
	storeID := resolveStockStore(r.Context(), pool, asString(body["store_id"]), claim.StoreID, tenantID)
	qty := asInt(body["stok"])
	if qty == 0 {
		qty = asInt(body["qty"])
	}

	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	var productID string
	err = tx.QueryRow(r.Context(), `
		INSERT INTO products (
			tenant_id, category_id, supplier_id, sku, kind, name, sub_category, size, ring, item_code, brand,
			capital_price, store_capital, standard_price, store_billing, image, notes, keterangan, status, goods_type, gt_y_set, bon_number, meta
		) VALUES (
			NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, NULLIF($4,''), $5, $6,
			NULLIF($7,''), NULLIF($8,''), NULLIF($9,''), NULLIF($10,''), NULLIF($11,''),
			$12, $13, $14, $15, NULLIF($16,''), NULLIF($17,''), NULLIF($18,''), $19, NULLIF($20,''), $21, NULLIF($22,''), $23::jsonb
		) RETURNING id`,
		tenantID, asString(body["category_id"]), supplierID, firstNonEmpty(asString(body["sku"]), asString(body["kodeBarang"])),
		kind, name, pick(body, "subKategori", "sub_category"), pick(body, "ukuran", "size"), asString(body["ring"]),
		pick(body, "item_code", "kodeBarang"), pick(body, "brand", "merekProduk", "merekBan"),
		asFloat(firstAny(body, "hargaModalAsli", "capital_price")), asFloat(firstAny(body, "hargaModalToko", "store_capital")),
		asFloat(firstAny(body, "standarPrice", "standard_price")), asFloat(firstAny(body, "hargaTagihanToko", "store_billing")),
		pick(body, "gambar", "image"), asString(body["notes"]), asString(body["keterangan"]),
		firstNonEmpty(asString(body["status"]), "Aktif"), asString(body["jenisBarang"]), asInt(body["gtySet"]),
		pick(body, "nomorBon", "bon_number"), metaJSON(body),
	).Scan(&productID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}

	if kind == "Ban" {
		_, err = tx.Exec(r.Context(), `
			INSERT INTO product_tire_details (product_id, tire_brand, tire_type, tread_size, height_size, store_billing)
			VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''), $6)`,
			productID, pick(body, "merekBan", "tire_brand"), pick(body, "typeBan", "tire_type"),
			pick(body, "ukuranTapak", "tread_size"), pick(body, "ukuranTinggi", "height_size"),
			asFloat(firstAny(body, "hargaTagihanToko", "store_billing")))
	} else {
		_, err = tx.Exec(r.Context(), `
			INSERT INTO product_wheel_details (product_id, brand, wheel_type, wide, hole, et, colour, nobes, item_code)
			VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''), NULLIF($6,''), NULLIF($7,''), NULLIF($8,''), NULLIF($9,''))`,
			productID, pick(body, "merekProduk", "brand"), pick(body, "typeVelg", "wheel_type"),
			asString(body["wide"]), asString(body["hole"]), asString(body["et"]), asString(body["colour"]),
			asString(body["nobes"]), pick(body, "kodeBarang", "item_code"))
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	if storeID != "" && qty != 0 {
		if _, err := tx.Exec(r.Context(), `
			INSERT INTO inventory_stocks (tenant_id, store_id, product_id, qty)
			VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::uuid, $4)
			ON CONFLICT (store_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = now()`,
			tenantID, storeID, productID, qty); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}

	var raw []byte
	_ = pool.QueryRow(r.Context(), `SELECT row_to_json(t) FROM (SELECT p.*,
		(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id) AS tire_details,
		(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id) AS wheel_details,
		(SELECT COALESCE(json_agg(row_to_json(inv)), '[]'::json) FROM inventory_stocks inv WHERE inv.product_id = p.id) AS stocks
		FROM products p WHERE p.id = $1::uuid) t`, productID).Scan(&raw)
	scope := firstNonEmpty(pick(body, "branch_scope", "branchScope"), r.URL.Query().Get("branch_scope"))
	targets := branchScopeTargets(r.Context(), pool, scope, storeID, tenantID)
	h.syncMasterWrite(r, "products", productID, false, nil, targets...)
	h.broadcast("products.created", map[string]string{"id": productID})
	if claim != nil {
		h.audit(r.Context(), claim.TenantID, claim.UserID, "create", "products", productID, "Membuat produk "+name, json.RawMessage(raw))
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleUpdateProduct(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	id := chi.URLParam(r, "id")
	var body map[string]any
	if err := decodeBody(w, r, &body, maxProductBodyBytes); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	args := []any{id}
	set := []string{}
	addText := func(column string, keys ...string) {
		if value := pick(body, keys...); value != "" {
			args = append(args, value)
			set = append(set, column+" = $"+itoa(len(args)))
		}
	}
	addNumber := func(column string, keys ...string) {
		if hasAny(body, keys...) {
			args = append(args, asFloat(firstAny(body, keys...)))
			set = append(set, column+" = $"+itoa(len(args))+"::numeric")
		}
	}
	addText("name", "namaBarang", "name")
	addText("sub_category", "subKategori", "sub_category")
	addText("size", "ukuran", "size")
	addText("ring", "ring")
	addText("item_code", "item_code", "kodeBarang")
	addText("brand", "brand", "merekProduk", "merekBan")
	addText("image", "gambar", "image")
	addText("notes", "notes")
	addText("keterangan", "keterangan")
	addText("status", "status")
	addText("goods_type", "jenisBarang", "goods_type")
	addText("bon_number", "nomorBon", "bon_number")
	addNumber("capital_price", "hargaModalAsli", "capital_price")
	addNumber("store_capital", "hargaModalToko", "store_capital")
	addNumber("standard_price", "standarPrice", "standard_price")
	addNumber("store_billing", "hargaTagihanToko", "store_billing")
	if hasAny(body, "gtySet", "gt_y_set") {
		args = append(args, asInt(firstAny(body, "gtySet", "gt_y_set")))
		set = append(set, "gt_y_set = $"+itoa(len(args))+"::integer")
	}
	if kind := pick(body, "kategori", "kind"); kind != "" {
		args = append(args, kind)
		set = append(set, "kind = $"+itoa(len(args)))
	}
	if supplier := firstNonEmpty(asString(body["supplier_id"]), asString(body["supplier"])); supplier != "" {
		supplierID, err := resolveSupplier(r.Context(), pool, supplier)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_supplier", "Supplier tidak ditemukan: "+err.Error())
			return
		}
		args = append(args, supplierID)
		set = append(set, "supplier_id = $"+itoa(len(args))+"::uuid")
	}
	if meta := metaJSON(body); meta != nil {
		args = append(args, meta)
		set = append(set, "meta = $"+itoa(len(args))+"::jsonb")
	}
	if len(set) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	set = append(set, "updated_at = now()")
	var raw []byte
	sql := `WITH upd AS (UPDATE products SET ` + strings.Join(set, ", ") + ` WHERE id = $1::uuid RETURNING *) SELECT row_to_json(upd) FROM upd`
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Produk tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	kind := pick(body, "kategori", "kind")
	if kind == "" {
		_ = pool.QueryRow(r.Context(), `SELECT kind FROM products WHERE id = $1::uuid`, id).Scan(&kind)
	}
	if kind == "Ban" {
		_, _ = pool.Exec(r.Context(), `
			INSERT INTO product_tire_details (product_id, tire_brand, tire_type, tread_size, height_size, store_billing)
			VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''), $6)
			ON CONFLICT (product_id) DO UPDATE SET
				tire_brand = COALESCE(NULLIF(EXCLUDED.tire_brand,''), product_tire_details.tire_brand),
				tire_type = COALESCE(NULLIF(EXCLUDED.tire_type,''), product_tire_details.tire_type),
				tread_size = COALESCE(NULLIF(EXCLUDED.tread_size,''), product_tire_details.tread_size),
				height_size = COALESCE(NULLIF(EXCLUDED.height_size,''), product_tire_details.height_size),
				store_billing = EXCLUDED.store_billing`,
			id, pick(body, "merekBan", "tire_brand"), pick(body, "typeBan", "tire_type"),
			pick(body, "ukuranTapak", "tread_size"), pick(body, "ukuranTinggi", "height_size"),
			asFloat(firstAny(body, "hargaTagihanToko", "store_billing")))
	} else if kind != "" {
		_, _ = pool.Exec(r.Context(), `
			INSERT INTO product_wheel_details (product_id, brand, wheel_type, wide, hole, et, colour, nobes, item_code)
			VALUES ($1::uuid, NULLIF($2,''), NULLIF($3,''), NULLIF($4,''), NULLIF($5,''), NULLIF($6,''), NULLIF($7,''), NULLIF($8,''), NULLIF($9,''))
			ON CONFLICT (product_id) DO UPDATE SET
				brand = COALESCE(NULLIF(EXCLUDED.brand,''), product_wheel_details.brand),
				wheel_type = COALESCE(NULLIF(EXCLUDED.wheel_type,''), product_wheel_details.wheel_type),
				wide = COALESCE(NULLIF(EXCLUDED.wide,''), product_wheel_details.wide),
				hole = COALESCE(NULLIF(EXCLUDED.hole,''), product_wheel_details.hole),
				et = COALESCE(NULLIF(EXCLUDED.et,''), product_wheel_details.et),
				colour = COALESCE(NULLIF(EXCLUDED.colour,''), product_wheel_details.colour),
				nobes = COALESCE(NULLIF(EXCLUDED.nobes,''), product_wheel_details.nobes),
				item_code = COALESCE(NULLIF(EXCLUDED.item_code,''), product_wheel_details.item_code)`,
			id, pick(body, "merekProduk", "brand"), pick(body, "typeVelg", "wheel_type"),
			asString(body["wide"]), asString(body["hole"]), asString(body["et"]), asString(body["colour"]),
			asString(body["nobes"]), pick(body, "kodeBarang", "item_code"))
	}
	// Sama seperti handleCreateProduct: bila frontend tidak mengirim store_id,
	// pakai toko milik user yang sedang login supaya stok tetap tersimpan.
	claimStoreID := ""
	if claim != nil {
		claimStoreID = claim.StoreID
	}
	storeID := resolveStockStore(r.Context(), pool, asString(body["store_id"]), claimStoreID, tenantFor(claim, body))
	if storeID != "" && hasAny(body, "stok", "qty") {
		_, _ = pool.Exec(r.Context(), `
			INSERT INTO inventory_stocks (tenant_id, store_id, product_id, qty)
			VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::uuid, $4)
			ON CONFLICT (store_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = now()`,
			tenantFor(claim, body), storeID, id, asInt(firstAny(body, "stok", "qty")))
	}
	var full []byte
	_ = pool.QueryRow(r.Context(), `SELECT row_to_json(t) FROM (SELECT p.*,
		(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id) AS tire_details,
		(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id) AS wheel_details,
		(SELECT COALESCE(json_agg(row_to_json(inv)), '[]'::json) FROM inventory_stocks inv WHERE inv.product_id = p.id) AS stocks
		FROM products p WHERE p.id = $1::uuid) t`, id).Scan(&full)
	scope := firstNonEmpty(pick(body, "branch_scope", "branchScope"), r.URL.Query().Get("branch_scope"))
	targets := branchScopeTargets(r.Context(), pool, scope, storeID, tenantFor(claim, body))
	h.syncMasterWrite(r, "products", id, false, nil, targets...)
	h.broadcast("products.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(full)})
}

func (h *Handler) handleDeleteProduct(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	children := collectMasterChildren(r.Context(), pool, "products", id)
	claim, _ := claims(r)
	tenantID := ""
	if claim != nil {
		tenantID = claim.TenantID
	}
	targets := branchScopeTargets(r.Context(), pool, r.URL.Query().Get("branch_scope"), "", tenantID)
	tag, err := pool.Exec(r.Context(), `DELETE FROM products WHERE id = $1::uuid`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Produk tidak ditemukan.")
		return
	}
	h.syncMasterWrite(r, "products", id, true, children, targets...)
	h.broadcast("products.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) mountLibraryCars(r chi.Router) {
	r.Route("/library-cars", func(r chi.Router) {
		r.Get("/", h.handleListLibraryCars)
		r.Post("/", h.handleCreateLibraryCar)
		r.Get("/{id}", h.handleGetLibraryCar)
		r.Put("/{id}", h.handleUpdateLibraryCar)
		r.Delete("/{id}", h.handleDeleteLibraryCar)
	})
}

func (h *Handler) handleListLibraryCars(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
		SELECT c.*, COALESCE((
			SELECT json_agg(row_to_json(s)) FROM library_car_sizes s WHERE s.car_id = c.id
		), '[]'::json) AS sizes
		FROM library_cars c ORDER BY c.brand ASC, c.model ASC
	) t`
	if err := pool.QueryRow(r.Context(), sql).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleGetLibraryCar(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	var raw []byte
	sql := `SELECT row_to_json(t) FROM (
		SELECT c.*, COALESCE((SELECT json_agg(row_to_json(s)) FROM library_car_sizes s WHERE s.car_id = c.id), '[]'::json) AS sizes
		FROM library_cars c WHERE c.id = $1::uuid
	) t`
	if err := pool.QueryRow(r.Context(), sql, chi.URLParam(r, "id")).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Mobil tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateLibraryCar(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	var body map[string]any
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	brand := pick(body, "merk", "brand")
	model := pick(body, "type", "model")
	if brand == "" || model == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Merk dan type mobil wajib diisi.")
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	var carID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO library_cars (tenant_id, brand, model, pcd, cb, et)
		VALUES (NULLIF($1,'')::uuid, $2, $3, NULLIF($4,''), NULLIF($5,''), NULLIF($6,''))
		RETURNING id`, tenantFor(claim, body), brand, model, asString(body["pcd"]), asString(body["cb"]), asString(body["et"])).Scan(&carID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if size := pick(body, "sizeBan", "size_ban"); size != "" {
		_, _ = tx.Exec(r.Context(), `INSERT INTO library_car_sizes (car_id, kind, size) VALUES ($1::uuid, 'tire', $2)`, carID, size)
	}
	if size := pick(body, "sizeVelg", "size_velg"); size != "" {
		_, _ = tx.Exec(r.Context(), `INSERT INTO library_car_sizes (car_id, kind, size) VALUES ($1::uuid, 'wheel', $2)`, carID, size)
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.syncMasterWrite(r, "library_cars", carID, false, nil)
	h.broadcast("library-cars.created", map[string]string{"id": carID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": carID})
}

func (h *Handler) handleUpdateLibraryCar(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var body map[string]any
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	args := []any{id}
	set := []string{}
	for _, item := range []struct {
		column string
		keys   []string
	}{{"brand", []string{"merk", "brand"}}, {"model", []string{"type", "model"}}, {"pcd", []string{"pcd"}}, {"cb", []string{"cb"}}, {"et", []string{"et"}}} {
		if value := pick(body, item.keys...); value != "" {
			args = append(args, value)
			set = append(set, item.column+" = $"+itoa(len(args)))
		}
	}
	if len(set) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	set = append(set, "updated_at = now()")
	if _, err := pool.Exec(r.Context(), `UPDATE library_cars SET `+strings.Join(set, ", ")+` WHERE id = $1::uuid`, args...); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if size := pick(body, "sizeBan", "size_ban"); size != "" {
		_, _ = pool.Exec(r.Context(), `INSERT INTO library_car_sizes (car_id, kind, size) VALUES ($1::uuid, 'tire', $2)`, id, size)
	}
	if size := pick(body, "sizeVelg", "size_velg"); size != "" {
		_, _ = pool.Exec(r.Context(), `INSERT INTO library_car_sizes (car_id, kind, size) VALUES ($1::uuid, 'wheel', $2)`, id, size)
	}
	h.syncMasterWrite(r, "library_cars", id, false, nil)
	h.broadcast("library-cars.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleDeleteLibraryCar(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	children := collectMasterChildren(r.Context(), pool, "library_cars", id)
	tag, err := pool.Exec(r.Context(), `DELETE FROM library_cars WHERE id = $1::uuid`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Mobil tidak ditemukan.")
		return
	}
	h.syncMasterWrite(r, "library_cars", id, true, children)
	h.broadcast("library-cars.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// resolveStockStore menentukan toko pemilik stok produk dengan urutan:
// store_id dari frontend -> toko milik user yang login -> toko pertama milik tenant.
// Akun pusat (Administrator/Owner) sering tidak punya store_id, sehingga tanpa
// fallback terakhir stok tidak pernah tersimpan dan selalu terbaca 0.
func resolveStockStore(ctx context.Context, pool *pgxpool.Pool, bodyStoreID, claimStoreID, tenantID string) string {
	if id := strings.TrimSpace(bodyStoreID); id != "" {
		return id
	}
	if id := strings.TrimSpace(claimStoreID); id != "" {
		return id
	}
	if strings.TrimSpace(tenantID) == "" {
		return ""
	}
	var id string
	err := pool.QueryRow(ctx, `SELECT id FROM stores WHERE tenant_id = $1::uuid ORDER BY created_at ASC LIMIT 1`, tenantID).Scan(&id)
	if err != nil {
		return ""
	}
	return id
}

func branchScopeTargets(ctx context.Context, pool *pgxpool.Pool, scope, storeID, tenantID string) []uuid.UUID {
	scope = strings.TrimSpace(scope)
	if scope == "" {
		return nil
	}

	resolved := strings.TrimSpace(storeID)
	if _, err := uuid.Parse(resolved); err != nil {
		resolved = ""
	}
	if resolved == "" {
		args := []any{scope}
		query := `SELECT id FROM stores WHERE lower(name) = lower($1)`
		if strings.TrimSpace(tenantID) != "" {
			query += ` AND tenant_id = $2::uuid`
			args = append(args, tenantID)
		}
		query += ` ORDER BY created_at ASC LIMIT 1`
		if err := pool.QueryRow(ctx, query, args...).Scan(&resolved); err != nil {
			return nil
		}
	}

	id, err := uuid.Parse(resolved)
	if err != nil {
		return nil
	}
	return []uuid.UUID{id}
}

func resolveSupplier(ctx context.Context, pool *pgxpool.Pool, value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	var id string
	err := pool.QueryRow(ctx, `SELECT id FROM suppliers WHERE id::text = $1 OR lower(name) = lower($1) LIMIT 1`, value).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}

func pick(body map[string]any, keys ...string) string {
	return asString(firstAny(body, keys...))
}

func firstAny(body map[string]any, keys ...string) any {
	for _, key := range keys {
		if value, ok := body[key]; ok && value != nil {
			return value
		}
	}
	return nil
}

func hasAny(body map[string]any, keys ...string) bool {
	for _, key := range keys {
		if _, ok := body[key]; ok {
			return true
		}
	}
	return false
}
