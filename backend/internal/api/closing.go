package api

// Tutup buku sellout (divisi Penjualan) dan sellout Backoffice.
//
// Penjualan input manual lalu menutup buku per hari. Setelah itu Backoffice
// menarik (sinkron) data hari tersebut ke database <toko>_barang.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Waktu operasional toko: WIB.
var storeZone = time.FixedZone("WIB", 7*60*60)

func storeToday() string { return time.Now().In(storeZone).Format(time.DateOnly) }

// syncDateAllowed: data hari D baru boleh ditarik mulai besoknya.
// SELLOUT_SYNC_SAME_DAY=true mengizinkan di hari yang sama (setelah tutup buku).
func syncDateAllowed(date, today string) bool {
	if strings.EqualFold(os.Getenv("SELLOUT_SYNC_SAME_DAY"), "true") {
		return date <= today
	}

	return date < today
}

const closingTableSQL = `
CREATE TABLE IF NOT EXISTS sellout_closings (
	store_id       uuid NOT NULL,
	close_date     date NOT NULL,
	closed_by      uuid,
	closed_by_name text NOT NULL DEFAULT '',
	bon_count      integer NOT NULL DEFAULT 0,
	total          numeric NOT NULL DEFAULT 0,
	closed_at      timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (store_id, close_date)
)`

// Tanpa kolom "id" supaya tidak ikut disalin sinkron cabang -> pusat.
const backofficeSelloutSQL = `
CREATE TABLE IF NOT EXISTS backoffice_sellout_syncs (
	store_id       uuid NOT NULL,
	sellout_date   date NOT NULL,
	synced_by      uuid,
	synced_by_name text NOT NULL DEFAULT '',
	bon_count      integer NOT NULL DEFAULT 0,
	total          numeric NOT NULL DEFAULT 0,
	synced_at      timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (store_id, sellout_date)
);
CREATE TABLE IF NOT EXISTS backoffice_sellouts (
	sellout_id     uuid PRIMARY KEY,
	store_id       uuid NOT NULL,
	sellout_date   date NOT NULL,
	number         text NOT NULL,
	customer_name  text NOT NULL DEFAULT '',
	customer_phone text NOT NULL DEFAULT '',
	car_text       text NOT NULL DEFAULT '',
	license_plate  text NOT NULL DEFAULT '',
	payment_kind   text NOT NULL DEFAULT '',
	total          numeric NOT NULL DEFAULT 0,
	items          jsonb NOT NULL DEFAULT '[]'
)`

// closingPool: database penjualan milik cabang (atau pusat bila belum dipecah).
func (h *Handler) closingPool(ctx context.Context, storeID uuid.UUID) (*pgxpool.Pool, error) {
	pool := h.deps.DB.Pool()
	if h.deps.Branch != nil && h.deps.Branch.Mode() == "database" {
		branchPool, routed, err := h.deps.Branch.Pool(ctx, storeID)
		if err != nil {
			return nil, err
		}
		if routed && branchPool != nil {
			pool = branchPool
		}
	}
	_, err := pool.Exec(ctx, closingTableSQL)

	return pool, err
}

// backofficePool: database <toko>_barang.
func (h *Handler) backofficePool(ctx context.Context, storeID uuid.UUID) (*pgxpool.Pool, error) {
	var pool *pgxpool.Pool
	if h.deps.Branch != nil {
		stock, ok, err := h.deps.Branch.StockPool(ctx, storeID)
		if err != nil {
			return nil, err
		}
		if ok {
			pool = stock
		}
	}
	if pool == nil {
		fallback, err := h.closingPool(ctx, storeID)
		if err != nil {
			return nil, err
		}
		pool = fallback
	}
	_, err := pool.Exec(ctx, backofficeSelloutSQL)

	return pool, err
}

func (h *Handler) isClosed(ctx context.Context, storeID, date string) (bool, error) {
	id, err := uuid.Parse(storeID)
	if err != nil {
		return false, nil // data lama tanpa toko tidak pernah ditutup
	}
	pool, err := h.closingPool(ctx, id)
	if err != nil {
		return false, err
	}
	var closed bool
	err = pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM sellout_closings WHERE store_id = $1 AND close_date = $2::date)`, id, date).Scan(&closed)

	return closed, err
}

// refreshClosedDay menyesuaikan rekap tutup buku (dan salinan Backoffice bila
// sudah ditarik) setelah Administrator mengoreksi hari yang sudah ditutup.
func (h *Handler) refreshClosedDay(ctx context.Context, storeID, date string) {
	if closed, err := h.isClosed(ctx, storeID, date); err != nil || !closed {
		return
	}
	id, err := uuid.Parse(storeID)
	if err != nil {
		return
	}
	warn := func(err error) {
		h.deps.Logger.Warn("perbarui rekap tutup buku gagal", "store_id", storeID, "date", date, "err", err)
	}
	sales, err := h.closingPool(ctx, id)
	if err != nil {
		warn(err)
		return
	}
	if _, err := sales.Exec(ctx, `
		UPDATE sellout_closings SET (bon_count, total) = (
			SELECT COUNT(*), COALESCE(SUM(so.total), 0)
			FROM sellouts so JOIN sellout_sections sec ON sec.id = so.section_id
			WHERE sec.store_id = $1 AND so.sellout_date = $2::date)
		WHERE store_id = $1 AND close_date = $2::date`, id, date); err != nil {
		warn(err)
		return
	}
	stock, err := h.backofficePool(ctx, id)
	if err != nil {
		warn(err)
		return
	}
	var userID, userName string
	err = stock.QueryRow(ctx, `SELECT COALESCE(synced_by::text,''), synced_by_name FROM backoffice_sellout_syncs
		WHERE store_id = $1 AND sellout_date = $2::date`, id, date).Scan(&userID, &userName)
	if errors.Is(err, pgx.ErrNoRows) {
		return // belum ditarik Backoffice
	}
	if err != nil {
		warn(err)
		return
	}
	for _, table := range []string{"backoffice_sellouts", "backoffice_sellout_syncs"} {
		if _, err := stock.Exec(ctx, `DELETE FROM `+table+` WHERE store_id = $1 AND sellout_date = $2::date`, id, date); err != nil {
			warn(err)
			return
		}
	}
	if _, err := h.copyToBackoffice(ctx, id, date, userID, userName); err != nil {
		warn(err)
	}
}

// lockDay membuat input sellout dan tutup buku hari yang sama tidak berbalapan.
func lockDay(ctx context.Context, tx pgx.Tx, storeID, date string, exclusive bool) error {
	fn := "pg_advisory_xact_lock_shared"
	if exclusive {
		fn = "pg_advisory_xact_lock"
	}
	_, err := tx.Exec(ctx, `SELECT `+fn+`(hashtext($1))`, "close:"+storeID+":"+date)

	return err
}

// closingStore: user cabang selalu tokonya sendiri; Administrator/Owner memilih.
func closingStore(w http.ResponseWriter, r *http.Request, requested string) (uuid.UUID, bool) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return uuid.Nil, false
	}
	raw := claim.StoreID
	if isCentralRole(claim.Role) {
		raw = firstNonEmpty(requested, strings.TrimSpace(r.Header.Get("X-Branch-Store")))
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		writeError(w, http.StatusBadRequest, "validation_error", "Pilih toko cabang terlebih dahulu.")
		return uuid.Nil, false
	}

	return id, true
}

// divisionAllowed memastikan divisi dan izin Sellout sesuai. Administrator/Owner lolos.
func (h *Handler) divisionAllowed(w http.ResponseWriter, r *http.Request, division string, actions ...string) (actor, bool) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return actor{}, false
	}
	user, err := h.actorOf(r.Context(), claim.UserID)
	if err != nil {
		writeError(w, http.StatusForbidden, "forbidden", "Akun tidak aktif atau tidak ditemukan.")
		return actor{}, false
	}
	if isCentralRole(claim.Role) {
		return user, true
	}
	keys := make([]string, len(actions))
	for i, action := range actions {
		keys[i] = "sellout_" + action
	}
	var allowed bool
	if err := h.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT EXISTS (SELECT 1 FROM users u
			JOIN role_permissions rp ON rp.role_id = u.role_id
			JOIN permissions p ON p.id = rp.permission_id
			WHERE u.id = $1::uuid AND p.key = ANY($2))`, claim.UserID, keys).Scan(&allowed); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return actor{}, false
	}
	if !allowed || (division != "" && user.Division != division && !isBranchOwner(claim.Role)) {
		writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses untuk aksi ini.")
		return actor{}, false
	}

	return user, true
}

func parseDay(w http.ResponseWriter, value string) (string, bool) {
	if _, err := time.Parse(time.DateOnly, value); err != nil {
		writeError(w, http.StatusBadRequest, "validation_error", "Tanggal tidak valid.")
		return "", false
	}

	return value, true
}

func (h *Handler) mountClosings(r chi.Router) {
	r.Post("/action-otp/request", h.handleRequestActionOTP)
	r.Post("/action-otp/verify-register", h.handleVerifyRegisterOTP)
	r.Get("/sellout-closings", h.handleListClosings)
	r.Post("/sellout-closings", h.handleCloseBook)
	r.Delete("/sellout-closings/{date}", h.handleReopenBook)
	r.Get("/backoffice-sellouts", h.handleListBackofficeSellouts)
	r.Post("/backoffice-sellouts/sync", h.handleSyncBackofficeSellouts)
}

type closingRow struct {
	Date       string     `json:"date"`
	ClosedBy   string     `json:"closedBy"`
	Count      int        `json:"count"`
	Total      float64    `json:"total"`
	Synced     bool       `json:"synced"`
	SyncedBy   string     `json:"syncedBy"`
	SyncedAt   *time.Time `json:"syncedAt"`
	CanSyncNow bool       `json:"canSyncNow"`
}

func (h *Handler) handleListClosings(w http.ResponseWriter, r *http.Request) {
	storeID, ok := closingStore(w, r, r.URL.Query().Get("store_id"))
	if !ok {
		return
	}
	if _, ok := h.divisionAllowed(w, r, "", "view", "input"); !ok {
		return
	}
	sales, err := h.closingPool(r.Context(), storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	stock, err := h.backofficePool(r.Context(), storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}

	synced := map[string]closingRow{}
	rows, err := stock.Query(r.Context(), `SELECT sellout_date::text, synced_by_name, synced_at FROM backoffice_sellout_syncs WHERE store_id = $1`, storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	for rows.Next() {
		var row closingRow
		if err := rows.Scan(&row.Date, &row.SyncedBy, &row.SyncedAt); err == nil {
			synced[row.Date] = row
		}
	}
	rows.Close()

	rows, err = sales.Query(r.Context(), `
		SELECT close_date::text, closed_by_name, bon_count, total::float8 FROM sellout_closings
		WHERE store_id = $1 ORDER BY close_date DESC LIMIT 90`, storeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	defer rows.Close()

	today := storeToday()
	out := []closingRow{}
	for rows.Next() {
		var row closingRow
		if err := rows.Scan(&row.Date, &row.ClosedBy, &row.Count, &row.Total); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		if done, found := synced[row.Date]; found {
			row.Synced, row.SyncedBy, row.SyncedAt = true, done.SyncedBy, done.SyncedAt
		}
		row.CanSyncNow = !row.Synced && syncDateAllowed(row.Date, today)
		out = append(out, row)
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": out, "today": today})
}

func (h *Handler) handleCloseBook(w http.ResponseWriter, r *http.Request) {
	var body struct {
		StoreID string `json:"store_id"`
		Date    string `json:"date"`
	}
	if err := decodeBody(w, r, &body, 1<<16); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	storeID, ok := closingStore(w, r, body.StoreID)
	if !ok {
		return
	}
	user, ok := h.divisionAllowed(w, r, "penjualan", "input")
	if !ok {
		return
	}
	date, ok := parseDay(w, body.Date)
	if !ok {
		return
	}
	if date > storeToday() {
		writeError(w, http.StatusBadRequest, "validation_error", "Tanggal yang belum terjadi tidak bisa ditutup.")
		return
	}
	pool, err := h.closingPool(r.Context(), storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())
	if err := lockDay(r.Context(), tx, storeID.String(), date, true); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	claim, _ := claims(r)
	tag, err := tx.Exec(r.Context(), `
		INSERT INTO sellout_closings (store_id, close_date, closed_by, closed_by_name, bon_count, total)
		SELECT $1, $2::date, $3::uuid, $4, COUNT(*), COALESCE(SUM(so.total), 0)
		FROM sellouts so JOIN sellout_sections sec ON sec.id = so.section_id
		WHERE sec.store_id = $1 AND so.sellout_date = $2::date
		ON CONFLICT (store_id, close_date) DO NOTHING`, storeID, date, claim.UserID, user.Name)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "already_closed", "Buku tanggal ini sudah ditutup.")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("transactions.sellout.closed", map[string]string{"date": date})
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true})
}

// handleReopenBook: koreksi salah tutup. Hanya Administrator/Owner dan hanya
// bila Backoffice belum menarik datanya.
func (h *Handler) handleReopenBook(w http.ResponseWriter, r *http.Request) {
	storeID, ok := closingStore(w, r, r.URL.Query().Get("store_id"))
	if !ok {
		return
	}
	claim, _ := claims(r)
	if !isCentralRole(claim.Role) {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya Administrator/Owner yang bisa membuka kembali buku.")
		return
	}
	date, ok := parseDay(w, chi.URLParam(r, "date"))
	if !ok {
		return
	}
	stock, err := h.backofficePool(r.Context(), storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	var synced bool
	if err := stock.QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM backoffice_sellout_syncs WHERE store_id = $1 AND sellout_date = $2::date)`, storeID, date).Scan(&synced); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if synced {
		writeError(w, http.StatusConflict, "already_synced", "Data sudah ditarik Backoffice, tidak bisa dibuka lagi.")
		return
	}
	sales, err := h.closingPool(r.Context(), storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	if _, err := sales.Exec(r.Context(), `DELETE FROM sellout_closings WHERE store_id = $1 AND close_date = $2::date`, storeID, date); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleListBackofficeSellouts(w http.ResponseWriter, r *http.Request) {
	storeID, ok := closingStore(w, r, r.URL.Query().Get("store_id"))
	if !ok {
		return
	}
	if _, ok := h.divisionAllowed(w, r, divisionBackoffice, "view", "input"); !ok {
		return
	}
	date, ok := parseDay(w, r.URL.Query().Get("date"))
	if !ok {
		return
	}
	stock, err := h.backofficePool(r.Context(), storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	var raw []byte
	if err := stock.QueryRow(r.Context(), `
		SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.number), '[]'::json)
		FROM (SELECT * FROM backoffice_sellouts WHERE store_id = $1 AND sellout_date = $2::date) t`, storeID, date).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

type snapshot struct {
	id, number, customer, phone, car, plate, payment string
	total                                            float64
	items                                            string
}

func (h *Handler) handleSyncBackofficeSellouts(w http.ResponseWriter, r *http.Request) {
	var body struct {
		StoreID string `json:"store_id"`
		Date    string `json:"date"`
		Code    string `json:"code"`
	}
	if err := decodeBody(w, r, &body, 1<<16); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	storeID, ok := closingStore(w, r, body.StoreID)
	if !ok {
		return
	}
	user, ok := h.divisionAllowed(w, r, divisionBackoffice, "input")
	if !ok {
		return
	}
	date, ok := parseDay(w, body.Date)
	if !ok {
		return
	}
	// Syarat diperiksa sebelum OTP supaya kode tidak terbuang.
	closed, err := h.isClosed(r.Context(), storeID.String(), date)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	if !closed {
		writeError(w, http.StatusConflict, "not_closed", "Penjualan belum tutup buku untuk tanggal ini.")
		return
	}
	if !syncDateAllowed(date, storeToday()) {
		writeError(w, http.StatusConflict, "too_early", "Data hari ini baru bisa disinkronkan besok.")
		return
	}
	claim, _ := claims(r)
	if _, err := h.consumeOTP(r.Context(), claim.UserID, otpBackofficeSync, body.Code); err != nil {
		writeError(w, http.StatusBadRequest, "otp_invalid", err.Error())
		return
	}
	count, err := h.copyToBackoffice(r.Context(), storeID, date, claim.UserID, user.Name)
	if errors.Is(err, errAlreadySynced) {
		writeError(w, http.StatusConflict, "already_synced", err.Error())
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "sync_failed", err.Error())
		return
	}
	h.audit(r.Context(), claim.TenantID, claim.UserID, "sync", "backoffice_sellout", "", "Sinkron sellout backoffice "+date, map[string]any{"count": count})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "count": count})
}

var errAlreadySynced = errors.New("Data tanggal ini sudah disinkronkan.")

// copyToBackoffice menyalin bon hari itu dari database penjualan ke barang.
func (h *Handler) copyToBackoffice(ctx context.Context, storeID uuid.UUID, date, userID, userName string) (int, error) {
	sales, err := h.closingPool(ctx, storeID)
	if err != nil {
		return 0, err
	}
	stock, err := h.backofficePool(ctx, storeID)
	if err != nil {
		return 0, err
	}
	rows, err := sales.Query(ctx, `
		SELECT so.id::text, so.number, COALESCE(c.name,''), COALESCE(c.phone,''), COALESCE(so.car_text,''),
			COALESCE(so.license_plate,''), COALESCE(so.payment_kind,''), so.total::float8,
			COALESCE((SELECT json_agg(json_build_object('name', i.name, 'qty', i.qty, 'price', i.price, 'kind', i.item_kind))
				FROM sellout_items i WHERE i.sellout_id = so.id), '[]'::json)::text
		FROM sellouts so
		JOIN sellout_sections sec ON sec.id = so.section_id
		LEFT JOIN customers c ON c.id = sec.customer_id
		WHERE sec.store_id = $1 AND so.sellout_date = $2::date`, storeID, date)
	if err != nil {
		return 0, err
	}
	var list []snapshot
	for rows.Next() {
		var s snapshot
		if err := rows.Scan(&s.id, &s.number, &s.customer, &s.phone, &s.car, &s.plate, &s.payment, &s.total, &s.items); err != nil {
			rows.Close()
			return 0, err
		}
		list = append(list, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}

	tx, err := stock.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	total := 0.0
	for _, s := range list {
		total += s.total
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO backoffice_sellout_syncs (store_id, sellout_date, synced_by, synced_by_name, bon_count, total)
		VALUES ($1, $2::date, $3::uuid, $4, $5, $6) ON CONFLICT (store_id, sellout_date) DO NOTHING`,
		storeID, date, userID, userName, len(list), total)
	if err != nil {
		return 0, err
	}
	if tag.RowsAffected() == 0 {
		return 0, errAlreadySynced
	}
	for _, s := range list {
		if _, err := tx.Exec(ctx, `
			INSERT INTO backoffice_sellouts (sellout_id, store_id, sellout_date, number, customer_name, customer_phone,
				car_text, license_plate, payment_kind, total, items)
			VALUES ($1::uuid, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
			s.id, storeID, date, s.number, s.customer, s.phone, s.car, s.plate, s.payment, s.total, s.items); err != nil {
			return 0, err
		}
	}

	return len(list), tx.Commit(ctx)
}
