package api

// Barang bekas yang nilainya melebihi belanja pelanggan: selisihnya dibayar toko
// dan dicatat di Daily Spend pada pos sesuai kategori barang bekas.

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Baris dengan kategori ini hanya berubah lewat menu Tukar Tambah.
const tradeSpendCategory = "Tukar Tambah"

var errTradeSpend = errors.New("Daily Spend ini berasal dari Tukar Tambah. Ubah lewat menu Sellout Tukar Tambah.")

// cashIn = uang dari pelanggan, cashOut = uang dari toko. Salah satunya selalu 0.
func cashIn(net float64) float64  { return max(net, 0) }
func cashOut(net float64) float64 { return max(-net, 0) }

// syncTradeSpend membuat, mengubah, atau menghapus Daily Spend milik satu Tukar
// Tambah sehingga nilainya sama dengan amount. Finance Store ikut disesuaikan.
func syncTradeSpend(ctx context.Context, tx pgx.Tx, tradeID, tenantID, storeID, date, userID string, amount float64) error {
	var spendID, pos, description string
	if err := tx.QueryRow(ctx, `SELECT COALESCE(spend_id::text,''), COALESCE(used_category,''),
			'Tukar Tambah ' || COALESCE(manual_bon, bon_number) || ' - ' || COALESCE(used_name, product)
		FROM trades WHERE id = $1::uuid`, tradeID).Scan(&spendID, &pos, &description); err != nil {
		return err
	}
	dayID, sectionID := "", ""
	if spendID != "" {
		old, err := loadSpend(ctx, tx, spendID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			spendID = ""
		case err != nil:
			return err
		case amount <= 0:
			if err := applySpendFinance(ctx, tx, old, -old.Total, &dayID, &sectionID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `DELETE FROM daily_spend_sections WHERE id = $1::uuid`, old.SectionID); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `UPDATE trades SET spend_id = NULL WHERE id = $1::uuid`, tradeID)
			return err
		default:
			if err := applySpendFinance(ctx, tx, old, amount-old.Total, &dayID, &sectionID); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `UPDATE daily_spends SET amount = $2, total = $2, pos = $3, description = $4, updated_at = now()
				WHERE id = $1::uuid`, spendID, amount, pos, description)
			return err
		}
	}
	if amount <= 0 {
		return nil
	}
	spend := spendRow{ID: uuid.NewString(), SectionID: uuid.NewString(), StoreID: storeID, TenantID: tenantID,
		Date: date, Description: description, Total: amount}
	number, err := documentNumber(ctx, tx, tenantID, "daily_spend", "DS")
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO daily_spend_sections (id, store_id, created_by) VALUES ($1::uuid, $2::uuid, (SELECT id FROM users WHERE id::text = $3))`,
		spend.SectionID, storeID, userID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO daily_spends (id, tenant_id, section_id, number, spend_date, description, amount, total, status, category, pos, finance_posted)
		VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4, $5::date, $6, $7, $7, 'Approved', $8, $9, true)`,
		spend.ID, tenantID, spend.SectionID, number+"-"+spend.ID[:4], date, description, amount, tradeSpendCategory, pos); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE trades SET spend_id = $2::uuid WHERE id = $1::uuid`, tradeID, spend.ID); err != nil {
		return err
	}
	return applySpendFinance(ctx, tx, spend, amount, &dayID, &sectionID)
}
