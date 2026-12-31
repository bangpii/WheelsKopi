package api

// Daily Spend yang tersambung ke Finance Store: simpan, revisi, dan hapus
// langsung menyesuaikan "spends" dan "remainder" pada toko + tanggal yang sama,
// dalam satu transaksi database.

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// errMovementSpend (movement_requests.go) menjaga baris pembayaran movement.
var errDayClosed = errors.New("Finance Store tanggal tersebut sudah ditutup.")

type spendRow struct {
	ID, SectionID, StoreID, TenantID, Number, Date, Description, Category string
	EmployeeID, EmployeeName, Period, PeriodType, Status, Proof           string
	Amount, Spooring, Salary, Total                                       float64
	Posted                                                                bool
}

// spendPools: database cabang lebih dulu (sumber kebenaran), lalu pusat bila
// aksinya dilakukan dari pusat.
func (h *Handler) spendPools(ctx context.Context, requestPool *pgxpool.Pool, storeID string) ([]*pgxpool.Pool, error) {
	single := []*pgxpool.Pool{requestPool}
	if h.deps.Branch == nil || h.deps.Branch.Mode() != "database" || h.deps.DB == nil || requestPool != h.deps.DB.Pool() {
		return single, nil
	}
	parsed, err := uuid.Parse(storeID)
	if err != nil {
		return single, nil
	}
	branchPool, routed, err := h.deps.Branch.Pool(ctx, parsed)
	if err != nil {
		return nil, errors.New("database cabang tidak bisa dihubungi: " + err.Error())
	}
	if !routed || branchPool == nil || branchPool == requestPool {
		return single, nil
	}
	return []*pgxpool.Pool{branchPool, requestPool}, nil
}

// adminOverrideKey menandai request Administrator: boleh mengoreksi hari yang
// Finance Store-nya sudah ditutup.
type adminOverrideKey struct{}

// applySpendFinance menambah (delta positif) atau membatalkan (delta negatif)
// pengeluaran pada Finance Store. dayID/sectionID dipakai bila baris harinya
// belum ada, supaya id sama di database cabang dan pusat.
func applySpendFinance(ctx context.Context, tx pgx.Tx, s spendRow, delta float64, dayID, sectionID *string) error {
	if s.StoreID == "" || delta == 0 {
		return nil
	}
	var id, section, status string
	err := tx.QueryRow(ctx, `
		SELECT fd.id::text, fd.section_id::text, fd.status FROM finance_store_days fd
		JOIN finance_store_sections sec ON sec.id = fd.section_id
		WHERE sec.store_id = $1::uuid AND fd.day_date = $2::date
		ORDER BY fd.created_at, fd.id LIMIT 1 FOR UPDATE OF fd`, s.StoreID, s.Date).Scan(&id, &section, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		if delta < 0 {
			return nil // baris Finance Store-nya sudah dihapus, tidak ada yang dibatalkan
		}
		if *dayID == "" {
			*dayID = uuid.NewString()
		}
		if *sectionID == "" {
			*sectionID = uuid.NewString()
		}
		if _, err := tx.Exec(ctx, `INSERT INTO finance_store_sections (id, store_id) VALUES ($1::uuid, $2::uuid)`,
			*sectionID, s.StoreID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO finance_store_days (id, tenant_id, section_id, number, day_date, spends, remainder, details, status)
			VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4, $5::date, $6::numeric, -($6::numeric), NULLIF($7,''), 'Open')`,
			*dayID, s.TenantID, *sectionID, "FD-"+s.Date+"-"+(*dayID)[:8], s.Date, delta, s.Description)
		return err
	}
	if err != nil {
		return err
	}
	if status == "Closed" && ctx.Value(adminOverrideKey{}) == nil {
		return errDayClosed
	}
	*dayID, *sectionID = id, section
	_, err = tx.Exec(ctx, `
		UPDATE finance_store_days
		SET spends = spends + $2::numeric, remainder = remainder - $2::numeric, updated_at = now()
		WHERE id = $1::uuid`, id, delta)
	return err
}

func writeSpendError(w http.ResponseWriter, err error) {
	if errors.Is(err, errMovementSpend) {
		writeError(w, http.StatusConflict, "movement_spend", err.Error())
		return
	}
	if errors.Is(err, errTradeSpend) {
		writeError(w, http.StatusConflict, "trade_spend", err.Error())
		return
	}
	if errors.Is(err, errDayClosed) {
		writeError(w, http.StatusConflict, "day_closed", err.Error())
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Daily spend tidak ditemukan.")
		return
	}
	writeError(w, http.StatusInternalServerError, "query_failed", friendlyPGError(err))
}

func loadSpend(ctx context.Context, tx pgx.Tx, id string) (spendRow, error) {
	var s spendRow
	err := tx.QueryRow(ctx, `
		SELECT ds.id::text, ds.section_id::text, COALESCE(sec.store_id::text,''), COALESCE(ds.tenant_id::text,''), ds.number,
			ds.spend_date::text, COALESCE(ds.description,''), COALESCE(ds.category,''), COALESCE(sec.employee_id::text,''),
			COALESCE(ds.employee_name,''), COALESCE(ds.salary_period,''), COALESCE(ds.salary_period_type,''), ds.status,
			COALESCE(ds.proof,''), ds.amount::float8, ds.spooring::float8, ds.salary::float8, ds.total::float8, ds.finance_posted
		FROM daily_spends ds LEFT JOIN daily_spend_sections sec ON sec.id = ds.section_id
		WHERE ds.id = $1::uuid FOR UPDATE OF ds`, id).Scan(&s.ID, &s.SectionID, &s.StoreID, &s.TenantID, &s.Number,
		&s.Date, &s.Description, &s.Category, &s.EmployeeID, &s.EmployeeName, &s.Period, &s.PeriodType, &s.Status,
		&s.Proof, &s.Amount, &s.Spooring, &s.Salary, &s.Total, &s.Posted)
	return s, err
}

func inTx(ctx context.Context, pool *pgxpool.Pool, fn func(pgx.Tx) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (h *Handler) handleCreateDailySpend(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 2<<20)
	if !ok {
		return
	}
	ctx := r.Context()
	s := spendRow{
		ID: uuid.NewString(), SectionID: uuid.NewString(),
		StoreID:  firstNonEmpty(asString(body["store_id"]), claim.StoreID),
		TenantID: tenantFor(claim, body),
		Number:   firstNonEmpty(asString(body["number"]), asString(body["spend_number"])),
		Date:     asString(body["spend_date"]), Description: asString(body["description"]), Category: asString(body["category"]),
		EmployeeID: asString(body["employee_id"]), EmployeeName: asString(body["employee_name"]),
		Period: asString(body["salary_period"]), PeriodType: asString(body["salary_period_type"]),
		Status: firstNonEmpty(asString(body["status"]), "Pending"), Proof: asString(body["proof"]),
		Amount: asFloat(firstAny(body, "amount", "nominal")), Spooring: asFloat(body["spooring"]),
		Salary: asFloat(firstAny(body, "salary", "gaji")), Total: asFloat(body["total"]),
	}
	if s.Total == 0 {
		s.Total = s.Amount + s.Salary
	}
	if !isCentralRole(claim.Role) {
		s.StoreID = firstNonEmpty(claim.StoreID, s.StoreID)
	}
	if s.Date == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Tanggal spend wajib diisi.")
		return
	}
	if s.Category == kepalaTokoCategory {
		if day, err := time.Parse("2006-01-02", s.Date); err != nil || day.Weekday() != time.Saturday {
			writeError(w, http.StatusBadRequest, "validation_error", "Jasa Kepala Toko hanya bisa dibayar hari Sabtu.")
			return
		}
	}
	pools, err := h.spendPools(ctx, pool, s.StoreID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	dayID, daySection := "", ""
	for _, target := range pools {
		// Database cabang lama belum punya kolom pos.
		if _, err := target.Exec(ctx, `ALTER TABLE daily_spends ADD COLUMN IF NOT EXISTS pos text`); err != nil {
			writeSpendError(w, err)
			return
		}
		err := inTx(ctx, target, func(tx pgx.Tx) error {
			// Tenant mengikuti toko, supaya user cabang melihat input dari pusat.
			if s.StoreID != "" {
				var tenant string
				if err := tx.QueryRow(ctx, `SELECT COALESCE(tenant_id::text,'') FROM stores WHERE id = $1::uuid`, s.StoreID).Scan(&tenant); err == nil && tenant != "" {
					s.TenantID = tenant
				} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
					return err
				}
			}
			if s.Number == "" {
				number, err := documentNumber(ctx, tx, s.TenantID, "daily_spend", "DS")
				if err != nil {
					return err
				}
				// Akhiran id: nomor tetap unik walau tiap cabang punya urutan sendiri.
				s.Number = number + "-" + s.ID[:4]
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO daily_spend_sections (id, store_id, employee_id, created_by)
				VALUES ($1::uuid, NULLIF($2,'')::uuid,
					(SELECT id FROM users WHERE id::text = $3), (SELECT id FROM users WHERE id::text = $4))`,
				s.SectionID, s.StoreID, s.EmployeeID, claim.UserID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO daily_spends (id, tenant_id, section_id, number, spend_date, description, amount, spooring, salary,
					salary_period, salary_period_type, total, status, proof, category, employee_name, finance_posted)
				VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4, $5::date, NULLIF($6,''), $7, $8, $9,
					NULLIF($10,''), NULLIF($11,''), $12, $13, NULLIF($14,''), NULLIF($15,''), NULLIF($16,''), true)`,
				s.ID, s.TenantID, s.SectionID, s.Number, s.Date, s.Description, s.Amount, s.Spooring, s.Salary,
				s.Period, s.PeriodType, s.Total, s.Status, s.Proof, s.Category, s.EmployeeName); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE daily_spends SET pos = NULLIF($2,'') WHERE id = $1::uuid`, s.ID, asString(body["pos"])); err != nil {
				return err
			}
			return applySpendFinance(ctx, tx, s, s.Total, &dayID, &daySection)
		})
		if err != nil {
			writeSpendError(w, err)
			return
		}
	}
	h.broadcast("daily-spends.created", map[string]string{"id": s.ID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": s.ID, "number": s.Number})
}

// storeOfSpend mencari toko sebuah daily spend untuk menentukan database tujuan.
func storeOfSpend(ctx context.Context, pool *pgxpool.Pool, id string) (string, error) {
	var storeID string
	err := pool.QueryRow(ctx, `
		SELECT COALESCE(sec.store_id::text,'') FROM daily_spends ds
		LEFT JOIN daily_spend_sections sec ON sec.id = ds.section_id WHERE ds.id = $1::uuid`, id).Scan(&storeID)
	return storeID, err
}

func (h *Handler) handleUpdateDailySpend(w http.ResponseWriter, r *http.Request) {
	pool, claim, body, ok := h.transactionInput(w, r, 2<<20)
	if !ok {
		return
	}
	ctx := r.Context()
	if isAdministrator(claim.Role) {
		ctx = context.WithValue(ctx, adminOverrideKey{}, true)
	}
	id := chi.URLParam(r, "id")
	if visible, err := h.spendVisible(ctx, pool, claim, id); err != nil {
		writeSpendError(w, err)
		return
	} else if !visible {
		writeSpendError(w, pgx.ErrNoRows)
		return
	}
	storeID, err := storeOfSpend(ctx, pool, id)
	if err != nil {
		writeSpendError(w, err)
		return
	}
	pools, err := h.spendPools(ctx, pool, storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	// Pindah toko hanya untuk pusat. Bila cabang memakai database terpisah,
	// pindah antar cabang harus lewat hapus lalu input ulang.
	newStore := asString(body["store_id"])
	if !isCentralRole(claim.Role) || !looksLikeUUID(newStore) {
		newStore = storeID
	}
	if newStore != storeID {
		target, err := h.spendPools(ctx, pool, newStore)
		if err != nil || len(pools) > 1 || len(target) > 1 {
			writeError(w, http.StatusConflict, "store_move", "Daily spend tidak bisa dipindah ke cabang lain. Hapus lalu input ulang di cabang tujuan.")
			return
		}
	}
	dayID, daySection := "", ""
	for _, target := range pools {
		err := inTx(ctx, target, func(tx pgx.Tx) error {
			old, err := loadSpend(ctx, tx, id)
			if errors.Is(err, pgx.ErrNoRows) && target != pools[0] {
				return nil
			}
			if err != nil {
				return err
			}
			if old.Category == movementSpendCategory {
				return errMovementSpend
			}
			if old.Category == tradeSpendCategory {
				return errTradeSpend
			}
			next := old
			next.StoreID = newStore
			for field, key := range map[*string]string{
				&next.Description: "description", &next.Category: "category", &next.EmployeeName: "employee_name",
				&next.Period: "salary_period", &next.PeriodType: "salary_period_type", &next.Status: "status",
				&next.Proof: "proof", &next.Date: "spend_date", &next.Number: "number",
			} {
				if value := asString(body[key]); value != "" {
					*field = value
				}
			}
			for field, key := range map[*float64]string{
				&next.Amount: "amount", &next.Spooring: "spooring", &next.Salary: "salary", &next.Total: "total",
			} {
				if hasAny(body, key) {
					*field = asFloat(body[key])
				}
			}
			if old.Posted {
				if old.StoreID == next.StoreID && old.Date == next.Date {
					if err := applySpendFinance(ctx, tx, next, next.Total-old.Total, &dayID, &daySection); err != nil {
						return err
					}
				} else {
					oldDay, oldSection := "", ""
					if err := applySpendFinance(ctx, tx, old, -old.Total, &oldDay, &oldSection); err != nil {
						return err
					}
					if err := applySpendFinance(ctx, tx, next, next.Total, &dayID, &daySection); err != nil {
						return err
					}
				}
			}
			if _, err := tx.Exec(ctx, `UPDATE daily_spend_sections SET store_id = NULLIF($2,'')::uuid WHERE id = $1::uuid`, next.SectionID, next.StoreID); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `
				UPDATE daily_spends SET number = $2, spend_date = $3::date, description = NULLIF($4,''), amount = $5, spooring = $6,
					salary = $7, total = $8, salary_period = NULLIF($9,''), salary_period_type = NULLIF($10,''), status = $11,
					proof = NULLIF($12,''), category = NULLIF($13,''), employee_name = NULLIF($14,''), updated_at = now()
				WHERE id = $1::uuid`, id, next.Number, next.Date, next.Description, next.Amount, next.Spooring,
				next.Salary, next.Total, next.Period, next.PeriodType, next.Status, next.Proof, next.Category, next.EmployeeName)
			return err
		})
		if err != nil {
			writeSpendError(w, err)
			return
		}
	}
	h.broadcast("daily-spends.updated", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleDeleteDailySpend(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	ctx := r.Context()
	id := chi.URLParam(r, "id")
	claim, _ := claims(r)
	if claim != nil && isAdministrator(claim.Role) {
		ctx = context.WithValue(ctx, adminOverrideKey{}, true)
	}
	if visible, err := h.spendVisible(ctx, pool, claim, id); err != nil {
		writeSpendError(w, err)
		return
	} else if !visible {
		writeSpendError(w, pgx.ErrNoRows)
		return
	}
	storeID, err := storeOfSpend(ctx, pool, id)
	if err != nil {
		writeSpendError(w, err)
		return
	}
	pools, err := h.spendPools(ctx, pool, storeID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "branch_unavailable", err.Error())
		return
	}
	dayID, daySection := "", ""
	for _, target := range pools {
		err := inTx(ctx, target, func(tx pgx.Tx) error {
			old, err := loadSpend(ctx, tx, id)
			if errors.Is(err, pgx.ErrNoRows) && target != pools[0] {
				return nil
			}
			if err != nil {
				return err
			}
			if old.Category == movementSpendCategory {
				return errMovementSpend
			}
			if old.Category == tradeSpendCategory {
				return errTradeSpend
			}
			if old.Posted {
				if err := applySpendFinance(ctx, tx, old, -old.Total, &dayID, &daySection); err != nil {
					return err
				}
			}
			_, err = tx.Exec(ctx, `DELETE FROM daily_spends WHERE id = $1::uuid`, id)
			return err
		})
		if err != nil {
			writeSpendError(w, err)
			return
		}
	}
	h.broadcast("daily-spends.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
