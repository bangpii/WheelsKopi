package api

// No. bon manual dan foto barang bekas pada Tukar Tambah.

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	maxTradePhotos    = 6
	maxTradePhotoLen  = 2 << 20
	maxTradeBodyBytes = 14 << 20
)

const tradeColumnsSQL = `ALTER TABLE trades
	ADD COLUMN IF NOT EXISTS manual_bon text,
	ADD COLUMN IF NOT EXISTS invoiced_at timestamptz,
	ADD COLUMN IF NOT EXISTS used_category text,
	ADD COLUMN IF NOT EXISTS used_name text,
	ADD COLUMN IF NOT EXISTS used_qty int,
	ADD COLUMN IF NOT EXISTS spend_id uuid,
	ADD COLUMN IF NOT EXISTS payment_method text,
	ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE daily_spends ADD COLUMN IF NOT EXISTS pos text`

var (
	errTradeBon   = errors.New("No. Bon wajib diisi.")
	errTradeUsed  = errors.New("Kategori dan nama barang bekas wajib diisi.")
	errTradePhoto = errors.New("Foto tidak valid: maksimal 6 foto, masing-masing maksimal 2MB.")
	tradeColumns  sync.Map // pool -> true
)

// ensureTradeColumns menambah kolom di database yang belum dimigrasi (termasuk cabang).
func (h *Handler) ensureTradeColumns(ctx context.Context, pool *pgxpool.Pool) error {
	pools := []*pgxpool.Pool{pool}
	if h.deps.DB != nil && h.deps.DB.Pool() != nil && h.deps.DB.Pool() != pool {
		pools = append(pools, h.deps.DB.Pool())
	}
	for _, p := range pools {
		if _, done := tradeColumns.Load(p); done {
			continue
		}
		if _, err := p.Exec(ctx, tradeColumnsSQL); err != nil {
			return err
		}
		tradeColumns.Store(p, true)
	}

	return nil
}

// usedGoods membaca kategori dan nama barang bekas; boleh beda dari barang baru.
func usedGoods(body map[string]any) (category, name string, err error) {
	category = asString(body["used_category"])
	name = strings.TrimSpace(asString(body["used_name"]))
	switch category {
	case "ban", "velg", "nonvelg", "sorted":
	default:
		return "", "", errTradeUsed
	}
	if name == "" || len(name) > 150 {
		return "", "", errTradeUsed
	}
	return category, name, nil
}

// payMethod: cara pelanggan membayar selisih ("tf"/"cash"); kosong bila tidak dikirim.
func payMethod(body map[string]any) (string, error) {
	switch method := asString(body["payment_method"]); method {
	case "", "tf", "cash":
		return method, nil
	}
	return "", errors.New("Metode pembayaran harus TF atau Cash.")
}

func tradeAttachments(body map[string]any) (string, []string, error) {
	bon := strings.TrimSpace(asString(body["manual_bon"]))
	if len(bon) > 60 {
		return "", nil, errors.New("No. Bon maksimal 60 karakter.")
	}
	photos := []string{}
	if body["photos"] != nil {
		if err := json.Unmarshal([]byte(jsonValue(body["photos"])), &photos); err != nil || len(photos) > maxTradePhotos {
			return "", nil, errTradePhoto
		}
	}
	for _, photo := range photos {
		if len(photo) > maxTradePhotoLen || (!strings.HasPrefix(photo, "https://") && !strings.HasPrefix(photo, "data:image/")) {
			return "", nil, errTradePhoto
		}
	}

	return bon, photos, nil
}
