package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"

	"github.com/google/uuid"
	"github.com/joho/godotenv"

	"wheelskopi-backend/internal/branch"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/database"
	"wheelskopi-backend/internal/secure"
	"wheelskopi-backend/internal/store"
)

// Tabel yang perlu disalin agar akun owner cabang bisa dipakai di database cabang.
var syncTables = []string{"tenants", "stores", "roles", "permissions", "role_permissions", "users"}

func main() {
	// .env dibaca dari working directory (jalankan dari folder backend/).
	_ = godotenv.Load()

	cfg := config.Load()
	logger := slog.Default()
	ctx := context.Background()

	if cfg.AESKey == "" {
		logger.Error("AES_KEY belum diisi; password owner tidak bisa di-reveal")
		os.Exit(1)
	}

	db, err := database.New(ctx, cfg.DatabaseURL, cfg.DBMaxConns, cfg.DBMinConns, cfg.DatabaseSchema)
	if err != nil {
		logger.Error("koneksi database pusat gagal", "err", err)
		os.Exit(1)
	}
	defer db.Close()

	cipher, err := secure.NewCipher(cfg.AESKey)
	if err != nil {
		logger.Error("AES_KEY tidak valid", "err", err)
		os.Exit(1)
	}

	branchManager := branch.New(db.Pool(), cfg.DatabaseURL, cfg.Branch, cfg.MigrationsPath, logger)
	svc := store.NewService(store.NewRepository(db.Pool()), branchManager, cipher, nil, logger)

	rows, err := db.Pool().Query(ctx, `
		SELECT s.id::text, s.store_name
		FROM stores s
		JOIN tenants t ON t.id = s.tenant_id
		JOIN branch_databases b ON b.store_id = s.id
		WHERE lower(t.slug) <> 'pusat' AND b.status = 'active'
		ORDER BY s.store_name`)
	if err != nil {
		logger.Error("baca daftar cabang gagal", "err", err)
		os.Exit(1)
	}

	type cabang struct {
		id   string
		name string
	}

	var list []cabang

	for rows.Next() {
		var c cabang
		if err := rows.Scan(&c.id, &c.name); err != nil {
			logger.Error("baca baris cabang gagal", "err", err)
			os.Exit(1)
		}
		list = append(list, c)
	}

	if err := rows.Err(); err != nil {
		logger.Error("baca daftar cabang gagal", "err", err)
		os.Exit(1)
	}
	rows.Close()

	if len(list) == 0 {
		fmt.Println("Tidak ada cabang aktif.")
		return
	}

	failures := 0

	for _, c := range list {
		owner, err := svc.EnsureOwner(ctx, c.id)
		if err != nil {
			logger.Error("gagal membuat owner", "store", c.name, "err", err)
			failures++
			continue
		}

		storeID, err := uuid.Parse(c.id)
		if err != nil {
			logger.Error("id toko tidak valid", "store", c.name, "err", err)
			failures++
			continue
		}

		if err := branchManager.SyncMasterTables(ctx, storeID, syncTables...); err != nil {
			logger.Error("gagal salin owner ke database cabang", "store", c.name, "err", err)
			failures++
			continue
		}

		fmt.Printf("OK  %-16s role=%-28s username=%-28s email=%s created=%v\n",
			c.name, owner.RoleName, owner.Username, owner.Email, owner.Created)
	}

	if failures > 0 {
		os.Exit(1)
	}
}
