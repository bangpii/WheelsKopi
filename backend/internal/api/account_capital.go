package api

// Modal disetor per akun untuk halaman Report & Analytics, selalu di database pusat.
// Aksesnya mengikuti Utility: Input/Edit/Delete pada Report atau Analytics & Profit.
// Administrator/Owner selalu boleh.

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) mountAccountCapitals(r chi.Router) {
	signed := r.With(h.deps.Auth.RequireAuth)
	signed.Get("/account-capitals", h.handleListAccountCapitals)
	signed.Put("/account-capitals", h.handleSaveAccountCapital)
}

// capitalAllowed: true bila role punya salah satu aksi tersebut di Report atau Analytics & Profit.
func (h *Handler) capitalAllowed(w http.ResponseWriter, r *http.Request, role, userID string, actions ...string) bool {
	if isCentralRole(role) {
		return true
	}
	keys, err := h.permissionKeys(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "permission_check_failed", "Gagal memeriksa permission.")
		return false
	}
	for _, action := range actions {
		if keys["report_"+action] || keys["profit_"+action] {
			return true
		}
	}
	writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses untuk aksi ini.")
	return false
}

func (h *Handler) handleListAccountCapitals(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "db_unavailable", "Database tidak tersedia.")
		return
	}
	if !h.capitalAllowed(w, r, claim.Role, claim.UserID, "input", "edit", "delete") {
		return
	}
	rows, err := h.deps.DB.Pool().Query(r.Context(),
		`SELECT store_name, account, amount::float8 FROM account_capitals WHERE tenant_key = $1`, claim.TenantID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	defer rows.Close()

	items := []map[string]any{}
	for rows.Next() {
		var store, account string
		var amount float64
		if err := rows.Scan(&store, &account, &amount); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
		items = append(items, map[string]any{"store": store, "account": account, "amount": amount})
	}
	if err := rows.Err(); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) handleSaveAccountCapital(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "db_unavailable", "Database tidak tersedia.")
		return
	}
	body, err := decodeMap(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Data tidak valid.")
		return
	}
	store := strings.TrimSpace(asString(body["store"]))
	account := strings.TrimSpace(asString(body["account"]))
	amount := asFloat(body["amount"])
	if store == "" || account == "" || !(amount >= 0 && amount < 1e15) {
		writeError(w, http.StatusBadRequest, "invalid_body", "Toko, akun, dan nominal wajib benar.")
		return
	}
	var current float64
	if err := h.deps.DB.Pool().QueryRow(r.Context(), `SELECT COALESCE((SELECT amount::float8 FROM account_capitals
		WHERE tenant_key = $1 AND store_name = $2 AND account = $3), 0)`, claim.TenantID, store, account).Scan(&current); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	action := "input"
	if amount == 0 {
		action = "delete"
	} else if current > 0 {
		action = "edit"
	}
	if !h.capitalAllowed(w, r, claim.Role, claim.UserID, action) {
		return
	}
	_, err = h.deps.DB.Pool().Exec(r.Context(), `
		INSERT INTO account_capitals (tenant_key, store_name, account, amount)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (tenant_key, store_name, account)
		DO UPDATE SET amount = EXCLUDED.amount, updated_at = now()`,
		claim.TenantID, store, account, amount)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	h.audit(r.Context(), claim.TenantID, claim.UserID, "update", "account_capital", "", "Modal akun "+account+" ("+store+") diubah", map[string]any{"amount": amount})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
