package api

// Barang & jasa tambahan pada bon Tukar Tambah (kolom trades.extras).

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
)

type tradeExtra struct {
	Kind         string  `json:"kind"` // "barang" atau "jasa"
	ProductID    string  `json:"productId"`
	Name         string  `json:"name"`
	Qty          int     `json:"qty"`
	Price        float64 `json:"price"`
	MechanicID   string  `json:"mechanicId"`
	MechanicName string  `json:"mechanicName"`
	Bonus        float64 `json:"bonus"`
}

var errExtra = errors.New("Barang/jasa tambahan belum lengkap. Spooring wajib memilih mekanik.")

func extrasTotal(list []tradeExtra) (total float64) {
	for _, e := range list {
		total += float64(e.Qty) * e.Price
	}
	return total
}

// parseExtras memeriksa input dan menghitung bonus mekanik seperti Sellout.
// Bonus lama dipertahankan bila jasa, mekanik, dan jumlahnya tidak berubah.
func parseExtras(ctx context.Context, tx pgx.Tx, value any, old []tradeExtra) ([]tradeExtra, error) {
	list := []tradeExtra{}
	if value == nil {
		return list, nil
	}
	if err := json.Unmarshal([]byte(jsonValue(value)), &list); err != nil {
		return nil, errExtra
	}
	for i := range list {
		e := &list[i]
		e.Name, e.Bonus = strings.TrimSpace(e.Name), 0
		if e.Qty <= 0 || e.Price < 0 || e.Name == "" {
			return nil, errExtra
		}
		if e.Kind == "barang" {
			if !looksLikeUUID(e.ProductID) {
				return nil, errExtra
			}
			e.MechanicID, e.MechanicName = "", ""
			continue
		}
		e.Kind, e.ProductID = "jasa", ""
		if !isSpooring(e.Name) {
			e.MechanicID, e.MechanicName = "", ""
			continue
		}
		if !looksLikeUUID(e.MechanicID) {
			return nil, errExtra
		}
		for _, prev := range old {
			if prev.Name == e.Name && prev.MechanicID == e.MechanicID && prev.Qty == e.Qty {
				e.Bonus = prev.Bonus
			}
		}
		if e.Bonus > 0 {
			continue
		}
		var rate float64
		if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(mechanic_bonus), 0)::float8 FROM services WHERE lower(name) = lower($1)`, e.Name).Scan(&rate); err != nil {
			return nil, err
		}
		if rate == 0 {
			rate = defaultMechanicBonus(e.Name)
		}
		e.Bonus = rate * float64(e.Qty)
	}
	return list, nil
}

func sellExtras(ctx context.Context, tx pgx.Tx, tenantID, storeID, number, userID string, list []tradeExtra) error {
	for _, e := range list {
		if e.Kind != "barang" {
			continue
		}
		if err := sellStock(ctx, tx, tenantID, storeID, e.ProductID, e.Qty, number, userID, "Tukar Tambah"); err != nil {
			return err
		}
	}
	return nil
}

func returnExtras(ctx context.Context, tx pgx.Tx, tenantID, storeID, number, userID string, list []tradeExtra) error {
	for _, e := range list {
		if e.Kind != "barang" {
			continue
		}
		source := stockSourceStore(ctx, tx, number, e.ProductID, storeID)
		if err := adjustStock(ctx, tx, tenantID, source, e.ProductID, e.Qty, number, userID, "Batal Tukar Tambah", false); err != nil {
			return err
		}
	}
	return nil
}
