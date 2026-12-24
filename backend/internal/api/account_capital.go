package api

// Modal disetor per akun untuk halaman Report. Hanya Owner, selalu di database pusat.

import (
	"net/http"
	"strings"

	"wheelskopi-backend/internal/auth"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) mountAccountCapitals(r chi.Router) {
	owner := r.With(h.deps.Auth.RequireAuth, h.deps.Auth.RequireRole(auth.RoleOwner))
	owner.Get("/account-capitals", h.handleListAccountCapitals)
	owner.Put("/account-capitals", h.handleSaveAccountCapital)
}

func (h *Handler) handleListAccountCapitals(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "db_unavailable", "Database tidak tersedia.")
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
