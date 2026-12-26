package api

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type mechanicLine struct {
	name     string
	qty      int
	price    float64
	id       string
	mechanic string
}

// assignMechanics menyimpan mekanik di setiap item jasa. Bonus = qty x bonus
// jasa di master Service pada saat mekanik dipilih; bila mekaniknya tidak
// berubah, bonus yang sudah tersimpan dipertahankan.
func assignMechanics(ctx context.Context, tx pgx.Tx, selloutID string, lines []mechanicLine) error {
	used := []string{}
	for _, l := range lines {
		id := l.id
		if !looksLikeUUID(id) {
			id = ""
		}
		var itemID, previous string
		var bonus float64
		err := tx.QueryRow(ctx, `
			SELECT id::text, COALESCE(mechanic_id::text, ''), bonus::float8 FROM sellout_items
			WHERE sellout_id = $1::uuid AND item_kind = 'jasa' AND name = $2 AND qty = $3 AND price = $4::numeric
				AND NOT (id::text = ANY($5))
			ORDER BY (COALESCE(mechanic_id::text, '') = $6) DESC, id LIMIT 1`,
			selloutID, l.name, l.qty, l.price, used, id).Scan(&itemID, &previous, &bonus)
		if err == pgx.ErrNoRows {
			continue
		}
		if err != nil {
			return err
		}
		used = append(used, itemID)
		// Jasa random tidak boleh diberi nama karyawan baru. Data lama yang
		// sudah terlanjur punya mekanik dibiarkan.
		if !isSpooring(l.name) && previous != id {
			id, l.mechanic = "", ""
		}
		if id != "" && previous == id && bonus > 0 {
			continue
		}
		bonus = 0
		if id != "" {
			if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(mechanic_bonus), 0)::float8 FROM services WHERE lower(name) = lower($1)`, l.name).Scan(&bonus); err != nil {
				return err
			}
			if bonus == 0 {
				bonus = defaultMechanicBonus(l.name)
			}
		}
		if _, err := tx.Exec(ctx, `
			UPDATE sellout_items SET mechanic_id = NULLIF($2,'')::uuid, mechanic_name = NULLIF($3,''), bonus = $4::numeric
			WHERE id = $1::uuid`, itemID, id, l.mechanic, bonus*float64(l.qty)); err != nil {
			return err
		}
	}
	return nil
}
