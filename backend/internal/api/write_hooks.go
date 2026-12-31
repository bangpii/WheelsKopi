package api

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
)

// writeRule: modul Utility yang boleh menulis ke sebuah endpoint. Cukup punya
// salah satu, karena satu endpoint bisa dipakai beberapa menu.
type writeRule struct {
	prefix  string
	event   string
	modules []string
}

var writeRules = []writeRule{
	{"/transactions/purchase-orders", "transactions.purchase_order", []string{"purchase-order"}},
	{"/transactions/receipts", "transactions.receipt", []string{"receipt"}},
	{"/transactions/sellouts", "transactions.sellout", []string{"sellout", "trade-sellout"}},
	{"/transactions/movements", "transactions.movement", []string{"movement"}},
	{"/transactions/trades", "transactions.trade", []string{"trade-sellout", "sellout"}},
	{"/products", "products", []string{"product", "distribusi"}},
	{"/product-", "products", []string{"product"}},
	{"/inventory-stocks", "products", []string{"product", "distribusi", "movement"}},
	{"/suppliers", "suppliers", []string{"supplier"}},
	{"/customers", "customers", []string{"customer", "sellout"}},
	{"/payments", "payments", []string{"payment"}},
	{"/services", "services", []string{"service"}},
	{"/communities", "communities", []string{"community"}},
	{"/discounts", "discounts", []string{"discount"}},
	{"/library-cars", "library-cars", []string{"library"}},
	{"/daily-spends", "daily-spends", []string{"daily-spend"}},
	{"/finance-store-days", "finance-days", []string{"finance-store", "daily-spend"}},
	{"/sales-orders", "sales-orders", []string{"sales-order"}},
	{"/invoices", "invoices", []string{"invoice"}},
	{"/payroll", "payroll", []string{"gaji"}},
}

func matchWriteRule(path string) (writeRule, bool) {
	path = strings.TrimPrefix(path, "/api/v1")
	for _, rule := range writeRules {
		if strings.HasPrefix(path, rule.prefix) {
			return rule, true
		}
	}
	return writeRule{}, false
}

// allowedKeys: daftar permission yang meloloskan method pada sebuah endpoint.
func allowedKeys(rule writeRule, method string) []string {
	action := "edit"
	switch method {
	case http.MethodPost:
		action = "input"
	case http.MethodDelete:
		action = "delete"
	}
	keys := make([]string, 0, len(rule.modules)+2)
	for _, module := range rule.modules {
		keys = append(keys, module+"_"+action)
	}
	// Aksi yang di UI memakai izin lain.
	switch rule.prefix {
	case "/products":
		if method == http.MethodPut {
			keys = append(keys, "distribusi_input")
		}
	case "/transactions/purchase-orders":
		if method == http.MethodPut {
			keys = append(keys, "receipt_input")
		}
	case "/transactions/receipts":
		if method != http.MethodPost {
			keys = append(keys, "purchase-order_"+action)
		}
	case "/transactions/sellouts":
		if method == http.MethodPut {
			keys = append(keys, "mekanik_edit")
		}
	case "/invoices":
		keys = append(keys, "invoice_input")
	}
	return keys
}

func isWrite(method string) bool {
	return method == http.MethodPost || method == http.MethodPut ||
		method == http.MethodPatch || method == http.MethodDelete
}

// utilityGuard menegakkan izin Utility di server untuk semua aksi tulis.
// Administrator/Owner pusat selalu lolos; baca data tidak dibatasi di sini.
func (h *Handler) utilityGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rule, ok := matchWriteRule(r.URL.Path)
		claim, authed := claims(r)
		method := r.Method
		// "Edit" movement dikirim sebagai POST .../edit, tetapi butuh izin Edit.
		if rule.prefix == "/transactions/movements" && strings.HasSuffix(r.URL.Path, "/edit") {
			method = http.MethodPut
		}
		if !ok || !isWrite(r.Method) || !authed || isCentralRole(claim.Role) {
			next.ServeHTTP(w, r)
			return
		}
		if h.deps.DB == nil || h.deps.DB.Pool() == nil {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
			return
		}
		var allowed bool
		err := h.deps.DB.Pool().QueryRow(r.Context(), `
			SELECT EXISTS (
				SELECT 1 FROM users u
				JOIN role_permissions rp ON rp.role_id = u.role_id
				JOIN permissions p ON p.id = rp.permission_id
				WHERE u.id = $1::uuid AND p.key = ANY($2)
			)`, claim.UserID, allowedKeys(rule, method)).Scan(&allowed)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "permission_check_failed", "Gagal memeriksa permission.")
			return
		}
		if !allowed && !h.allowIssueInvoice(r, claim.UserID) {
			writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses untuk aksi ini.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// allowIssueInvoice: user yang hanya punya izin Invoice tetap bisa menandai
// sellout sebagai "Sudah Invoice". Body dipangkas menjadi status saja, sehingga
// data sellout lain tidak bisa diubah lewat izin ini.
func (h *Handler) allowIssueInvoice(r *http.Request, userID string) bool {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1")
	// Invoice Tukar Tambah punya endpoint sendiri dan tidak membaca body.
	trade := strings.HasPrefix(path, "/transactions/trades/") && strings.HasSuffix(path, "/invoice")
	if r.Method != http.MethodPut || (!trade && !strings.HasPrefix(path, "/transactions/sellouts/")) {
		return false
	}

	postFinance := false
	if !trade {
		var body struct {
			Status      string `json:"status"`
			PostFinance bool   `json:"post_finance"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&body); err != nil || body.Status != "Sudah Invoice" {
			return false
		}
		postFinance = body.PostFinance
	}

	var allowed bool
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT EXISTS (
			SELECT 1 FROM users u
			JOIN role_permissions rp ON rp.role_id = u.role_id
			JOIN permissions p ON p.id = rp.permission_id
			WHERE u.id = $1::uuid AND p.key = 'invoice_input'
		)`, userID).Scan(&allowed)
	if err != nil || !allowed {
		return false
	}

	trimmed := []byte(`{"status":"Sudah Invoice"}`)
	if postFinance {
		trimmed = []byte(`{"status":"Sudah Invoice","post_finance":true}`)
	}
	r.Body = io.NopCloser(bytes.NewReader(trimmed))
	r.ContentLength = int64(len(trimmed))

	return true
}

// syncAfterWrite menyalin perubahan cabang ke pusat segera setelah berhasil.
func (h *Handler) syncAfterWrite(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h.deps.SyncNow == nil || !isWrite(r.Method) || r.Context().Value(poolContextKey{}) == nil {
			next.ServeHTTP(w, r)
			return
		}
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		claim, ok := claims(r)
		if !ok || ww.Status() >= http.StatusBadRequest {
			return
		}
		raw := claim.StoreID
		if isCentralRole(claim.Role) {
			raw = strings.TrimSpace(r.Header.Get("X-Branch-Store"))
		}
		storeID, err := uuid.Parse(raw)
		if err != nil {
			return
		}
		event := "branch"
		if rule, found := matchWriteRule(r.URL.Path); found {
			event = rule.event
		}
		h.deps.SyncNow(storeID, event+".synced")
	})
}
