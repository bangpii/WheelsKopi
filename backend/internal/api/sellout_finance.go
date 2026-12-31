package api

// Uang Sellout masuk Finance Store saat bon dijadikan invoice. Dicatat di server,
// satu transaksi dengan perubahan status. sellouts.finance_amount menyimpan angka
// yang sudah masuk, supaya tidak dobel dan bisa dikoreksi saat diubah/dihapus.

import (
	"context"
	"errors"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var selloutFinanceColumns sync.Map // pool -> true

// ensureSelloutFinance menambah kolom di database yang belum dimigrasi (termasuk cabang).
func ensureSelloutFinance(ctx context.Context, pools ...*pgxpool.Pool) error {
	for _, p := range pools {
		if _, done := selloutFinanceColumns.Load(p); done {
			continue
		}
		if _, err := p.Exec(ctx, `ALTER TABLE sellouts ADD COLUMN IF NOT EXISTS finance_amount numeric(18,2)`); err != nil {
			return err
		}
		selloutFinanceColumns.Store(p, true)
	}

	return nil
}

// selloutMoney: posisi satu sellout terhadap Finance Store.
type selloutMoney struct {
	TenantID, StoreID, Date, Status string
	Total                           float64
	Posted                          *float64 // nil = belum masuk Finance Store
}

func loadSelloutMoney(ctx context.Context, tx pgx.Tx, id string) (selloutMoney, error) {
	var m selloutMoney
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(so.tenant_id::text,''), COALESCE(sec.store_id::text,''), so.sellout_date::text, so.status,
			so.total::float8, so.finance_amount::float8
		FROM sellouts so JOIN sellout_sections sec ON sec.id = so.section_id
		WHERE so.id = $1::uuid`, id).Scan(&m.TenantID, &m.StoreID, &m.Date, &m.Status, &m.Total, &m.Posted)

	return m, err
}

// selloutDay: id baris hari, sama di database cabang dan pusat bila baru dibuat.
type selloutDay struct{ dayID, sectionID string }

// applySalesFinance menambah (atau mengurangi) Sales, Payment, dan Sisa.
func applySalesFinance(ctx context.Context, tx pgx.Tx, m selloutMoney, delta float64, ids *selloutDay) error {
	if m.StoreID == "" || delta == 0 {
		return nil
	}
	var id, status string
	err := tx.QueryRow(ctx, `
		SELECT fd.id::text, fd.status FROM finance_store_days fd
		JOIN finance_store_sections sec ON sec.id = fd.section_id
		WHERE sec.store_id = $1::uuid AND fd.day_date = $2::date
		ORDER BY fd.created_at, fd.id LIMIT 1 FOR UPDATE OF fd`, m.StoreID, m.Date).Scan(&id, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		if delta < 0 {
			return nil
		}
		if ids.dayID == "" {
			ids.dayID, ids.sectionID = uuid.NewString(), uuid.NewString()
		}
		if _, err := tx.Exec(ctx, `INSERT INTO finance_store_sections (id, store_id) VALUES ($1::uuid, $2::uuid)`,
			ids.sectionID, m.StoreID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO finance_store_days (id, tenant_id, section_id, number, day_date, payments, sales, remainder, details, status)
			VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4, $5::date, $6::numeric, $6::numeric, $6::numeric, 'Invoice Sellout', 'Open')`,
			ids.dayID, m.TenantID, ids.sectionID, "FD-"+m.Date+"-"+ids.dayID[:8], m.Date, delta)

		return err
	}
	if err != nil {
		return err
	}
	if status == "Closed" && ctx.Value(adminOverrideKey{}) == nil {
		return errDayClosed
	}
	_, err = tx.Exec(ctx, `UPDATE finance_store_days
		SET sales = sales + $2::numeric, payments = payments + $2::numeric, remainder = remainder + $2::numeric, updated_at = now()
		WHERE id = $1::uuid`, id, delta)

	return err
}

// syncSelloutFinance menyamakan Finance Store setelah sellout diubah. issue =
// uangnya harus masuk sekarang (bon baru dijadikan invoice, atau dikirim ulang).
func syncSelloutFinance(ctx context.Context, tx pgx.Tx, id string, before selloutMoney, issue bool, ids *selloutDay) error {
	now, err := loadSelloutMoney(ctx, tx, id)
	if err != nil {
		return err
	}
	if before.Posted == nil && !issue {
		return nil
	}
	posted := 0.0
	if before.Posted != nil {
		posted = *before.Posted
	}
	if before.StoreID == now.StoreID && before.Date == now.Date {
		err = applySalesFinance(ctx, tx, now, now.Total-posted, ids)
	} else {
		if err = applySalesFinance(ctx, tx, before, -posted, &selloutDay{}); err == nil {
			err = applySalesFinance(ctx, tx, now, now.Total, ids)
		}
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE sellouts SET finance_amount = $2::numeric WHERE id = $1::uuid`, id, now.Total)

	return err
}
