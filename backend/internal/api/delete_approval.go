package api

// User divisi Backoffice hanya boleh menghapus data menu Distribusi setelah
// disetujui Supervisor Backoffice cabangnya, atau Owner/Administrator.

import (
	"net/http"
	"strings"
	"time"

	"wheelskopi-backend/internal/auth"
)

// deleteGrants dilindungi priceMu, sama seperti persetujuan harga.
var deleteGrants = map[string]time.Time{}

// Master yang dikelola di menu Distribusi (produk dijaga di handleDeleteProduct).
var guardedDeletes = map[string]bool{
	"product-brands": true, "product-brand-types": true,
	"product-rings": true, "product-categories": true,
}

// allowDelete menulis respons error dan mengembalikan false bila belum disetujui.
func (h *Handler) allowDelete(w http.ResponseWriter, r *http.Request, id string) bool {
	claim, _ := claims(r)
	needed, err := h.needsDeleteApproval(r, claim)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return false
	}
	if needed && !deleteGranted(claim.UserID, id) {
		writeError(w, http.StatusForbidden, "approval_required", "Hapus data ini perlu persetujuan Supervisor Backoffice.")
		return false
	}
	return true
}

func (h *Handler) needsDeleteApproval(r *http.Request, claim *auth.Claims) (bool, error) {
	if claim == nil || isCentralRole(claim.Role) {
		return false, nil
	}
	var backoffice bool
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT EXISTS (
			SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id
			WHERE u.id = $1::uuid AND r.division = 'backoffice'
		)`, claim.UserID).Scan(&backoffice)
	return backoffice, err
}

func deleteGranted(userID, targetID string) bool {
	priceMu.Lock()
	defer priceMu.Unlock()
	return time.Now().Before(deleteGrants[userID+"|"+targetID])
}

func (h *Handler) handleProductDeleteApproval(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	body, err := decodeMap(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	targetID := strings.TrimSpace(asString(body["target_id"]))
	username := strings.TrimSpace(asString(body["username"]))
	if targetID == "" || username == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Data dan username wajib diisi.")
		return
	}
	if !h.verifySupervisor(w, r, claim.UserID, username, asString(body["password"]), claim.StoreID, "backoffice") {
		return
	}
	priceMu.Lock()
	deleteGrants[claim.UserID+"|"+targetID] = time.Now().Add(5 * time.Minute)
	priceMu.Unlock()
	h.audit(r.Context(), claim.TenantID, claim.UserID, "approve", "product_delete", targetID, "Hapus data distribusi disetujui "+username, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
