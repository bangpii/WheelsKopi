package api

// Log aktivitas cabang untuk halaman On Going Daily Ops.
//
// Pencatat ini hanya MEMBACA data transaksi (keadaan sebelum dan sesudah) lalu
// menulis ke tabel activity_logs di pusat. Gagal mencatat tidak pernah
// menggagalkan transaksinya.

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/auth"
)

const (
	actionCreate  = "create"
	actionUpdate  = "update"
	actionDelete  = "delete"
	actionVisit   = "visit"
	actionBlocked = "blocked"

	activityPageSize = 60
	activityMaxBody  = 256 << 10
)

type activityModule struct {
	prefix, name, table string
}

// Urutan penting: prefix yang lebih panjang harus lebih dulu.
var activityModules = []activityModule{
	{"/transactions/movements/requests", "Movement", "branch_transfers"},
	{"/transactions/movements", "Movement", ""},
	{"/transactions/sellouts/price-approval", "Persetujuan Harga", ""},
	{"/transactions/sellouts", "Sellout", "sellouts"},
	{"/transactions/purchase-orders", "Purchase Order", "purchase_orders"},
	{"/transactions/receipts", "Receipt", "receipts"},
	{"/transactions/trades", "Tukar Tambah", "trades"},
	{"/mechanic/jobs", "Pekerjaan Mekanik", "sellouts"},
	{"/backoffice-sellouts", "Sellout Backoffice", ""},
	{"/sellout-closings", "Tutup Buku", ""},
	{"/finance-store-days", "Finance Store", "finance_store_days"},
	{"/daily-spends", "Daily Spend", "daily_spends"},
	{"/invoices", "Invoice", "invoices"},
	{"/payroll/employees", "Gaji", "users"},
	{"/payroll/deductions", "Potongan Gaji", "salary_deductions"},
	{"/payroll/attendance", "Absensi", "attendances"},
	{"/products", "Produk", "products"},
	{"/inventory-stocks", "Stok", "inventory_stocks"},
	{"/stock-owners", "Pemilik Stok", ""},
	{"/library-cars", "Library Mobil", "library_cars"},
	{"/suppliers", "Supplier", "suppliers"},
	{"/customers", "Customer", "customers"},
	{"/customer-types", "Tipe Customer", "customer_types"},
	{"/payments", "Metode Bayar", "payments"},
	{"/services", "Service", "services"},
	{"/communities", "Komunitas", "communities"},
	{"/discounts", "Diskon", "discounts"},
	{"/sales-orders", "Sales Order", "sales_orders"},
	{"/spend-categories", "Kategori Pengeluaran", "spend_categories"},
	{"/users", "User", "users"},
	{"/approvals", "Persetujuan", ""},
}

var transferVerbs = map[string]string{
	"approve": "Menyetujui", "reject": "Menolak", "cancel": "Membatalkan", "edit": "Mengubah",
	"arrival": "Mencatat barang sampai", "pay": "Membayar", "unpay": "Membatalkan bayar",
	"post-spend": "Mencatat Daily Spend",
}

type activityTarget struct {
	module     activityModule
	id, action string
	verb       string
}

func targetOf(method, path string) (activityTarget, bool) {
	path = strings.TrimSuffix(strings.TrimPrefix(path, "/api/v1"), "/")
	for _, module := range activityModules {
		rest, found := strings.CutPrefix(path, module.prefix)
		if !found || (rest != "" && !strings.HasPrefix(rest, "/")) {
			continue
		}
		t := activityTarget{module: module, action: actionUpdate, verb: "Mengubah"}
		parts := strings.Split(strings.Trim(rest, "/"), "/")
		if looksLikeUUID(parts[0]) {
			t.id = parts[0]
		}
		sub := ""
		if len(parts) > 1 {
			sub = parts[len(parts)-1]
		}
		switch {
		case method == http.MethodDelete:
			t.action, t.verb = actionDelete, "Menghapus"
		case method == http.MethodPost && rest == "":
			t.action, t.verb = actionCreate, "Menambah"
		case module.table == "branch_transfers" && transferVerbs[sub] != "":
			t.verb = transferVerbs[sub]
		case sub == "close":
			t.verb = "Menutup"
		case sub == "reveal":
			t.verb = "Melihat password"
		case method == http.MethodPost && t.id == "":
			t.action, t.verb = actionCreate, "Memproses"
		}
		return t, true
	}
	return activityTarget{}, false
}

type cappedBuffer struct{ bytes.Buffer }

func (b *cappedBuffer) Write(p []byte) (int, error) {
	if b.Len()+len(p) <= activityMaxBody {
		b.Buffer.Write(p)
	}
	return len(p), nil
}

type change struct {
	Field string `json:"field"`
	From  string `json:"from"`
	To    string `json:"to"`
}

func (h *Handler) activityLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claim, ok := claims(r)
		if !ok || !isWrite(r.Method) || h.deps.DB == nil || h.deps.DB.Pool() == nil {
			next.ServeHTTP(w, r)
			return
		}
		target, ok := targetOf(r.Method, r.URL.Path)
		if !ok {
			next.ServeHTTP(w, r)
			return
		}
		pool := h.db(r.Context())
		if target.module.table == "branch_transfers" {
			pool = h.deps.DB.Pool()
		}
		before := rowSnapshot(r.Context(), pool, target.module.table, target.id)

		response := &cappedBuffer{}
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		ww.Tee(response)
		next.ServeHTTP(ww, r)

		var reply map[string]any
		_ = json.Unmarshal(response.Bytes(), &reply)
		if data, ok := reply["data"].(map[string]any); ok {
			reply = data
		}

		// Request client bisa sudah selesai; pencatatan tetap jalan.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
		defer cancel()

		if ww.Status() >= http.StatusBadRequest {
			if asString(reply["code"]) != "outside_store_network" {
				return
			}
			h.writeActivity(ctx, r, claim, "", actionBlocked, target.module.name,
				"Ditolak: "+target.module.name+" dari luar jaringan toko", "", nil)
			return
		}

		id := target.id
		if id == "" {
			id = asString(reply["id"])
		}
		after := map[string]any(nil)
		if target.action != actionDelete {
			after = rowSnapshot(ctx, pool, target.module.table, id)
		}
		row := after
		if row == nil {
			row = before
		}
		label := firstNonEmpty(rowLabel(row), rowLabel(reply))

		var changes []change
		switch target.action {
		case actionUpdate:
			changes = diffRows(before, after)
		case actionCreate, actionDelete:
			changes = summaryOf(row)
		}

		// Movement: pelaku dari pusat tidak punya toko, pakai cabang pada datanya.
		storeHint := ""
		if target.module.table == "branch_transfers" && row != nil {
			key := "source_store_id"
			if target.action != actionUpdate || target.verb == "Mengubah" || target.verb == "Membatalkan" {
				key = "requester_store_id"
			}
			storeHint = asString(row[key])
		}

		title := strings.TrimSpace(target.verb + " " + target.module.name)
		h.writeActivity(ctx, r, claim, storeHint, target.action, target.module.name, title, label, changes)
	})
}

// writeActivity mencatat hanya aktivitas cabang; toko pusat tidak ikut.
func (h *Handler) writeActivity(ctx context.Context, r *http.Request, claim *auth.Claims, storeHint, action, module, title, ref string, changes []change) {
	storeID := claim.StoreID
	if isCentralRole(claim.Role) {
		storeID = firstNonEmpty(strings.TrimSpace(r.Header.Get("X-Branch-Store")), storeHint)
	}
	if !looksLikeUUID(storeID) {
		return
	}
	if changes == nil {
		changes = []change{}
	}
	tag, err := h.deps.DB.Pool().Exec(ctx, `
		INSERT INTO activity_logs (store_id, store_name, user_id, user_name, role_name, action, module, title, ref, changes, ip)
		SELECT s.id, s.store_name, u.id, COALESCE(u.name, 'Tidak dikenal'), COALESCE(ro.name, $2),
			$4, $5, $6, $7, $8::jsonb, $9
		FROM stores s
		LEFT JOIN users u ON u.id = NULLIF($3,'')::uuid
		LEFT JOIN roles ro ON ro.id = u.role_id
		WHERE s.id = $1::uuid AND lower(trim(s.store_name)) <> 'wheelskopi'`,
		storeID, claim.Role, claim.UserID, action, module, title, ref, jsonValue(changes), clientIP(r))
	if err != nil {
		h.deps.Logger.Warn("catat log aktivitas gagal", "err", err)
		return
	}
	if tag.RowsAffected() > 0 {
		// WebSocket tidak terautentikasi: hanya memberi tahu, tanpa isi log.
		h.broadcast("activity.logged", map[string]string{})
	}
}

// rowSnapshot membaca satu baris sebagai map; nil bila tidak ada atau tidak bisa dibaca.
func rowSnapshot(ctx context.Context, pool *pgxpool.Pool, table, id string) map[string]any {
	if pool == nil || table == "" || !looksLikeUUID(id) {
		return nil
	}
	// Nama tabel hanya berasal dari activityModules.
	var raw []byte
	if err := pool.QueryRow(ctx, `SELECT to_jsonb(t) FROM `+table+` t WHERE t.id = $1::uuid`, id).Scan(&raw); err != nil {
		return nil
	}
	row := map[string]any{}
	if json.Unmarshal(raw, &row) != nil {
		return nil
	}
	if table == "sellouts" {
		for field, child := range map[string]string{"items": "sellout_items", "services": "sellout_services"} {
			var list string
			if err := pool.QueryRow(ctx, `SELECT COALESCE(string_agg(name || ' x' || qty || ' @' || price::bigint, ', ' ORDER BY name, price), '')
				FROM `+child+` WHERE sellout_id = $1::uuid`, id).Scan(&list); err == nil {
				row[field] = list
			}
		}
	}
	return row
}

func rowLabel(row map[string]any) string {
	for _, key := range []string{"number", "name", "store_name", "user_name", "title", "description", "license_plate"} {
		if value := strings.TrimSpace(asString(row[key])); value != "" {
			return clip(value)
		}
	}
	return ""
}

func clip(value string) string {
	if runes := []rune(value); len(runes) > 160 {
		return string(runes[:160]) + "…"
	}
	return value
}

func hiddenField(key string) bool {
	if key == "id" || key == "created_at" || key == "updated_at" || strings.HasSuffix(key, "_id") || strings.HasSuffix(key, "_by") {
		return true
	}
	for _, secret := range []string{"password", "hash", "token", "secret", "pin_", "otp", "photo", "image", "avatar"} {
		if strings.Contains(key, secret) {
			return true
		}
	}
	return key == "pin"
}

// flatten meratakan satu tingkat objek (mis. kolom meta) menjadi teks per field.
func flatten(row map[string]any) map[string]string {
	out := map[string]string{}
	var add func(key string, value any, depth int)
	add = func(key string, value any, depth int) {
		if hiddenField(key) {
			return
		}
		switch typed := value.(type) {
		case map[string]any:
			if depth == 0 {
				for child, v := range typed {
					add(child, v, 1)
				}
			}
		case []any:
			// Daftar rincian cukup ditandai lewat total/jumlahnya.
			out[key] = strconv.Itoa(len(typed)) + " baris"
		case nil:
			out[key] = ""
		case float64:
			out[key] = strconv.FormatFloat(typed, 'f', -1, 64)
		default:
			text := asString(typed)
			if !strings.HasPrefix(text, "data:") && !strings.HasPrefix(text, "http") {
				out[key] = clip(text)
			}
		}
	}
	for key, value := range row {
		add(key, value, 0)
	}
	return out
}

func diffRows(before, after map[string]any) []change {
	if before == nil || after == nil || reflect.DeepEqual(before, after) {
		return nil
	}
	old, now := flatten(before), flatten(after)
	out := []change{}
	for key, value := range now {
		if old[key] != value {
			out = append(out, change{Field: key, From: old[key], To: value})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Field < out[j].Field })
	if len(out) > 15 {
		out = out[:15]
	}
	return out
}

// summaryOf: rincian singkat data yang baru dibuat atau dihapus.
func summaryOf(row map[string]any) []change {
	values := flatten(row)
	out := []change{}
	for _, key := range []string{"name", "items", "services", "total", "amount", "price", "qty", "status", "description", "license_plate"} {
		if values[key] != "" && values[key] != "0" {
			out = append(out, change{Field: key, To: values[key]})
		}
	}
	return out
}

/* ------------------------------ Endpoint ------------------------------ */

// Sengaja di luar rantai "protected": log ada di pusat dan mencatat kunjungan
// tidak boleh memicu sinkron cabang.
func (h *Handler) mountActivityLogs(r chi.Router) {
	user := r.With(h.deps.Auth.RequireAuth)
	user.With(h.requirePermission("daily-ops", "view")).Get("/activity-logs", h.handleListActivity)
	user.Post("/activity-logs/visit", h.handleActivityVisit)
}

func (h *Handler) handleActivityVisit(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	var body struct {
		Path  string `json:"path"`
		Label string `json:"label"`
	}
	if err := decodeBody(w, r, &body, 4<<10); err != nil || !strings.HasPrefix(body.Path, "/") {
		writeError(w, http.StatusBadRequest, "invalid_body", "Data tidak valid.")
		return
	}
	label := clip(firstNonEmpty(strings.TrimSpace(body.Label), body.Path))
	h.writeActivity(r.Context(), r, claim, "", actionVisit, "Navigasi", "Membuka "+label, clip(body.Path), nil)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type activityRow struct {
	ID      int64           `json:"id"`
	At      time.Time       `json:"at"`
	StoreID string          `json:"storeId"`
	Store   string          `json:"store"`
	User    string          `json:"user"`
	Role    string          `json:"role"`
	Action  string          `json:"action"`
	Module  string          `json:"module"`
	Title   string          `json:"title"`
	Ref     string          `json:"ref"`
	Changes json.RawMessage `json:"changes"`
	IP      string          `json:"ip"`
}

// handleListActivity: Administrator/Owner dan staf pusat melihat semua cabang;
// staf cabang hanya cabangnya sendiri.
func (h *Handler) handleListActivity(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	ctx, pool, query := r.Context(), h.deps.DB.Pool(), r.URL.Query()
	fail := func(err error) {
		h.deps.Logger.Error("baca log aktivitas", "err", err)
		writeError(w, http.StatusInternalServerError, "activity_failed", "Gagal memuat log aktivitas.")
	}

	ownStore := ""
	if !isCentralRole(claim.Role) && claim.StoreID != "" {
		var central bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stores WHERE id = $1::uuid AND lower(trim(store_name)) = 'wheelskopi')`,
			claim.StoreID).Scan(&central); err != nil {
			fail(err)
			return
		}
		if !central {
			ownStore = claim.StoreID
		}
	}

	type branchOption struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	branches := []branchOption{}
	storeRows, err := pool.Query(ctx, `SELECT id::text, store_name FROM stores
		WHERE lower(trim(store_name)) <> 'wheelskopi' AND ($1 = '' OR id::text = $1) ORDER BY store_name`, ownStore)
	if err != nil {
		fail(err)
		return
	}
	defer storeRows.Close()
	for storeRows.Next() {
		var b branchOption
		if err := storeRows.Scan(&b.ID, &b.Name); err != nil {
			fail(err)
			return
		}
		branches = append(branches, b)
	}
	if err := storeRows.Err(); err != nil {
		fail(err)
		return
	}

	store := ownStore
	if store == "" {
		if raw := query.Get("store"); looksLikeUUID(raw) {
			store = raw
		}
	}
	args := []any{}
	where := []string{"true"}
	add := func(condition string, value any) {
		args = append(args, value)
		where = append(where, strings.ReplaceAll(condition, "?", "$"+itoa(len(args))))
	}
	if store != "" {
		add("store_id = ?::uuid", store)
	}
	if since, err := time.Parse(time.RFC3339, query.Get("since")); err == nil {
		add("created_at >= ?::timestamptz", since)
	}
	if until, err := time.Parse(time.RFC3339, query.Get("until")); err == nil {
		add("created_at < ?::timestamptz", until)
	}
	if q := strings.TrimSpace(query.Get("q")); q != "" {
		add("(user_name || ' ' || title || ' ' || ref || ' ' || ip || ' ' || changes::text) ILIKE ?", "%"+q+"%")
	}

	// Ringkasan mengikuti filter cabang/tanggal/pencarian, bukan jenis aktivitas.
	counts := map[string]int{}
	countRows, err := pool.Query(ctx, `SELECT action, count(*) FROM activity_logs WHERE `+strings.Join(where, " AND ")+` GROUP BY action`, args...)
	if err != nil {
		fail(err)
		return
	}
	defer countRows.Close()
	for countRows.Next() {
		var action string
		var n int
		if err := countRows.Scan(&action, &n); err != nil {
			fail(err)
			return
		}
		counts[action] = n
	}
	if err := countRows.Err(); err != nil {
		fail(err)
		return
	}

	switch action := query.Get("action"); action {
	case actionCreate, actionUpdate, actionDelete, actionVisit, actionBlocked:
		add("action = ?", action)
	}
	if before, err := strconv.ParseInt(query.Get("before"), 10, 64); err == nil && before > 0 {
		add("id < ?", before)
	}

	rows, err := pool.Query(ctx, `SELECT id, created_at, store_id::text, store_name, user_name, role_name, action, module, title, ref, changes, ip
		FROM activity_logs WHERE `+strings.Join(where, " AND ")+` ORDER BY id DESC LIMIT `+itoa(activityPageSize+1), args...)
	if err != nil {
		fail(err)
		return
	}
	defer rows.Close()
	list := []activityRow{}
	for rows.Next() {
		var a activityRow
		if err := rows.Scan(&a.ID, &a.At, &a.StoreID, &a.Store, &a.User, &a.Role, &a.Action, &a.Module, &a.Title, &a.Ref, &a.Changes, &a.IP); err != nil {
			fail(err)
			return
		}
		list = append(list, a)
	}
	if err := rows.Err(); err != nil {
		fail(err)
		return
	}
	more := len(list) > activityPageSize
	if more {
		list = list[:activityPageSize]
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": list, "more": more, "branches": branches, "counts": counts})
}
