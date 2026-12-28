package api

// Hak akses kategori barang.
//
// Role yang sudah diatur di Utility (punya key "kategori_diatur") mengikuti
// centang Utility di semua cabang. Role yang belum diatur memakai aturan bawaan
// Sorted untuk cabang Koko Wheels & Golden Rims:
//   - Backoffice tidak boleh menambah barang, PO, atau Receipt PO Sorted.
//   - Penjualan hanya boleh menulis PO & Receipt PO Sorted.
// Administrator dan Owner tidak dibatasi. Aturan yang sama di lib/role-limits.ts.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

var sortedRuleStore = regexp.MustCompile(`(?i)koko[\s-]*wheels|golden`)

const (
	poPath      = "/transactions/purchase-orders"
	receiptPath = "/transactions/receipts"
)

func sortedForbidden(division, resource, method, category string, previous string) bool {
	adds := method == http.MethodPost || (previous != "" && previous != "Sorted" && category == "Sorted")
	if division == divisionBackoffice {
		return adds && category == "Sorted"
	}
	// Penjualan: PO & Receipt PO hanya Sorted. Distribusi tidak berubah (tetap OTP).
	if resource == "/products" {
		return false
	}
	return (category != "" && category != "Sorted") || (previous != "" && previous != "Sorted")
}

const categoryCustomKey = "kategori_diatur"

// categoryAllowed memeriksa centang Utility. Server menerima izin dari modul
// mana pun yang menulis ke resource yang sama, karena simpan PO ikut menulis
// Receipt PO (dan sebaliknya) serta terima barang ikut menulis data barang.
// Batasan per menu ditegakkan oleh tampilan.
func categoryAllowed(keys map[string]bool, resource, method, category string) bool {
	if category != "Ban" && category != "Others" && category != "Sorted" {
		return true
	}
	modules := []string{"purchase-order", "receipt"}
	// Edit barang di Distribusi ikut memperbarui kode barang di PO (PUT).
	if resource == "/products" || (resource == poPath && method == http.MethodPut) {
		modules = append(modules, "distribusi")
	}
	for _, module := range modules {
		if keys[module+"-"+strings.ToLower(category)+"_kelola"] {
			return true
		}
	}
	return false
}

func (h *Handler) permissionKeys(ctx context.Context, userID string) (map[string]bool, error) {
	rows, err := h.deps.DB.Pool().Query(ctx, `
		SELECT p.key FROM users u
		JOIN role_permissions rp ON rp.role_id = u.role_id
		JOIN permissions p ON p.id = rp.permission_id
		WHERE u.id = $1::uuid`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := map[string]bool{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		keys[key] = true
	}
	return keys, rows.Err()
}

func (h *Handler) sortedGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/v1"), "/")
		resource, id := "", ""
		for _, prefix := range []string{poPath, receiptPath, "/products"} {
			if path == prefix {
				resource = prefix
			} else if rest, found := strings.CutPrefix(path, prefix+"/"); found {
				resource, id = prefix, rest
			}
		}
		claim, ok := claims(r)
		// PUT barang tidak dibatasi di server: dipakai juga untuk update stok.
		if resource == "" || !isWrite(r.Method) || (resource == "/products" && r.Method == http.MethodPut) ||
			!ok || isCentralRole(claim.Role) || isBranchOwner(claim.Role) || h.deps.DB == nil || h.deps.DB.Pool() == nil {
			next.ServeHTTP(w, r)
			return
		}

		keys, err := h.permissionKeys(r.Context(), claim.UserID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "permission_check_failed", "Gagal memeriksa permission.")
			return
		}
		custom := keys[categoryCustomKey]
		// Aturan bawaan: untuk barang hanya penambahan (POST) yang dibatasi.
		if !custom && resource == "/products" && r.Method != http.MethodPost {
			next.ServeHTTP(w, r)
			return
		}

		var store string
		if err := h.deps.DB.Pool().QueryRow(r.Context(), `
			SELECT COALESCE(s.store_name, '') FROM users u LEFT JOIN stores s ON s.id = u.store_id
			WHERE u.id = $1::uuid`, claim.UserID).Scan(&store); err != nil {
			writeError(w, http.StatusInternalServerError, "permission_check_failed", "Gagal memeriksa permission.")
			return
		}
		if !custom && !sortedRuleStore.MatchString(store) {
			next.ServeHTTP(w, r)
			return
		}
		user, err := h.actorOf(r.Context(), claim.UserID)
		if err != nil {
			writeError(w, http.StatusForbidden, "forbidden", "Akun tidak aktif atau tidak ditemukan.")
			return
		}

		body := map[string]any{}
		if r.Method != http.MethodDelete && r.Body != nil {
			raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxProductBodyBytes))
			if err != nil {
				writeError(w, http.StatusBadRequest, "invalid_body", "Body request terlalu besar.")
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(raw))
			_ = json.Unmarshal(raw, &body) // JSON rusak ditolak oleh handler aslinya.
		}

		pool := h.db(r.Context())
		category, previous := "", ""
		switch resource {
		case "/products":
			category = pick(body, "kategori", "kind")
			if r.Method == http.MethodDelete && looksLikeUUID(id) && pool != nil {
				_ = pool.QueryRow(r.Context(), `SELECT kind FROM products WHERE id = $1::uuid`, id).Scan(&category)
			}
		case poPath:
			category = pick(body, "category", "kategori")
			if looksLikeUUID(id) {
				previous = categoryByPO(r.Context(), pool, id, "")
			}
		case receiptPath:
			category = categoryByPO(r.Context(), pool, asString(body["purchase_order_id"]), asString(body["po_number"]))
			if looksLikeUUID(id) {
				var old string
				_ = pool.QueryRow(r.Context(), `SELECT po.category FROM receipts rc
					JOIN purchase_orders po ON po.number = rc.po_number WHERE rc.id = $1::uuid`, id).Scan(&old)
				previous = old
			}
		}

		forbidden := sortedForbidden(user.Division, resource, r.Method, category, previous)
		if custom {
			forbidden = !categoryAllowed(keys, resource, r.Method, category) || !categoryAllowed(keys, resource, r.Method, previous)
		}
		if forbidden {
			writeError(w, http.StatusForbidden, "category_forbidden", "Role Anda tidak boleh menyimpan kategori ini.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// categoryByPO mengembalikan "" bila PO belum ada.
func categoryByPO(ctx context.Context, pool *pgxpool.Pool, id, number string) string {
	if pool == nil {
		return ""
	}
	if !looksLikeUUID(id) {
		id = ""
	}
	var category string
	_ = pool.QueryRow(ctx, `SELECT category FROM purchase_orders
		WHERE id = NULLIF($1,'')::uuid OR number = NULLIF($2,'') LIMIT 1`, id, number).Scan(&category)

	return category
}
