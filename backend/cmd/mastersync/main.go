// Command mastersync menyamakan Merek, Tipe, Ring & Kategori yang SUDAH ADA di
// pusat dan semua cabang (cukup dijalankan sekali). BACKUP database dulu.
//
//	go run ./cmd/mastersync -dry   # hanya melihat jumlah data
//	go run ./cmd/mastersync        # gabungkan dan samakan
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/branch"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/database"
)

type category struct {
	ID, Name, Slug, Kind string
	Sort                 int
}
type brand struct {
	ID, Kind, Name string
	Sort           int
}
type brandType struct {
	ID, BrandID, Name string
	Sort              int
}
type ring struct {
	ID, Size string
	Sort     int
}

// master menampung daftar gabungan; alias memetakan id kategori kembar ke id utama.
type master struct {
	categories []category
	brands     []brand
	types      []brandType
	rings      []ring

	seen          map[string]string
	categoryAlias map[string]string
	brandAlias    map[string]string
}

func key(parts ...string) string {
	for i := range parts {
		parts[i] = strings.ToLower(strings.TrimSpace(parts[i]))
	}
	return strings.Join(parts, "|")
}

// claim mengembalikan id utama untuk sebuah nilai, dan true bila nilai itu baru.
func (m *master) claim(value, id string) (string, bool) {
	if first, ok := m.seen[value]; ok {
		return first, false
	}
	m.seen[value] = id
	return id, true
}

func read[T any](ctx context.Context, pool *pgxpool.Pool, query string) ([]T, error) {
	rows, err := pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[T])
}

func (m *master) collect(ctx context.Context, pool *pgxpool.Pool) error {
	categories, err := read[category](ctx, pool, `SELECT id::text, name, slug, COALESCE(kind::text, 'Others'), sort_order FROM product_categories ORDER BY created_at, id`)
	if err != nil {
		return err
	}
	for _, row := range categories {
		first, isNew := m.claim(key("category", row.Kind, row.Name), row.ID)
		if isNew {
			m.categories = append(m.categories, row)
		} else if first != row.ID {
			m.categoryAlias[row.ID] = first
		}
	}

	brands, err := read[brand](ctx, pool, `SELECT id::text, kind, name, sort_order FROM product_brands ORDER BY created_at, id`)
	if err != nil {
		return err
	}
	for _, row := range brands {
		first, isNew := m.claim(key("brand", row.Kind, row.Name), row.ID)
		m.brandAlias[row.ID] = first
		if isNew {
			m.brands = append(m.brands, row)
		}
	}

	types, err := read[brandType](ctx, pool, `SELECT id::text, brand_id::text, name, sort_order FROM product_brand_types ORDER BY created_at, id`)
	if err != nil {
		return err
	}
	for _, row := range types {
		if canonical, ok := m.brandAlias[row.BrandID]; ok {
			row.BrandID = canonical
		}
		if _, isNew := m.claim(key("type", row.BrandID, row.Name), row.ID); isNew {
			m.types = append(m.types, row)
		}
	}

	rings, err := read[ring](ctx, pool, `SELECT id::text, size, sort_order FROM product_rings ORDER BY created_at, id`)
	if err != nil {
		return err
	}
	for _, row := range rings {
		if _, isNew := m.claim(key("ring", row.Size), row.ID); isNew {
			m.rings = append(m.rings, row)
		}
	}
	return nil
}

// apply membuat isi satu database sama dengan daftar gabungan, dalam satu transaksi.
func (m *master) apply(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var failed error
	exec := func(query string, args ...any) {
		if failed == nil {
			_, failed = tx.Exec(ctx, query, args...)
		}
	}

	for _, c := range m.categories {
		exec(`UPDATE product_categories SET tenant_id = NULL, name = $2, sort_order = $3 WHERE id = $1::uuid`, c.ID, c.Name, c.Sort)
		exec(`INSERT INTO product_categories (id, name, slug, kind, sort_order)
			SELECT $1::uuid, $2, $3, $4, $5 WHERE NOT EXISTS (SELECT 1 FROM product_categories WHERE id = $1::uuid)`,
			c.ID, c.Name, c.Slug, c.Kind, c.Sort)
	}
	// Produk dipindahkan ke kategori utama sebelum kategori kembarnya dihapus.
	for old, canonical := range m.categoryAlias {
		exec(`UPDATE products SET category_id = $2::uuid WHERE category_id = $1::uuid`, old, canonical)
		exec(`UPDATE product_categories SET parent_id = $2::uuid WHERE parent_id = $1::uuid`, old, canonical)
		exec(`DELETE FROM product_categories WHERE id = $1::uuid`, old)
	}

	// Merek, tipe, dan ring tidak dirujuk tabel lain (produk menyimpan teksnya),
	// jadi aman ditulis ulang.
	exec(`DELETE FROM product_brand_types`)
	exec(`DELETE FROM product_brands`)
	exec(`DELETE FROM product_rings`)
	for _, b := range m.brands {
		exec(`INSERT INTO product_brands (id, kind, name, sort_order) VALUES ($1::uuid, $2, $3, $4)`, b.ID, b.Kind, b.Name, b.Sort)
	}
	for _, t := range m.types {
		exec(`INSERT INTO product_brand_types (id, brand_id, name, sort_order) VALUES ($1::uuid, $2::uuid, $3, $4)`, t.ID, t.BrandID, t.Name, t.Sort)
	}
	for _, r := range m.rings {
		exec(`INSERT INTO product_rings (id, size, sort_order) VALUES ($1::uuid, $2, $3)`, r.ID, r.Size, r.Sort)
	}

	if failed != nil {
		return failed
	}
	return tx.Commit(ctx)
}

func fatal(label string, err error) {
	fmt.Fprintf(os.Stderr, "%s: %v\n", label, err)
	os.Exit(1)
}

func main() {
	dry := flag.Bool("dry", false, "hanya tampilkan jumlah data, tanpa mengubah apa pun")
	flag.Parse()

	cfg := config.Load()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	db, err := database.New(ctx, cfg.DatabaseURL, cfg.DBMaxConns, cfg.DBMinConns, cfg.DatabaseSchema)
	if err != nil {
		fatal("koneksi database pusat", err)
	}
	defer db.Close()

	manager := branch.New(db.Pool(), cfg.DatabaseURL, cfg.Branch, cfg.MigrationsPath, slog.Default())
	defer manager.Close()

	pools := []*pgxpool.Pool{db.Pool()}
	names := []string{"Pusat"}
	if strings.EqualFold(cfg.Branch.Mode, "database") {
		branches, err := manager.List(ctx)
		if err != nil {
			fatal("baca daftar cabang", err)
		}
		for _, info := range branches {
			if info.Status != "active" {
				continue
			}
			storeID, err := uuid.Parse(info.StoreID)
			if err != nil {
				fatal("id cabang", err)
			}
			pool, routed, err := manager.Pool(ctx, storeID)
			if err != nil {
				fatal("koneksi cabang "+info.DatabaseName, err)
			}
			if routed {
				pools = append(pools, pool)
				names = append(names, info.DatabaseName)
			}
		}
	}

	merged := &master{seen: map[string]string{}, categoryAlias: map[string]string{}, brandAlias: map[string]string{}}
	// Semua database harus terbaca dulu; bila satu gagal, tidak ada yang diubah.
	for i, pool := range pools {
		if err := merged.collect(ctx, pool); err != nil {
			fatal("baca "+names[i], err)
		}
	}
	fmt.Printf("Gabungan dari %d database: %d kategori, %d merek, %d tipe, %d ring\n",
		len(pools), len(merged.categories), len(merged.brands), len(merged.types), len(merged.rings))
	if *dry {
		return
	}

	for i, pool := range pools {
		if err := merged.apply(ctx, pool); err != nil {
			fatal("samakan "+names[i]+" (aman dijalankan ulang)", err)
		}
		fmt.Println("✓ " + names[i])
	}
}
