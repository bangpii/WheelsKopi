package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository mengelola CRUD toko di database pusat.
type Repository struct {
	Pool *pgxpool.Pool
}

func NewRepository(db *pgxpool.Pool) *Repository {
	return &Repository{Pool: db}
}

// EnsureTenant membuat tenant bila belum ada, dipakai saat toko baru dibuat.
func (r *Repository) EnsureTenant(ctx context.Context, slug, name string) (uuid.UUID, error) {
	var id uuid.UUID
	err := r.Pool.QueryRow(ctx, `
		INSERT INTO tenants (slug, name, status)
		VALUES ($1, $2, 'live')
		ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, updated_at = now()
		RETURNING id`, slug, name).Scan(&id)
	return id, err
}

// Store adalah representasi baris tabel stores.
type Store struct {
	ID             uuid.UUID `json:"id"`
	TenantID       uuid.UUID `json:"tenant_id"`
	TenantSlug     string    `json:"tenant_slug"`
	Code           string    `json:"code"`
	StoreName      string    `json:"store_name"`
	Warehouse      *string   `json:"warehouse"`
	Province       *string   `json:"province"`
	City           *string   `json:"city"`
	Kecamatan      *string   `json:"kecamatan"`
	Kelurahan      *string   `json:"kelurahan"`
	Address        *string   `json:"address"`
	LocationType   *string   `json:"location_type"`
	PrimaryPhone   *string   `json:"primary_phone"`
	SecondaryPhone *string   `json:"secondary_phone"`
	LetterFile     *string   `json:"letter_file"`
	LogoFile       *string   `json:"logo_file"`
	ThemeColor     *string   `json:"theme_color"`
	WebsiteStatus  string    `json:"website_status"`
	Status         string    `json:"status"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

// RepoCreateInput adalah data untuk membuat toko baru di repository.
type RepoCreateInput struct {
	TenantID       uuid.UUID `json:"tenant_id"`
	Code           string    `json:"code"`
	StoreName      string    `json:"store_name"`
	Warehouse      string    `json:"warehouse"`
	Province       string    `json:"province"`
	City           string    `json:"city"`
	Kecamatan      string    `json:"kecamatan"`
	Kelurahan      string    `json:"kelurahan"`
	Address        string    `json:"address"`
	LocationType   string    `json:"location_type"`
	PrimaryPhone   string    `json:"primary_phone"`
	SecondaryPhone string    `json:"secondary_phone"`
	LetterFile     string    `json:"letter_file"`
	LogoFile       string    `json:"logo_file"`
	ThemeColor     string    `json:"theme_color"`
	WebsiteStatus  string    `json:"website_status"`
	Status         string    `json:"status"`
}

// RepoUpdateInput adalah data untuk memperbarui toko di repository.
type RepoUpdateInput struct {
	StoreName      *string `json:"store_name"`
	Warehouse      *string `json:"warehouse"`
	Province       *string `json:"province"`
	City           *string `json:"city"`
	Kecamatan      *string `json:"kecamatan"`
	Kelurahan      *string `json:"kelurahan"`
	Address        *string `json:"address"`
	LocationType   *string `json:"location_type"`
	PrimaryPhone   *string `json:"primary_phone"`
	SecondaryPhone *string `json:"secondary_phone"`
	LetterFile     *string `json:"letter_file"`
	LogoFile       *string `json:"logo_file"`
	ThemeColor     *string `json:"theme_color"`
	WebsiteStatus  *string `json:"website_status"`
	Status         *string `json:"status"`
}

const storeSelect = `
	id, tenant_id, code, store_name, warehouse, province, city,
	kecamatan, kelurahan, address, location_type,
	primary_phone, secondary_phone, letter_file, logo_file,
	theme_color, website_status, status, created_at, updated_at`

// Create menyimpan toko baru ke database.
func (r *Repository) Create(ctx context.Context, input RepoCreateInput) (*Store, error) {
	query := `
		INSERT INTO stores (
			tenant_id, code, store_name, warehouse, province, city,
			kecamatan, kelurahan, address, location_type,
			primary_phone, secondary_phone, letter_file, logo_file,
			theme_color, website_status, status
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
			$15, $16, $17
		)
		RETURNING ` + storeSelect

	var s Store

	err := r.Pool.QueryRow(ctx, query,
		input.TenantID, input.Code, input.StoreName, input.Warehouse,
		input.Province, input.City, input.Kecamatan, input.Kelurahan,
		input.Address, input.LocationType, input.PrimaryPhone,
		input.SecondaryPhone, input.LetterFile, input.LogoFile,
		input.ThemeColor, input.WebsiteStatus, input.Status,
	).Scan(
		&s.ID, &s.TenantID, &s.Code, &s.StoreName, &s.Warehouse,
		&s.Province, &s.City, &s.Kecamatan, &s.Kelurahan, &s.Address,
		&s.LocationType, &s.PrimaryPhone, &s.SecondaryPhone,
		&s.LetterFile, &s.LogoFile, &s.ThemeColor, &s.WebsiteStatus,
		&s.Status, &s.CreatedAt, &s.UpdatedAt,
	)

	if err != nil {
		var pgErr *pgconn.PgError

		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, &FieldError{Field: "code", Message: "Kode toko sudah digunakan."}
		}

		return nil, err
	}

	if slug, slugErr := r.tenantSlug(ctx, s.TenantID); slugErr == nil {
		s.TenantSlug = slug
	}

	return &s, nil
}

func (r *Repository) tenantSlug(ctx context.Context, id uuid.UUID) (string, error) {
	var slug string
	err := r.Pool.QueryRow(ctx, `SELECT COALESCE(slug, '') FROM tenants WHERE id = $1`, id).Scan(&slug)
	return slug, err
}

// List mengambil semua toko dengan pagination sederhana.
func (r *Repository) List(ctx context.Context, limit, offset int) ([]Store, error) {
	query := fmt.Sprintf(`
		SELECT %s,
		       COALESCE((SELECT t.slug FROM tenants t WHERE t.id = stores.tenant_id), '') AS tenant_slug
		FROM stores
		ORDER BY created_at DESC
		LIMIT $1 OFFSET $2`, storeSelect)

	rows, err := r.Pool.Query(ctx, query, limit, offset)

	if err != nil {
		return nil, err
	}

	defer rows.Close()

	var stores []Store

	for rows.Next() {
		var s Store

		if err := rows.Scan(
			&s.ID, &s.TenantID, &s.Code, &s.StoreName, &s.Warehouse,
			&s.Province, &s.City, &s.Kecamatan, &s.Kelurahan, &s.Address,
			&s.LocationType, &s.PrimaryPhone, &s.SecondaryPhone,
			&s.LetterFile, &s.LogoFile, &s.ThemeColor, &s.WebsiteStatus,
			&s.Status, &s.CreatedAt, &s.UpdatedAt, &s.TenantSlug,
		); err != nil {
			return nil, err
		}

		stores = append(stores, s)
	}

	return stores, rows.Err()
}

// GetByID mengambil toko berdasarkan id.
func (r *Repository) GetByID(ctx context.Context, id uuid.UUID) (*Store, error) {
	query := fmt.Sprintf(`
		SELECT %s,
		       COALESCE((SELECT t.slug FROM tenants t WHERE t.id = stores.tenant_id), '') AS tenant_slug
		FROM stores WHERE id = $1`, storeSelect)

	var s Store

	err := r.Pool.QueryRow(ctx, query, id).Scan(
		&s.ID, &s.TenantID, &s.Code, &s.StoreName, &s.Warehouse,
		&s.Province, &s.City, &s.Kecamatan, &s.Kelurahan, &s.Address,
		&s.LocationType, &s.PrimaryPhone, &s.SecondaryPhone,
		&s.LetterFile, &s.LogoFile, &s.ThemeColor, &s.WebsiteStatus,
		&s.Status, &s.CreatedAt, &s.UpdatedAt, &s.TenantSlug,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}

	if err != nil {
		return nil, err
	}

	return &s, nil
}

// Update memperbarui data toko.
func (r *Repository) Update(ctx context.Context, id uuid.UUID, input RepoUpdateInput) (*Store, error) {
	// Ambil data lama dulu.
	existing, err := r.GetByID(ctx, id)

	if err != nil {
		return nil, err
	}

	// Bangun update dinamis hanya untuk field yang diisi.
	args := []any{id}
	paramIdx := 2
	setClauses := []string{}

	addField := func(col string, val *string) {
		if val != nil {
			setClauses = append(setClauses, fmt.Sprintf("%s = $%d", col, paramIdx))
			args = append(args, *val)
			paramIdx++
		}
	}

	addField("store_name", input.StoreName)
	addField("warehouse", input.Warehouse)
	addField("province", input.Province)
	addField("city", input.City)
	addField("kecamatan", input.Kecamatan)
	addField("kelurahan", input.Kelurahan)
	addField("address", input.Address)
	addField("location_type", input.LocationType)
	addField("primary_phone", input.PrimaryPhone)
	addField("secondary_phone", input.SecondaryPhone)
	addField("letter_file", input.LetterFile)
	addField("logo_file", input.LogoFile)
	addField("theme_color", input.ThemeColor)
	addField("website_status", input.WebsiteStatus)
	addField("status", input.Status)

	if len(setClauses) == 0 {
		return existing, nil
	}

	query := fmt.Sprintf(`
		UPDATE stores
		SET %s, updated_at = now()
		WHERE id = $1
		RETURNING %s`, strings.Join(setClauses, ", "), storeSelect)

	var s Store

	err = r.Pool.QueryRow(ctx, query, args...).Scan(
		&s.ID, &s.TenantID, &s.Code, &s.StoreName, &s.Warehouse,
		&s.Province, &s.City, &s.Kecamatan, &s.Kelurahan, &s.Address,
		&s.LocationType, &s.PrimaryPhone, &s.SecondaryPhone,
		&s.LetterFile, &s.LogoFile, &s.ThemeColor, &s.WebsiteStatus,
		&s.Status, &s.CreatedAt, &s.UpdatedAt,
	)

	if err != nil {
		return nil, err
	}

	s.TenantSlug = existing.TenantSlug

	return &s, nil
}

// ListMediaURLs mengembalikan URL media milik user yang terikat pada toko.
func (r *Repository) ListMediaURLs(ctx context.Context, storeID uuid.UUID) ([]string, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT ktp_file
		FROM users
		WHERE store_id = $1 AND NULLIF(BTRIM(ktp_file), '') IS NOT NULL`, storeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var urls []string

	for rows.Next() {
		var value string
		if err := rows.Scan(&value); err != nil {
			return nil, err
		}
		urls = append(urls, value)
	}

	return urls, rows.Err()
}

// Delete menghapus toko cabang beserta user, role owner, catatan database
// cabang, dan tenant yang tidak dipakai toko lain (hard delete).
func (r *Repository) Delete(ctx context.Context, id uuid.UUID, tenantID uuid.UUID, storeName string) error {
	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM users WHERE store_id = $1`, id); err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `
		DELETE FROM roles
		WHERE name = $1
		  AND is_system = false
		  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.role_id = roles.id)`,
		ownerRoleName(storeName)); err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `DELETE FROM branch_databases WHERE store_id = $1`, id); err != nil {
		return err
	}

	result, err := tx.Exec(ctx, `DELETE FROM stores WHERE id = $1`, id)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrNotFound
	}

	if _, err := tx.Exec(ctx, `
		DELETE FROM tenants
		WHERE id = $1
		  AND NOT EXISTS (SELECT 1 FROM stores WHERE tenant_id = $1)`, tenantID); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

// Count menghitung total toko.
func (r *Repository) Count(ctx context.Context) (int, error) {
	var count int

	err := r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM stores`).Scan(&count)

	return count, err
}

// Ready memeriksa apakah repository siap digunakan.
func (r *Repository) Ready() bool {
	return r != nil && r.Pool != nil
}

// FieldError adalah error validasi field.
type FieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

func (e *FieldError) Error() string {
	return fmt.Sprintf("field %s: %s", e.Field, e.Message)
}

// Errors.
var (
	ErrNotFound = errors.New("toko tidak ditemukan")
	ErrDatabase = errors.New("database tidak tersedia")
)
