package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// Daily Ops "live": papan pemantauan kegiatan service tiap cabang.
//
// Sumber datanya adalah pekerjaan mekanik pada tabel sellouts
// (mechanic_status: Menunggu / Dikerjakan / Selesai), jadi tidak ada lagi
// data contoh. Setiap kali mekanik mengubah status, backend menyiarkan event
// WebSocket sehingga papan Administrator ikut berubah tanpa refresh.

const (
	mechanicStatusWaiting = "Menunggu"
	mechanicStatusRunning = "Dikerjakan"
	mechanicStatusDone    = "Selesai"

	liveJobsLimit        = 500
	livePendingMaxAgeDay = 7
)

func validMechanicStatus(value string) bool {
	return value == mechanicStatusWaiting || value == mechanicStatusRunning || value == mechanicStatusDone
}

// mountDailyOpsLive mendaftarkan endpoint papan live (butuh token unlock Daily
// Ops) dan endpoint perubahan status pekerjaan mekanik (butuh login biasa).
func (h *Handler) mountDailyOpsLive(protected, unlocked chi.Router) {
	unlocked.Get("/daily-ops/live", h.handleDailyOpsLive)
	protected.Put("/mechanic/jobs/{id}", h.handleUpdateMechanicJob)
}

// handleDailyOpsLive mengembalikan pekerjaan service yang masih menunggu,
// sedang dikerjakan, dan yang selesai sejak awal hari (parameter ?since=
// berformat RFC3339, dikirim browser agar zona waktu mengikuti pengguna).
func (h *Handler) handleDailyOpsLive(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}

	since, err := time.Parse(time.RFC3339, r.URL.Query().Get("since"))
	if err != nil {
		now := time.Now()
		since = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	}
	pendingFrom := since.AddDate(0, 0, -livePendingMaxAgeDay).Format("2006-01-02")

	claim, _ := claims(r)
	args := []any{since, pendingFrom}
	where := []string{
		`(so.mechanic_status = 'Dikerjakan'
			OR (so.mechanic_status = 'Menunggu' AND so.sellout_date >= $2::date)
			OR (so.mechanic_status = 'Selesai' AND COALESCE(so.mechanic_finished_at, so.updated_at) >= $1::timestamptz))`,
	}
	if claim != nil && claim.TenantID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.TenantID)
		where = append(where, "so.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	if claim != nil && claim.StoreID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.StoreID)
		where = append(where, "sec.store_id = $"+itoa(len(args))+"::uuid")
	}

	sql := `
		SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
		FROM (
			SELECT so.id, so.number, so.sellout_date, so.sellout_time, so.description,
				so.car_text, so.license_plate, so.mechanic_status,
				so.mechanic_started_at, so.mechanic_finished_at, so.created_at, so.updated_at,
				sec.store_id,
				COALESCE(st.store_name, '') AS store_name,
				COALESCE(cu.name, '') AS customer_name,
				COALESCE(mu.name, '') AS mechanic_name,
				COALESCE((
					SELECT json_agg(json_build_object('name', sv.name, 'qty', sv.qty) ORDER BY sv.name)
					FROM sellout_services sv WHERE sv.sellout_id = so.id
				), '[]'::json) AS services,
				COALESCE((
					SELECT json_agg(json_build_object('name', it.name, 'qty', it.qty) ORDER BY it.name)
					FROM sellout_items it WHERE it.sellout_id = so.id
				), '[]'::json) AS items
			FROM sellouts so
			LEFT JOIN sellout_sections sec ON sec.id = so.section_id
			LEFT JOIN stores st ON st.id = sec.store_id
			LEFT JOIN customers cu ON cu.id = sec.customer_id
			LEFT JOIN users mu ON mu.id = sec.mechanic_id
			WHERE ` + strings.Join(where, " AND ") + `
			ORDER BY so.sellout_date DESC, so.sellout_time DESC NULLS LAST, so.created_at DESC
			LIMIT ` + itoa(liveJobsLimit) + `
		) t`

	var raw []byte
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

// handleUpdateMechanicJob dipanggil halaman Mekanik saat tombol Mulai/Selesai
// ditekan. Waktu mulai/selesai dicatat server agar seragam di semua perangkat,
// lalu event WebSocket disiarkan ke papan Daily Ops.
func (h *Handler) handleUpdateMechanicJob(w http.ResponseWriter, r *http.Request) {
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

	var body map[string]any
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	status := firstNonEmpty(asString(body["mechanic_status"]), asString(body["status"]))
	if !validMechanicStatus(status) {
		writeError(w, http.StatusBadRequest, "validation_error", "Status harus Menunggu, Dikerjakan, atau Selesai.")
		return
	}

	id := chi.URLParam(r, "id")
	args := []any{id, status}
	where := []string{"so.id = $1::uuid"}
	if claim.TenantID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.TenantID)
		where = append(where, "so.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	if claim.StoreID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.StoreID)
		where = append(where, "so.section_id IN (SELECT id FROM sellout_sections WHERE store_id = $"+itoa(len(args))+"::uuid)")
	}

	sql := `
		UPDATE sellouts so SET
			mechanic_status = $2::text,
			mechanic_started_at = CASE
				WHEN $2::text = 'Menunggu' THEN NULL
				ELSE COALESCE(so.mechanic_started_at, now())
			END,
			mechanic_finished_at = CASE
				WHEN $2::text = 'Selesai' THEN now()
				ELSE NULL
			END
		WHERE ` + strings.Join(where, " AND ") + `
		RETURNING so.id::text, so.number, COALESCE(so.tenant_id::text, '')`

	var selloutID, number, tenantID string
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&selloutID, &number, &tenantID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Pekerjaan tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}

	h.audit(r.Context(), tenantID, claim.UserID, "update", "sellout", selloutID,
		"Status mekanik "+number+" menjadi "+status, map[string]string{"mechanic_status": status})
	h.broadcast("transactions.sellout.mechanic_updated", map[string]string{"id": selloutID, "mechanic_status": status})

	writeJSON(w, http.StatusOK, map[string]any{"id": selloutID, "number": number, "mechanic_status": status})
}