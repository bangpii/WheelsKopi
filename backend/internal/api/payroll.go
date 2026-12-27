package api

// Gaji karyawan: absensi manual, potongan gaji, rekap bonus mekanik (bulanan),
// dan bagian Kepala Toko dari jasa random (mingguan).
// Gaji pokok tetap dikelola lewat data User.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"wheelskopi-backend/internal/auth"
)

func (h *Handler) mountPayroll(r chi.Router) {
	r.Route("/payroll", func(r chi.Router) {
		r.Get("/employees", h.handleListEmployees)
		r.With(h.syncUsersToBranches).Put("/employees/{id}", h.handleUpdateSalary)
		r.Get("/deductions", h.handleListDeductions)
		r.Post("/deductions", h.handleCreateDeduction)
		r.Delete("/deductions/{id}", h.handleDeleteDeduction)
		r.Get("/bonus", h.handleBonusSummary)
		r.Get("/attendance", h.handleListAttendance)
		r.Post("/attendance", h.handleSaveAttendance)
		r.Delete("/attendance/{id}", h.handleDeleteAttendance)
	})
}

// canSeeSalary: nominal gaji hanya untuk pusat atau role yang memegang Gaji
// Karyawan / Daily Spend. Selain itu cukup nama (untuk memilih mekanik).
func (h *Handler) canSeeSalary(ctx context.Context, claim *auth.Claims) bool {
	if isCentralRole(claim.Role) {
		return true
	}
	var allowed bool
	_ = h.deps.DB.Pool().QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM users u
			JOIN role_permissions rp ON rp.role_id = u.role_id
			JOIN permissions p ON p.id = rp.permission_id
			WHERE u.id = $1::uuid AND p.key IN ('gaji_view', 'daily-spend_view', 'daily-spend_input')
		)`, claim.UserID).Scan(&allowed)
	return allowed
}

func (h *Handler) handleListEmployees(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	var raw []byte
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.store, t.name), '[]'::json) FROM (
			SELECT u.id, u.name, COALESCE(ro.name, '') AS role, COALESCE(s.store_name, '') AS store,
				COALESCE(ro.division, 'penjualan') AS division,
				CASE WHEN $2 THEN u.base_salary ELSE 0 END AS base_salary,
				COALESCE(u.salary_period::text, 'Bulanan') AS salary_period
			FROM users u
			LEFT JOIN roles ro ON ro.id = u.role_id
			LEFT JOIN stores s ON s.id = u.store_id
			WHERE u.status = 'Aktif' AND ($1 = '' OR u.store_id::text = $1)
		) t`, storeID, h.canSeeSalary(r.Context(), claim)).Scan(&raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleUpdateSalary(w http.ResponseWriter, r *http.Request) {
	_, claim, body, ok := h.transactionInput(w, r, 1<<16)
	if !ok {
		return
	}
	salary, period := asFloat(body["base_salary"]), asString(body["salary_period"])
	if salary < 0 || (period != "Mingguan" && period != "Bulanan") {
		writeError(w, http.StatusBadRequest, "validation_error", "Gaji pokok dan periode gaji tidak valid.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	tag, err := h.deps.DB.Pool().Exec(r.Context(), `
		UPDATE users SET base_salary = $2, salary_period = $3, updated_at = now()
		WHERE id = $1::uuid AND ($4 = '' OR store_id::text = $4)`,
		chi.URLParam(r, "id"), salary, period, storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusForbidden, "forbidden", "Karyawan tidak ditemukan di cabang Anda.")
		return
	}
	h.broadcast("users.updated", map[string]string{"id": chi.URLParam(r, "id")})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// Potongan gaji disimpan di database pusat (sama seperti data User).
// User cabang hanya melihat dan mengubah karyawan cabangnya sendiri.
func (h *Handler) handleListDeductions(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	if !h.canSeeSalary(r.Context(), claim) {
		writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses ke data gaji.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	var raw []byte
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.deduct_date DESC, t.created_at DESC), '[]'::json) FROM (
			SELECT d.* FROM salary_deductions d
			WHERE $1 = '' OR EXISTS (SELECT 1 FROM users u WHERE u.id = d.user_id AND u.store_id::text = $1)
		) t`, storeID).Scan(&raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateDeduction(w http.ResponseWriter, r *http.Request) {
	_, claim, body, ok := h.transactionInput(w, r, 1<<16)
	if !ok {
		return
	}
	userID, date, kind := asString(body["user_id"]), asString(body["deduct_date"]), strings.TrimSpace(asString(body["kind"]))
	amount := asFloat(body["amount"])
	if !looksLikeUUID(userID) || date == "" || kind == "" || amount <= 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Karyawan, tanggal, jenis, dan nominal wajib diisi.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	tag, err := h.deps.DB.Pool().Exec(r.Context(), `
		INSERT INTO salary_deductions (user_id, user_name, store_name, deduct_date, kind, amount, note, created_by)
		SELECT u.id, u.name, COALESCE(s.store_name, ''), $2::date, $3, $4, NULLIF($5, ''), NULLIF($6, '')::uuid
		FROM users u LEFT JOIN stores s ON s.id = u.store_id
		WHERE u.id = $1::uuid AND ($7 = '' OR u.store_id::text = $7)`,
		userID, date, kind, amount, asString(body["note"]), claim.UserID, storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusForbidden, "forbidden", "Karyawan tidak ditemukan di cabang Anda.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true})
}

func (h *Handler) handleDeleteDeduction(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	tag, err := h.deps.DB.Pool().Exec(r.Context(), `
		DELETE FROM salary_deductions d WHERE d.id = $1::uuid
		AND ($2 = '' OR EXISTS (SELECT 1 FROM users u WHERE u.id = d.user_id AND u.store_id::text = $2))`,
		chi.URLParam(r, "id"), storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Potongan tidak ditemukan.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// handleBonusSummary: bonus mekanik pada satu bulan, jasa random pada satu
// minggu (Minggu sampai Sabtu), dan total jasa spooring pada bulan tersebut.
//
//	?month=YYYY-MM&week=YYYY-MM-DD (week = tanggal hari Sabtu)
func (h *Handler) handleBonusSummary(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	claim, ok := claims(r)
	if pool == nil || !ok {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	month := r.URL.Query().Get("month")
	week := r.URL.Query().Get("week")
	_, monthErr := time.Parse("2006-01", month)
	saturday, weekErr := time.Parse("2006-01-02", week)
	if monthErr != nil || weekErr != nil || saturday.Weekday() != time.Saturday {
		writeError(w, http.StatusBadRequest, "validation_error", "Bulan (YYYY-MM) dan hari Sabtu (YYYY-MM-DD) wajib diisi.")
		return
	}
	tenant := ""
	if !isCentralRole(claim.Role) {
		tenant = claim.TenantID
	}
	var raw []byte
	err := pool.QueryRow(r.Context(), `
		WITH jasa AS (
			SELECT COALESCE(st.store_name, '') AS store, so.sellout_date, i.name, i.qty, i.subtotal,
				COALESCE(i.mechanic_name, '') AS mechanic, i.bonus
			FROM sellout_items i
			JOIN sellouts so ON so.id = i.sellout_id
			LEFT JOIN sellout_sections sec ON sec.id = so.section_id
			LEFT JOIN stores st ON st.id = sec.store_id
			WHERE i.item_kind = 'jasa' AND ($2 = '' OR so.tenant_id::text = $2)
				AND so.sellout_date BETWEEN LEAST(($1 || '-01')::date, $3::date - 6)
					AND GREATEST((($1 || '-01')::date + interval '1 month - 1 day')::date, $3::date)
			UNION ALL
			SELECT COALESCE(st.store_name, ''), tr.trade_date, e->>'name', (e->>'qty')::int,
				(e->>'qty')::numeric * (e->>'price')::numeric, COALESCE(e->>'mechanicName', ''), (e->>'bonus')::numeric
			FROM trades tr
			CROSS JOIN jsonb_array_elements(tr.extras) e
			LEFT JOIN trade_in_sections sec ON sec.id = tr.section_id
			LEFT JOIN stores st ON st.id = sec.store_id
			WHERE e->>'kind' = 'jasa' AND ($2 = '' OR tr.tenant_id::text = $2)
				AND tr.trade_date BETWEEN LEAST(($1 || '-01')::date, $3::date - 6)
					AND GREATEST((($1 || '-01')::date + interval '1 month - 1 day')::date, $3::date)
		), monthly AS (
			SELECT * FROM jasa WHERE to_char(sellout_date, 'YYYY-MM') = $1
		), earned AS (
			SELECT store, mechanic, SUM(qty)::int AS qty, SUM(bonus) AS earned
			FROM monthly WHERE mechanic <> '' AND bonus > 0
			GROUP BY store, mechanic
		), spends AS (
			SELECT COALESCE(st.store_name, '') AS store, ds.category, COALESCE(ds.employee_name, '') AS employee,
				COALESCE(ds.salary_period, '') AS period, ds.total
			FROM daily_spends ds
			LEFT JOIN daily_spend_sections sec ON sec.id = ds.section_id
			LEFT JOIN stores st ON st.id = sec.store_id
			WHERE ds.category IN ('Bonus Jasa', $4) AND ($2 = '' OR ds.tenant_id::text = $2)
		), paid AS (
			SELECT store, employee AS mechanic, SUM(total) AS paid
			FROM spends WHERE category = 'Bonus Jasa' AND left(period, 7) = $1
			GROUP BY store, employee
		), random AS (
			SELECT store, SUM(subtotal) AS total
			FROM jasa WHERE name !~* 'spoo?ring' AND sellout_date BETWEEN $3::date - 6 AND $3::date
			GROUP BY store
		), random_paid AS (
			SELECT store, SUM(total) AS paid
			FROM spends WHERE category = $4 AND period = ($3::date)::text
			GROUP BY store
		)
		SELECT json_build_object(
			'bonus', COALESCE((SELECT json_agg(json_build_object(
				'store', e.store, 'mechanic', e.mechanic, 'qty', e.qty, 'earned', e.earned, 'paid', COALESCE(p.paid, 0))
				ORDER BY e.store, e.mechanic)
				FROM earned e LEFT JOIN paid p USING (store, mechanic)), '[]'::json),
			'random', COALESCE((SELECT json_agg(json_build_object(
				'store', x.store, 'total', x.total, 'paid', COALESCE(p.paid, 0)) ORDER BY x.store)
				FROM random x LEFT JOIN random_paid p USING (store)), '[]'::json),
			'spooring', COALESCE((SELECT json_agg(row_to_json(s)) FROM (
				SELECT store, SUM(qty)::int AS qty, SUM(subtotal) AS total
				FROM monthly WHERE name ~* 'spoo?ring' GROUP BY store ORDER BY store) s), '[]'::json)
		)`, month, tenant, week, kepalaTokoCategory).Scan(&raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

/* ------------------------------------------------------------------ */
/*  Absensi manual                                                     */
/* ------------------------------------------------------------------ */

// Potongan absensi: hanya karyawan mingguan, gaji / 6 hari kerja (Senin-Sabtu).
// Karyawan bulanan izin/sakit tidak dipotong. Nominalnya disimpan saat input,
// sehingga perubahan gaji pokok tidak mengubah potongan lama.

func (h *Handler) handleListAttendance(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	if !h.canSeeSalary(r.Context(), claim) {
		writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses ke data gaji.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	var raw []byte
	err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.work_date DESC, t.user_name), '[]'::json) FROM (
			SELECT a.* FROM attendances a
			WHERE $1 = '' OR EXISTS (SELECT 1 FROM users u WHERE u.id = a.user_id AND u.store_id::text = $1)
		) t`, storeID).Scan(&raw)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleSaveAttendance(w http.ResponseWriter, r *http.Request) {
	_, claim, body, ok := h.transactionInput(w, r, 1<<16)
	if !ok {
		return
	}
	userID, date, status := asString(body["user_id"]), asString(body["work_date"]), asString(body["status"])
	valid := status == "Masuk" || status == "Izin" || status == "Sakit" || status == "Tidak Masuk"
	if _, err := time.Parse("2006-01-02", date); err != nil || !looksLikeUUID(userID) || !valid {
		writeError(w, http.StatusBadRequest, "validation_error", "Karyawan, tanggal, dan status wajib diisi.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	// Satu karyawan satu status per tanggal: input ulang menimpa yang lama.
	tag, err := h.deps.DB.Pool().Exec(r.Context(), `
		INSERT INTO attendances (user_id, user_name, store_name, work_date, status, amount, note, created_by)
		SELECT u.id, u.name, COALESCE(s.store_name, ''), $2::date, $3,
			CASE WHEN u.salary_period::text = 'Mingguan' AND $3 <> 'Masuk' AND EXTRACT(DOW FROM $2::date) <> 0
				THEN round(COALESCE(u.base_salary, 0) / 6.0) ELSE 0 END,
			NULLIF($4, ''), NULLIF($5, '')::uuid
		FROM users u LEFT JOIN stores s ON s.id = u.store_id
		WHERE u.id = $1::uuid AND ($6 = '' OR u.store_id::text = $6)
		ON CONFLICT (user_id, work_date) DO UPDATE SET status = EXCLUDED.status, amount = EXCLUDED.amount,
			note = EXCLUDED.note, created_by = EXCLUDED.created_by`,
		userID, date, status, asString(body["note"]), claim.UserID, storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusForbidden, "forbidden", "Karyawan tidak ditemukan di cabang Anda.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true})
}

func (h *Handler) handleDeleteAttendance(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok || h.deps.DB == nil || h.deps.DB.Pool() == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	storeID := ""
	if !isCentralRole(claim.Role) {
		storeID = claim.StoreID
	}
	tag, err := h.deps.DB.Pool().Exec(r.Context(), `
		DELETE FROM attendances a WHERE a.id = $1::uuid
		AND ($2 = '' OR EXISTS (SELECT 1 FROM users u WHERE u.id = a.user_id AND u.store_id::text = $2))`,
		chi.URLParam(r, "id"), storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Absensi tidak ditemukan.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
