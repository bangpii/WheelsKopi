package api

// Nama stock owner dan rekening per toko. Disimpan di database pusat, hanya mengubah label.

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"wheelskopi-backend/internal/auth"
)

// Data awal hanya diisi sekali, saat tabel pertama dibuat. Setelah itu diatur dari menu.
const storePosSQL = `
DO $$ BEGIN
IF to_regclass('store_pos_settings') IS NULL THEN
	CREATE TABLE store_pos_settings (
		store_key    text PRIMARY KEY,
		brand        text NOT NULL DEFAULT '',
		account_main text NOT NULL DEFAULT '',
		account_velg text NOT NULL DEFAULT ''
	);
	INSERT INTO store_pos_settings (store_key, brand)
	SELECT DISTINCT lower(trim(store_name)), CASE WHEN store_name ~* 'golden' THEN 'Onliest' ELSE 'BanPindo' END
	FROM stores WHERE store_name ~* 'golden|koko[ -]*wheels';
	INSERT INTO stock_owner_options (store_key, name)
	SELECT s.store_key, n.name FROM store_pos_settings s
	JOIN (VALUES
		('BanPindo','BanPindo Ban'), ('BanPindo','BanPindo Other'), ('BanPindo','BanPindo-BCA'), ('BanPindo','BanPindo-CVKoko'),
		('Onliest','Onliest Other/CV Golden'), ('Onliest','Onliest Ban/CV Golden'), ('Onliest','Onliest Other'), ('Onliest','Onliest Ban')
	) AS n(brand, name) ON n.brand = s.brand
	ON CONFLICT DO NOTHING;
END IF;
END $$;
-- account_main = rekening Ban. Non Velg punya kolom sendiri, awalnya disalin dari rekening lama.
ALTER TABLE store_pos_settings ADD COLUMN IF NOT EXISTS account_nonvelg text;
UPDATE store_pos_settings SET account_nonvelg = account_main WHERE account_nonvelg IS NULL;`

func (h *Handler) mountStorePos(r chi.Router) {
	r.With(h.deps.Auth.RequireAuth).Get("/store-pos", h.handleListStorePos)
	r.With(h.deps.Auth.RequireAuth, h.deps.Auth.RequireRole(auth.RoleAdministrator)).Put("/store-pos", h.handleSaveStorePos)
}

func (h *Handler) handleListStorePos(w http.ResponseWriter, r *http.Request) {
	if h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	pool := h.deps.DB.Pool()
	if _, err := pool.Exec(r.Context(), stockOwnerSQL+";"+storePosSQL); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	rows, err := pool.Query(r.Context(), `SELECT store_key, brand, account_main, account_velg, COALESCE(account_nonvelg, account_main) FROM store_pos_settings`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	defer rows.Close()
	items := []map[string]string{}
	for rows.Next() {
		var key, brand, ban, velg, nonVelg string
		if err := rows.Scan(&key, &brand, &ban, &velg, &nonVelg); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
			return
		}
		items = append(items, map[string]string{"store": key, "brand": brand, "accountBan": ban, "accountVelg": velg, "accountNonVelg": nonVelg})
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) handleSaveStorePos(w http.ResponseWriter, r *http.Request) {
	body, err := decodeMap(w, r)
	if err != nil || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Data tidak valid.")
		return
	}
	key := strings.ToLower(strings.TrimSpace(asString(body["store"])))
	brand := strings.TrimSpace(asString(body["brand"]))
	ban := strings.TrimSpace(asString(body["accountBan"]))
	velg := strings.TrimSpace(asString(body["accountVelg"]))
	nonVelg := strings.TrimSpace(asString(body["accountNonVelg"]))
	if key == "" || len(brand) > 60 || len(ban) > 60 || len(velg) > 60 || len(nonVelg) > 60 {
		writeError(w, http.StatusBadRequest, "validation_error", "Pilih toko, nama maksimal 60 karakter.")
		return
	}
	pool := h.deps.DB.Pool()
	_, err = pool.Exec(r.Context(), stockOwnerSQL+";"+storePosSQL)
	if err == nil {
		_, err = pool.Exec(r.Context(), `INSERT INTO store_pos_settings (store_key, brand, account_main, account_velg, account_nonvelg)
			VALUES ($1, $2, $3, $4, $5) ON CONFLICT (store_key)
			DO UPDATE SET brand = $2, account_main = $3, account_velg = $4, account_nonvelg = $5`,
			key, brand, ban, velg, nonVelg)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	// Semua website (pusat dan cabang) langsung memuat ulang nama rekening.
	h.broadcast("store-pos", map[string]string{})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
