package api

// Persetujuan Supervisor cabang (atau Owner/Administrator):
//   - jual di bawah modal toko  -> Supervisor divisi Penjualan
//   - Backoffice hapus produk   -> Supervisor divisi Backoffice

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"wheelskopi-backend/internal/auth"

	"github.com/jackc/pgx/v5"
)

// Masa berlaku persetujuan harga: cukup untuk mengisi sisa form lalu menyimpan.
const priceGrantTTL = 30 * time.Minute

var (
	priceMu     sync.Mutex
	priceGrants = map[string]time.Time{}
	priceFails  = map[string][]time.Time{}
)

func grantKey(userID, productID string, price float64) string {
	return fmt.Sprintf("%s|%s|%.0f", userID, productID, price)
}

func priceGranted(userID, productID string, price float64) bool {
	priceMu.Lock()
	defer priceMu.Unlock()
	return time.Now().Before(priceGrants[grantKey(userID, productID, price)])
}

// belowCost mengembalikan id produk bila harga di bawah modal toko.
// Harga yang sudah tersimpan di bon yang sama tidak diminta ulang.
func belowCost(ctx context.Context, tx pgx.Tx, selloutID, productID, name string, price float64) (string, error) {
	if !looksLikeUUID(productID) {
		productID, _ = findProduct(ctx, tx, "", name)
	}
	if productID == "" {
		return "", nil
	}
	var below bool
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(store_capital, 0) > $2::numeric AND NOT EXISTS (
			SELECT 1 FROM sellout_items WHERE sellout_id = NULLIF($3,'')::uuid AND product_id = $1::uuid AND price = $2::numeric)
		FROM products WHERE id = $1::uuid`, productID, price, selloutID).Scan(&below)
	if err == pgx.ErrNoRows || (err == nil && !below) {
		return "", nil
	}
	return productID, err
}

func (h *Handler) handlePriceApproval(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 1<<18)
	if !ok {
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	names, keys := []string{}, []string{}
	for _, item := range itemsFrom(body, "items") {
		name, price := pick(item, "name"), asFloat(item["price"])
		if asString(item["item_kind"]) == "jasa" {
			continue
		}
		id, err := belowCost(r.Context(), tx, asString(body["sellout_id"]), asString(item["product_id"]), name, price)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if id != "" && !priceGranted(claim.UserID, id, price) {
			names = append(names, name)
			keys = append(keys, grantKey(claim.UserID, id, price))
		}
	}
	username := strings.TrimSpace(asString(body["username"]))
	if len(names) == 0 || username == "" {
		writeJSON(w, http.StatusOK, map[string]any{"needed": names})
		return
	}

	storeID := firstNonEmpty(asString(body["store_id"]), claim.StoreID)
	if !h.verifySupervisor(w, r, claim.UserID, username, asString(body["password"]), storeID, "penjualan") {
		return
	}
	priceMu.Lock()
	for _, key := range keys {
		priceGrants[key] = time.Now().Add(priceGrantTTL)
	}
	priceMu.Unlock()
	h.audit(r.Context(), claim.TenantID, claim.UserID, "approve", "sellout_price", "", "Jual di bawah modal disetujui "+username, map[string]any{"items": names})
	writeJSON(w, http.StatusOK, map[string]any{"needed": []string{}})
}

// verifySupervisor memeriksa akun penyetuju. Akun harus Owner/Administrator,
// atau Supervisor toko yang sama pada divisi yang diminta. Bila gagal, respons
// error sudah ditulis.
func (h *Handler) verifySupervisor(w http.ResponseWriter, r *http.Request, requesterID, username, password, storeID, division string) bool {
	priceMu.Lock()
	recent := []time.Time{}
	for _, at := range priceFails[requesterID] {
		if time.Since(at) < 10*time.Minute {
			recent = append(recent, at)
		}
	}
	priceFails[requesterID] = recent
	priceMu.Unlock()
	if len(recent) >= 5 {
		writeError(w, http.StatusTooManyRequests, "too_many_attempts", "Terlalu banyak percobaan. Coba lagi 10 menit lagi.")
		return false
	}

	var hash, role, store, roleDivision string
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT u.password_hash, COALESCE(r.name, ''), COALESCE(u.store_id::text, ''), COALESCE(r.division, 'penjualan')
		FROM users u LEFT JOIN roles r ON r.id = u.role_id
		WHERE lower(u.username) = lower($1) AND u.status = 'Aktif'`, username).Scan(&hash, &role, &store, &roleDivision)
	allowed := isCentralRole(role) || (isBranchOwner(role) && store == storeID) || (isSupervisorRole(role) && roleDivision == division && store == storeID)
	if err != nil || !auth.VerifyPassword(hash, password) || !allowed {
		priceMu.Lock()
		priceFails[requesterID] = append(priceFails[requesterID], time.Now())
		priceMu.Unlock()
		label := "Penjualan"
		if division == "backoffice" {
			label = "Backoffice"
		}
		writeError(w, http.StatusForbidden, "approval_denied", "Username/password Supervisor "+label+" cabang ini salah.")
		return false
	}
	return true
}

// isSupervisorRole: "Supervisor", "Supervisor Backoffice", "SPV Gudang", dst.
func isSupervisorRole(role string) bool {
	name := strings.ToLower(strings.TrimSpace(role))
	return strings.HasPrefix(name, "supervisor") || strings.HasPrefix(name, "spv")
}
