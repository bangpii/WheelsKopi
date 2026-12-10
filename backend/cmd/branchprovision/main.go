// Command branchprovision menyiapkan database fisik untuk setiap cabang
// (mode BRANCH_DB_MODE=database). Jalankan dari folder backend/:
//
//	make provision-branches-dry          # lihat daftar store
//	make provision-branches              # provisioning semua store
//	make provision-branches store=WK-MDN-01
//
// Aman dijalankan berulang: database yang sudah ada tidak dibuat ulang dan
// penyalinan master memakai ON CONFLICT DO NOTHING. Handler API belum
// diarahkan ke pool cabang, jadi menjalankan ini tidak mengubah data live.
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
	"github.com/joho/godotenv"

	"wheelskopi-backend/internal/branch"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/database"
)

type storeRow struct {
	ID         uuid.UUID
	TenantID   uuid.UUID
	TenantSlug string
	Code       string
	Name       string
}

func main() {
	_ = godotenv.Load()

	cfg := config.Load()

	if !strings.EqualFold(cfg.Branch.Mode, "database") {
		fmt.Fprintf(os.Stderr, "BRANCH_DB_MODE=%q. Backfill ini hanya untuk mode database.\n", cfg.Branch.Mode)
		fmt.Fprintln(os.Stderr, "Set BRANCH_DB_MODE=database di backend/.env lalu jalankan lagi.")
		os.Exit(1)
	}
	if strings.TrimSpace(cfg.Branch.ProvisionURL) == "" {
		fmt.Fprintln(os.Stderr, "PROVISION_DATABASE_URL belum diisi di backend/.env")
		os.Exit(1)
	}

	only := flag.String("store", "", "provision satu store (kode atau UUID). Kosong = semua store")
	dry := flag.Bool("dry", false, "tampilkan daftar store tanpa menjalankan provisioning")
	includePusat := flag.Bool("include-pusat", false, "ikut provisioning tenant pusat (default: dilewati)")
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	ctx := context.Background()

	db, err := database.New(ctx, cfg.DatabaseURL, cfg.DBMaxConns, cfg.DBMinConns, cfg.DatabaseSchema)
	if err != nil {
		fatal("koneksi database pusat", err)
	}
	defer db.Close()

	stores, err := loadStores(ctx, db, *only)
	if err != nil {
		fatal("baca daftar store", err)
	}
	if len(stores) == 0 {
		fmt.Println("Tidak ada store yang cocok.")
		return
	}

	fmt.Printf("Mode cabang: %s • prefix: %s • target: %d store\n\n", cfg.Branch.Mode, cfg.Branch.Prefix, len(stores))

	if *dry {
		for _, st := range stores {
			label := "•"
			if isPusat(st) && !*includePusat {
				label = "–"
			}
			verb := "provision"
			if isPusat(st) && !*includePusat {
				verb = "dilewati (pusat)"
			}
			fmt.Printf("%s %s (%s) id=%s → %s\n", label, st.Name, st.Code, st.ID, verb)
		}
		return
	}

	manager := branch.New(db.Pool(), cfg.DatabaseURL, cfg.Branch, cfg.MigrationsPath, logger)
	defer manager.Close()

	failed := 0
	skipped := 0

	for _, st := range stores {
		if isPusat(st) && !*includePusat {
			skipped++
			fmt.Printf("– %s (%s): dilewati (tenant pusat)\n", st.Name, st.Code)
			continue
		}

		if st.TenantID == uuid.Nil {
			fmt.Printf("✗ %s (%s): tenant_id kosong, dilewati\n", st.Name, st.Code)
			failed++
			continue
		}

		provisionCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
		info, provErr := manager.Provision(provisionCtx, st.TenantID, st.ID, st.Code, st.Name)
		cancel()

		if provErr != nil {
			failed++
			fmt.Printf("✗ %s (%s): %v\n", st.Name, st.Code, provErr)
			continue
		}

		fmt.Printf("✓ %s (%s) → %s [%s]\n", st.Name, st.Code, info.DatabaseName, info.Status)
	}

	fmt.Println()

	if failed > 0 {
		fmt.Printf("Selesai dengan %d kegagalan, %d dilewati, dari %d store.\n", failed, skipped, len(stores))
		os.Exit(1)
	}

	fmt.Printf("Selesai: %d store siap, %d dilewati.\n", len(stores)-skipped, skipped)
}

func isPusat(st storeRow) bool {
	return strings.EqualFold(strings.TrimSpace(st.TenantSlug), "pusat")
}

func loadStores(ctx context.Context, db *database.DB, only string) ([]storeRow, error) {
	query := `SELECT s.id, COALESCE(s.tenant_id::text, ''), COALESCE(s.code, ''), s.store_name,
	                 COALESCE((SELECT t.slug FROM tenants t WHERE t.id = s.tenant_id), '')
	          FROM stores s`
	args := []any{}

	if only != "" {
		if parsed, err := uuid.Parse(only); err == nil {
			query += ` WHERE s.id = $1`
			args = append(args, parsed)
		} else {
			query += ` WHERE lower(s.code) = lower($1)`
			args = append(args, only)
		}
	}

	query += ` ORDER BY s.created_at`

	rows, err := db.Pool().Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var stores []storeRow

	for rows.Next() {
		var (
			st       storeRow
			tenantID string
		)

		if err := rows.Scan(&st.ID, &tenantID, &st.Code, &st.Name, &st.TenantSlug); err != nil {
			return nil, err
		}

		if tenantID != "" {
			parsed, perr := uuid.Parse(tenantID)
			if perr != nil {
				return nil, perr
			}
			st.TenantID = parsed
		}

		stores = append(stores, st)
	}

	return stores, rows.Err()
}

func fatal(label string, err error) {
	fmt.Fprintf(os.Stderr, "%s: %v\n", label, err)
	os.Exit(1)
}
