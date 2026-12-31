package api

// Baca, ubah, dan hapus sellout.
//
// Sellout dipakai bersama oleh halaman Sellout, Halaman Kerja, Mekanik, dan
// Daily Ops. Semuanya membaca tabel `sellouts`, jadi cukup satu kali hapus di
// sini untuk menghilangkannya dari semua halaman.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"wheelskopi-backend/internal/auth"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var errSelloutInvoiced = errors.New("sellout sudah jadi invoice")

// handleListSellouts mengirim data lengkap (item, nama, HP, store, metode bayar)
// supaya isi tabel tidak kosong setelah halaman di-refresh.
func (h *Handler) handleListSellouts(w http.ResponseWriter, r *http.Request) {
	h.listWithJoins(w, r, `
		SELECT so.*,
			sec.store_id,
			st.store_name AS store_name,
			c.name AS customer_name,
			c.phone AS customer_phone,
			p.name AS payment_name,
			COALESCE((SELECT json_agg(row_to_json(i)) FROM sellout_items i WHERE i.sellout_id = so.id), '[]'::json) AS items,
			COALESCE((SELECT json_agg(row_to_json(s)) FROM sellout_services s WHERE s.sellout_id = so.id), '[]'::json) AS services
		FROM sellouts so
		LEFT JOIN sellout_sections sec ON sec.id = so.section_id
		LEFT JOIN stores st ON st.id = sec.store_id
		LEFT JOIN customers c ON c.id = sec.customer_id
		LEFT JOIN payments p ON p.id = sec.payment_id`, "so")
}

/* ------------------------------------------------------------------ */
/*  Database tujuan (cabang + pusat)                                   */
/* ------------------------------------------------------------------ */

// selloutPools menentukan database mana saja yang harus diubah.
//
// Database cabang adalah sumber kebenaran dan disalin ke pusat tiap beberapa
// detik. Kalau admin pusat hanya mengubah/menghapus di database pusat, sinkron
// akan mengembalikan data lama. Karena itu cabang diubah lebih dulu, baru pusat.
func (h *Handler) selloutPools(ctx context.Context, requestPool *pgxpool.Pool, id string) ([]*pgxpool.Pool, error) {
	if h.deps.Branch == nil || h.deps.Branch.Mode() != "database" || h.deps.DB == nil || requestPool != h.deps.DB.Pool() {
		// Request sudah diarahkan ke database cabang (atau tidak ada cabang).
		// Salinan di pusat dibereskan oleh sinkron cabang.
		return []*pgxpool.Pool{requestPool}, nil
	}

	var storeID string
	err := requestPool.QueryRow(ctx, `
		SELECT COALESCE(sec.store_id::text, '')
		FROM sellouts so JOIN sellout_sections sec ON sec.id = so.section_id
		WHERE so.id = $1::uuid`, id).Scan(&storeID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && storeID == "") {
		return []*pgxpool.Pool{requestPool}, nil
	}
	if err != nil {
		return nil, err
	}

	parsed, err := uuid.Parse(storeID)
	if err != nil {
		return nil, err
	}
	branchPool, routed, err := h.deps.Branch.Pool(ctx, parsed)
	if err != nil {
		return nil, fmt.Errorf("database cabang tidak bisa dihubungi: %w", err)
	}
	if !routed || branchPool == nil || branchPool == requestPool {
		return []*pgxpool.Pool{requestPool}, nil
	}

	return []*pgxpool.Pool{branchPool, requestPool}, nil
}

/* ------------------------------------------------------------------ */
/*  Data lama                                                          */
/* ------------------------------------------------------------------ */

type selloutLine struct {
	ID        string
	ProductID string
	Name      string
	Qty       int
	Price     float64
	Kind      string
	Note      string
	PayKind   string
	PayMethod string

	MechanicID   string
	MechanicName string
	MechanicSent bool
}

type selloutState struct {
	SectionID string
	StoreID   string
	TenantID  string
	Number    string
	Status    string
}

// lockSellout mengunci baris sellout agar stok tidak dikembalikan dua kali.
func lockSellout(ctx context.Context, tx pgx.Tx, id string, claim *auth.Claims) (selloutState, error) {
	var s selloutState
	err := tx.QueryRow(ctx, `
		SELECT so.section_id::text, COALESCE(sec.store_id::text, ''), COALESCE(so.tenant_id::text, ''), so.number, so.status
		FROM sellouts so JOIN sellout_sections sec ON sec.id = so.section_id
		WHERE so.id = $1::uuid
		FOR UPDATE OF so`, id).Scan(&s.SectionID, &s.StoreID, &s.TenantID, &s.Number, &s.Status)
	if err != nil {
		return s, err
	}
	// User cabang hanya boleh menyentuh data tenant-nya sendiri.
	if claim != nil && claim.TenantID != "" && !isCentralRole(claim.Role) && s.TenantID != claim.TenantID {
		return s, pgx.ErrNoRows
	}

	return s, nil
}

func selloutLines(ctx context.Context, tx pgx.Tx, id string) ([]selloutLine, error) {
	rows, err := tx.Query(ctx, `
		SELECT id::text, COALESCE(product_id::text, ''), name, qty, price::float8, item_kind, COALESCE(note, ''),
			COALESCE(payment_kind, ''), COALESCE(payment_method, '')
		FROM sellout_items WHERE sellout_id = $1::uuid`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []selloutLine{}
	for rows.Next() {
		var l selloutLine
		if err := rows.Scan(&l.ID, &l.ProductID, &l.Name, &l.Qty, &l.Price, &l.Kind, &l.Note, &l.PayKind, &l.PayMethod); err != nil {
			return nil, err
		}
		out = append(out, l)
	}

	return out, rows.Err()
}

// restoreSelloutLines mengembalikan stok barang (jasa tidak punya stok).
func restoreSelloutLines(ctx context.Context, tx pgx.Tx, s selloutState, lines []selloutLine, userID, notes string) error {
	for _, l := range lines {
		if s.StoreID == "" || l.ProductID == "" || l.Kind == "jasa" || l.Qty <= 0 {
			continue
		}
		// Kembalikan ke toko tempat stok tadi diambil.
		storeID := stockSourceStore(ctx, tx, s.Number, l.ProductID, s.StoreID)
		after, err := applyStockDelta(ctx, tx, s.TenantID, storeID, l.ProductID, l.Qty, -l.Qty)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE products
			SET meta = jsonb_set(meta, '{stok}', to_jsonb($2::int), true), updated_at = now()
			WHERE id = $1::uuid AND meta IS NOT NULL`, l.ProductID, after); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO stock_movements (tenant_id, store_id, product_id, type, qty, qty_before, qty_after, reference, user_id, notes)
			VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::uuid, 'Masuk', $4, $5, $6, $7, NULLIF($8,'')::uuid, $9)`,
			s.TenantID, storeID, l.ProductID, l.Qty, after-l.Qty, after, s.Number, userID, notes); err != nil {
			return err
		}
	}

	return nil
}

/* ------------------------------------------------------------------ */
/*  Hapus                                                              */
/* ------------------------------------------------------------------ */

func (h *Handler) handleDeleteSellout(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Sellout tidak ditemukan.")
		return
	}

	pools, err := h.selloutPools(r.Context(), pool, id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}

	if !h.selloutDeletable(w, r, pools[0], id) {
		return
	}
	var before frozenInfo
	if isAdministrator(claim.Role) {
		before, _ = h.frozenState(r.Context(), claim, pools[0], id)
	}

	if err := ensureSelloutFinance(r.Context(), pools...); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	// Administrator boleh mengoreksi hari Finance Store yang sudah ditutup.
	ctx := r.Context()
	if isAdministrator(claim.Role) {
		ctx = context.WithValue(ctx, adminOverrideKey{}, true)
	}

	deleted := false
	for _, target := range pools {
		// User request belum tentu terdaftar di database cabang lain (foreign key).
		userID := claim.UserID
		if target != pool {
			userID = ""
		}
		found, err := deleteSelloutIn(ctx, target, id, claim, userID)
		if errors.Is(err, errDayClosed) {
			writeError(w, http.StatusConflict, "day_closed", err.Error())
			return
		}
		if errors.Is(err, errSelloutInvoiced) {
			writeError(w, http.StatusConflict, "already_invoiced", "Sellout sudah jadi invoice dan tidak bisa dihapus.")
			return
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
		deleted = deleted || found
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "not_found", "Sellout tidak ditemukan.")
		return
	}

	h.refreshClosedDay(r.Context(), before.storeID, before.date)
	h.broadcast("transactions.sellout.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func deleteSelloutIn(ctx context.Context, pool *pgxpool.Pool, id string, claim *auth.Claims, userID string) (bool, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)

	state, err := lockSellout(ctx, tx, id, claim)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if state.Status == "Sudah Invoice" && !isAdministrator(claim.Role) {
		return false, errSelloutInvoiced
	}
	lines, err := selloutLines(ctx, tx, id)
	if err != nil {
		return false, err
	}
	if err := restoreSelloutLines(ctx, tx, state, lines, userID, "Sellout dihapus"); err != nil {
		return false, err
	}
	money, err := loadSelloutMoney(ctx, tx, id)
	if err != nil {
		return false, err
	}
	if money.Posted != nil {
		if err := applySalesFinance(ctx, tx, money, -*money.Posted, &selloutDay{}); err != nil {
			return false, err
		}
	}
	// Menghapus section ikut menghapus sellout dan itemnya (ON DELETE CASCADE).
	if _, err := tx.Exec(ctx, `DELETE FROM sellout_sections WHERE id = $1::uuid`, state.SectionID); err != nil {
		return false, err
	}

	return true, tx.Commit(ctx)
}

/* ------------------------------------------------------------------ */
/*  Ubah                                                               */
/* ------------------------------------------------------------------ */

type selloutUpdate struct {
	body       map[string]any
	lines      []selloutLine // kosong = item tidak diubah
	customerID string        // id untuk customer baru, sama di semua database
	checkStock bool          // tolak bila stok kurang
	manual     bool          // input manual tanpa item (khusus Administrator)
	finance    *selloutDay   // id baris Finance Store baru, sama di semua database
}

func (h *Handler) handleUpdateSellout(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 4<<20)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Sellout tidak ditemukan.")
		return
	}

	// Id item dibuat di sini supaya sama persis di database cabang dan pusat.
	update := selloutUpdate{body: body, customerID: uuid.NewString(), finance: &selloutDay{}, manual: isAdministrator(claim.Role) && asBool(body["manual"])}
	for _, item := range itemsFrom(body, "items", "barang") {
		qty := int(asInt(firstAny(item, "qty", "quantity")))
		if qty <= 0 {
			qty = 1
		}
		productID := asString(item["product_id"])
		if !looksLikeUUID(productID) {
			productID = ""
		}
		update.lines = append(update.lines, selloutLine{
			ID:        uuid.NewString(),
			ProductID: productID,
			Name:      firstNonEmpty(pick(item, "name", "namaBarang"), "Item"),
			Qty:       qty,
			Price:     asFloat(firstAny(item, "price", "harga")),
			Kind:      firstNonEmpty(asString(item["item_kind"]), "barang"),
			Note:      asString(item["note"]),
			PayKind:   asString(item["payment_kind"]),
			PayMethod: asString(item["payment_method"]),

			MechanicID:   asString(item["mechanic_id"]),
			MechanicName: asString(item["mechanic_name"]),
			MechanicSent: hasAny(item, "mechanic_id"),
		})
	}

	pools, err := h.selloutPools(r.Context(), pool, id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}

	if !h.restrictFrozenUpdate(w, r, pools[0], id, &update) {
		return
	}

	var before frozenInfo
	if isAdministrator(claim.Role) {
		before, _ = h.frozenState(r.Context(), claim, pools[0], id)
	}

	check, err := pools[0].Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer check.Rollback(r.Context())
	for _, line := range update.lines {
		if line.Kind == "jasa" {
			continue
		}
		productID, err := belowCost(r.Context(), check, id, line.ProductID, line.Name, line.Price)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if productID != "" && !priceGranted(claim.UserID, productID, line.Price) {
			writeError(w, http.StatusForbidden, "below_cost", line.Name+": di bawah modal toko, perlu persetujuan Supervisor.")
			return
		}
	}

	if err := ensureSelloutFinance(r.Context(), pools...); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	ctx := r.Context()
	if isAdministrator(claim.Role) {
		ctx = context.WithValue(ctx, adminOverrideKey{}, true)
	}

	updated := false
	for index, target := range pools {
		userID := claim.UserID
		if target != pool {
			userID = ""
		}
		// Stok hanya divalidasi di database sumber (yang pertama). Salinan pusat
		// mengikuti, supaya tidak gagal di tengah jalan.
		update.checkStock = index == 0
		found, err := updateSelloutIn(ctx, target, id, claim, userID, update)
		if errors.Is(err, errDayClosed) {
			writeError(w, http.StatusConflict, "day_closed", err.Error())
			return
		}
		var shortage *stockError
		if errors.As(err, &shortage) {
			writeStockError(w, err)
			return
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
		updated = updated || found
	}
	if !updated {
		writeError(w, http.StatusNotFound, "not_found", "Sellout tidak ditemukan.")
		return
	}

	h.refreshClosedDay(r.Context(), before.storeID, before.date)
	newStore := firstNonEmpty(asString(body["store_id"]), before.storeID)
	newDate := firstNonEmpty(asString(body["sellout_date"]), before.date)
	if before.storeID != "" && (newStore != before.storeID || newDate != before.date) {
		h.refreshClosedDay(r.Context(), newStore, newDate)
	}
	h.broadcast("transactions.sellout.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// sameLines membandingkan item tanpa melihat id dan urutan.
func sameLines(a, b []selloutLine) bool {
	keys := func(lines []selloutLine) string {
		out := make([]string, 0, len(lines))
		for _, l := range lines {
			out = append(out, fmt.Sprintf("%s|%s|%d|%.2f|%s|%s", l.ProductID, l.Name, l.Qty, l.Price, l.Kind, l.Note))
		}
		sort.Strings(out)

		return strings.Join(out, "\n")
	}

	return keys(a) == keys(b)
}

func updateSelloutIn(ctx context.Context, pool *pgxpool.Pool, id string, claim *auth.Claims, userID string, u selloutUpdate) (bool, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)

	state, err := lockSellout(ctx, tx, id, claim)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	oldLines, err := selloutLines(ctx, tx, id)
	if err != nil {
		return false, err
	}
	before, err := loadSelloutMoney(ctx, tx, id)
	if err != nil {
		return false, err
	}

	body := u.body
	storeID := state.StoreID
	if raw := asString(body["store_id"]); looksLikeUUID(raw) {
		storeID = raw
	}

	args := []any{id}
	set := []string{"updated_at = now()"}
	add := func(column, cast string, value any) {
		args = append(args, value)
		set = append(set, column+" = "+strings.Replace(cast, "?", "$"+itoa(len(args)), 1))
	}
	for _, column := range []string{"description", "work_description", "car_text", "license_plate", "unit_text", "payment_kind"} {
		if hasAny(body, column) {
			add(column, "NULLIF(?,'')", asString(body[column]))
		}
	}
	for _, column := range []string{"status", "mechanic_status"} {
		if value := asString(body[column]); value != "" {
			if column == "status" {
				value = selloutStatus(value)
			}
			add(column, "?", value)
		}
	}
	if value := asString(body["sellout_date"]); value != "" {
		add("sellout_date", "?::date", value)
	}
	for _, column := range []string{"discount_amount", "debit_amount", "kredit_amount"} {
		if hasAny(body, column) {
			add(column, "?::numeric", asFloat(body[column]))
		}
	}
	if hasAny(body, "is_validated") {
		add("is_validated", "?::boolean", asBool(body["is_validated"]))
	}

	// Item hanya ditulis ulang bila benar-benar berubah, supaya Approve tidak
	// menggerakkan stok.
	itemsChanged := len(u.lines) > 0 && (!sameLines(oldLines, u.lines) || storeID != state.StoreID)
	if itemsChanged {
		if err := restoreSelloutLines(ctx, tx, state, oldLines, userID, "Koreksi edit sellout"); err != nil {
			return false, err
		}
		// Simpan modal lama supaya edit bon tidak mengubah untung.
		var oldCosts []byte
		if err := tx.QueryRow(ctx, `SELECT COALESCE(json_object_agg(product_id, unit_cost), '{}'::json)
			FROM sellout_items WHERE sellout_id = $1::uuid AND product_id IS NOT NULL`, id).Scan(&oldCosts); err != nil {
			return false, err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sellout_items WHERE sellout_id = $1::uuid`, id); err != nil {
			return false, err
		}
		subtotal := 0.0
		for _, l := range u.lines {
			lineTotal := l.Price * float64(l.Qty)
			subtotal += lineTotal
			if _, err := tx.Exec(ctx, `
				INSERT INTO sellout_items (id, sellout_id, product_id, name, qty, price, discount, subtotal, item_kind, note, unit_cost, payment_kind, payment_method)
				VALUES ($1::uuid, $2::uuid, NULLIF($3,'')::uuid, $4, $5, $6, 0, $7, $8, NULLIF($9,''), ($10::jsonb ->> $3)::numeric, NULLIF($11,''), NULLIF($12,''))`,
				l.ID, id, l.ProductID, l.Name, l.Qty, l.Price, lineTotal, l.Kind, l.Note, string(oldCosts), l.PayKind, l.PayMethod); err != nil {
				return false, err
			}
			if l.ProductID != "" && l.Kind != "jasa" {
				var err error
				if u.checkStock {
					err = sellStock(ctx, tx, state.TenantID, storeID, l.ProductID, l.Qty, state.Number, userID, "Penjualan sellout (edit)")
				} else {
					err = adjustStock(ctx, tx, state.TenantID, storeID, l.ProductID, -l.Qty, state.Number, userID, "Penjualan sellout (edit)", true)
				}
				if err != nil {
					return false, err
				}
			}
		}
		add("subtotal", "?::numeric", subtotal)
		add("total", "?::numeric", max(subtotal-asFloat(body["discount_amount"]), 0))
	}
	// Hanya cara bayar yang berganti: perbarui tanpa menggerakkan stok.
	if !itemsChanged {
		used := make([]bool, len(oldLines))
		for _, l := range u.lines {
			for i, old := range oldLines {
				if used[i] || !sameLines([]selloutLine{old}, []selloutLine{l}) {
					continue
				}
				used[i] = true
				if l.PayKind != "" {
					if _, err := tx.Exec(ctx, `UPDATE sellout_items SET payment_kind = $2, payment_method = NULLIF($3,'') WHERE id = $1::uuid`,
						old.ID, l.PayKind, l.PayMethod); err != nil {
						return false, err
					}
				}
				break
			}
		}
	}
	// Sellout manual tanpa item: total mengikuti angka yang diketik.
	if u.manual && len(u.lines) == 0 && len(oldLines) == 0 && hasAny(body, "total") {
		total := max(asFloat(body["total"]), 0)
		add("total", "?::numeric", total)
		add("subtotal", "?::numeric", total+asFloat(body["discount_amount"]))
	}
	// Mekanik ditulis terpisah, sehingga ganti mekanik tidak menggerakkan stok.
	if len(u.lines) > 0 {
		mechanics := []mechanicLine{}
		for _, l := range u.lines {
			if l.Kind == "jasa" && l.MechanicSent {
				mechanics = append(mechanics, mechanicLine{name: l.Name, qty: l.Qty, price: l.Price, id: l.MechanicID, mechanic: l.MechanicName})
			}
		}
		if err := assignMechanics(ctx, tx, id, mechanics); err != nil {
			return false, err
		}
	}

	if _, err := tx.Exec(ctx, `UPDATE sellouts SET `+strings.Join(set, ", ")+` WHERE id = $1::uuid`, args...); err != nil {
		return false, err
	}

	customerID, err := selloutCustomer(ctx, tx, state.TenantID, u)
	if err != nil {
		return false, err
	}
	paymentID, err := paymentIDByName(ctx, tx, asString(body["payment_method"]))
	if err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE sellout_sections SET
			store_id = COALESCE(NULLIF($2,'')::uuid, store_id),
			customer_id = COALESCE(NULLIF($3,'')::uuid, customer_id),
			payment_id = CASE WHEN $5 THEN NULL ELSE COALESCE(NULLIF($4,'')::uuid, payment_id) END
		WHERE id = $1::uuid`, state.SectionID, storeID, customerID, paymentID, asString(body["payment_kind"]) == "campur"); err != nil {
		return false, err
	}

	// Masuk Finance Store saat pertama jadi invoice, atau diminta dikirim ulang.
	invoiced := asString(body["status"]) == "Sudah Invoice"
	issue := invoiced && (before.Status != "Sudah Invoice" || asBool(body["post_finance"]))
	if err := syncSelloutFinance(ctx, tx, id, before, issue, u.finance); err != nil {
		return false, err
	}

	return true, tx.Commit(ctx)
}

// selloutCustomer mencari customer berdasarkan nama (dan HP), membuat baru bila
// belum ada.
func selloutCustomer(ctx context.Context, tx pgx.Tx, tenantID string, u selloutUpdate) (string, error) {
	name := strings.TrimSpace(asString(u.body["customer_name"]))
	if name == "" {
		return "", nil
	}
	phone := strings.TrimSpace(asString(u.body["customer_phone"]))
	var id string
	err := tx.QueryRow(ctx, `
		SELECT id::text FROM customers WHERE lower(name) = lower($1)
		ORDER BY (COALESCE(phone,'') = $2) DESC, created_at LIMIT 1`, name, phone).Scan(&id)
	if err == nil {
		if phone != "" {
			_, err = tx.Exec(ctx, `UPDATE customers SET phone = $2, updated_at = now() WHERE id = $1::uuid AND phone IS DISTINCT FROM $2`, id, phone)
		}

		return id, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	err = tx.QueryRow(ctx, `
		INSERT INTO customers (id, tenant_id, name, phone, status)
		VALUES ($1::uuid, NULLIF($2,'')::uuid, $3, NULLIF($4,''), 'Aktif')
		RETURNING id::text`, u.customerID, tenantID, name, phone).Scan(&id)

	return id, err
}

// paymentIDByName mengubah nama metode bayar menjadi id master payments.
func paymentIDByName(ctx context.Context, tx pgx.Tx, name string) (string, error) {
	if strings.TrimSpace(name) == "" {
		return "", nil
	}
	var id string
	err := tx.QueryRow(ctx, `SELECT id::text FROM payments WHERE lower(name) = lower($1) LIMIT 1`, name).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}

	return id, err
}

/* ------------------------------------------------------------------ */
/*  Tutup buku                                                         */
/* ------------------------------------------------------------------ */

type frozenInfo struct {
	storeID, date, status, mechanic string
	closed, backoffice              bool
}

// frozenState: sellout beku bila bukunya sudah ditutup, atau yang mengubah
// adalah divisi Backoffice (mereka hanya boleh menandai invoice).
func (h *Handler) frozenState(ctx context.Context, claim *auth.Claims, pool *pgxpool.Pool, id string) (frozenInfo, error) {
	var f frozenInfo
	err := pool.QueryRow(ctx, `
		SELECT COALESCE(sec.store_id::text,''), so.sellout_date::text, so.status, COALESCE(so.mechanic_status,'')
		FROM sellouts so JOIN sellout_sections sec ON sec.id = so.section_id
		WHERE so.id = $1::uuid`, id).Scan(&f.storeID, &f.date, &f.status, &f.mechanic)
	if errors.Is(err, pgx.ErrNoRows) {
		return f, nil
	}
	if err != nil {
		return f, err
	}
	// Administrator tidak terikat tutup buku.
	if isAdministrator(claim.Role) {
		return f, nil
	}
	if !isCentralRole(claim.Role) {
		user, err := h.actorOf(ctx, claim.UserID)
		if err != nil {
			return f, err
		}
		f.backoffice = user.Division == divisionBackoffice
	}
	f.closed, err = h.isClosed(ctx, f.storeID, f.date)

	return f, err
}

func (h *Handler) selloutDeletable(w http.ResponseWriter, r *http.Request, pool *pgxpool.Pool, id string) bool {
	claim, _ := claims(r)
	f, err := h.frozenState(r.Context(), claim, pool, id)
	switch {
	case err != nil:
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
	case f.backoffice:
		writeError(w, http.StatusForbidden, "forbidden", "Backoffice tidak bisa menghapus sellout Penjualan.")
	case f.closed:
		writeError(w, http.StatusConflict, "book_closed", "Buku tanggal ini sudah ditutup.")
	default:
		return true
	}

	return false
}

// restrictFrozenUpdate: pada sellout beku hanya status invoice (dan status
// mekanik) yang boleh berubah. Juga menolak pindah ke tanggal yang sudah ditutup.
func (h *Handler) restrictFrozenUpdate(w http.ResponseWriter, r *http.Request, pool *pgxpool.Pool, id string, u *selloutUpdate) bool {
	claim, _ := claims(r)
	if isAdministrator(claim.Role) {
		return true
	}
	f, err := h.frozenState(r.Context(), claim, pool, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return false
	}
	if !f.closed && !f.backoffice {
		date := firstNonEmpty(asString(u.body["sellout_date"]), f.date)
		store := firstNonEmpty(asString(u.body["store_id"]), f.storeID)
		if date == f.date && store == f.storeID {
			return true
		}
		closed, err := h.isClosed(r.Context(), store, date)
		if err != nil {
			writeError(w, http.StatusBadRequest, "validation_error", "Tanggal atau toko tidak valid.")
			return false
		}
		if closed {
			writeError(w, http.StatusConflict, "book_closed", "Tanggal tujuan sudah tutup buku.")
			return false
		}
		return true
	}

	status := asString(u.body["status"])
	mechanic := asString(u.body["mechanic_status"])
	switch {
	case status == "Sudah Invoice" && f.status != "Sudah Invoice":
		u.body, u.lines = map[string]any{"status": status}, nil
	case !f.backoffice && mechanic != "" && mechanic != f.mechanic:
		u.body, u.lines = map[string]any{"mechanic_status": mechanic}, nil
	default:
		writeError(w, http.StatusConflict, "book_closed", "Sellout ini sudah terkunci (tutup buku / milik Penjualan).")
		return false
	}

	return true
}
