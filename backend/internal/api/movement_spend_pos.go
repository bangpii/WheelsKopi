package api

// Pembayaran movement masuk Daily Spend pada pos sesuai kategori barangnya
// (Ban, Velg, Non Velg, Sorted). Pos-nya sama dengan accountOf di
// lib/sales-account.ts.

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Urutan pos; dipakai juga saat menghapus baris saat pembayaran dibatalkan.
var spendPosKeys = []string{"ban", "velg", "nonvelg", "sorted"}

type posAmount struct {
	Pos    string
	Amount float64
}

func spendPosOf(kind, subCategory string) string {
	isKind := func(name string) bool { return strings.EqualFold(strings.TrimSpace(kind), name) }
	switch {
	case !isKind("Ban") && strings.EqualFold(strings.TrimSpace(subCategory), "velg"):
		return "velg"
	case isKind("Sorted"):
		return "sorted"
	case isKind("Ban"):
		return "ban"
	}
	return "nonvelg"
}

// splitByPos membagi satu pembayaran ke pos barang. Uang melunasi barang
// sesuai urutan di movement (sama seperti kolom Terjual): before = total
// pembayaran sebelumnya, amount = nominal pembayaran ini.
// posList[i] adalah pos untuk items[i].
func splitByPos(items []transferItem, posList []string, before, amount float64) []posAmount {
	cents := func(v float64) int64 { return int64(math.Round(v * 100)) }
	from, to := cents(before), cents(before+amount)
	sums := map[string]int64{}
	order := []string{}
	add := func(pos string, value int64) {
		if _, seen := sums[pos]; !seen {
			order = append(order, pos)
		}
		sums[pos] += value
	}
	var start, used int64
	for i, item := range items {
		end := start + cents(item.Price)*int64(item.Qty)
		if part := min(to, end) - max(from, start); part > 0 {
			add(posList[i], part)
			used += part
		}
		start = end
	}
	// Sisa di luar nilai barang (mis. movement diubah) ikut pos barang terakhir.
	if rest := to - from - used; rest > 0 && len(posList) > 0 {
		add(posList[len(posList)-1], rest)
	}
	out := make([]posAmount, 0, len(order))
	for _, pos := range order {
		out = append(out, posAmount{Pos: pos, Amount: float64(sums[pos]) / 100})
	}
	return out
}

// itemSpendPos membaca kategori tiap barang dari produk cabang pemberi.
func itemSpendPos(ctx context.Context, pool *pgxpool.Pool, items []transferItem) ([]string, error) {
	out := make([]string, len(items))
	for i, item := range items {
		var raw []byte
		err := pool.QueryRow(ctx, `SELECT row_to_json(p) FROM products p WHERE p.id::text = $1`, item.ProductID).Scan(&raw)
		if errors.Is(err, pgx.ErrNoRows) {
			out[i] = spendPosOf(item.Kind, "")
			continue
		}
		if err != nil {
			return nil, err
		}
		row := map[string]any{}
		if err := json.Unmarshal(raw, &row); err != nil {
			return nil, err
		}
		meta, _ := row["meta"].(map[string]any)
		out[i] = spendPosOf(
			firstNonEmpty(asString(row["kind"]), item.Kind),
			firstNonEmpty(asString(row["sub_category"]), asString(meta["subKategori"])),
		)
	}
	return out, nil
}
