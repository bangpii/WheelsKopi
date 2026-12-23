package auth

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheelskopi-backend/internal/database"
)

const adminRegistrationLock int64 = 0x57_4b_5f_41_44_4d_49_4e

const userSelect = `
SELECT
    u.id,
    COALESCE(s.tenant_id::text, u.tenant_id::text, ''),
    COALESCE(u.store_id::text, ''),
    COALESCE(u.role_id::text, ''),
    u.name,
    u.email,
    u.username,
    u.password_hash,
    COALESCE(u.password_encrypted, ''),
    COALESCE(u.phone, ''),
    COALESCE(u.ktp_file, ''),
    COALESCE(u.profile_photo, ''),
    u.status,
    COALESCE(r.name, ''),
    COALESCE(s.store_name, ''),
    COALESCE(t.slug, ''),
    u.created_at,
    COALESCE(to_jsonb(r)->>'division', 'penjualan')
FROM users u
LEFT JOIN roles r ON r.id = u.role_id
LEFT JOIN stores s ON s.id = u.store_id
LEFT JOIN tenants t ON t.id = COALESCE(s.tenant_id, u.tenant_id)
`

// Repository mengakses data user dan refresh token di PostgreSQL.
type Repository struct {
	db *database.DB
}

// NewRepository membuat repository auth.
func NewRepository(db *database.DB) *Repository {
	return &Repository{db: db}
}

// Ready menandai apakah koneksi database tersedia.
func (r *Repository) Ready() bool {
	return r != nil && r.db != nil && r.db.Pool() != nil
}

func (r *Repository) pool() *pgxpool.Pool {
	return r.db.Pool()
}

// AdminExists mengecek apakah sudah ada user dengan role Administrator.
func (r *Repository) AdminExists(ctx context.Context) (bool, error) {
	if !r.Ready() {
		return false, ErrDatabaseUnready
	}

	var exists bool

	err := r.pool().QueryRow(ctx, `
        SELECT EXISTS (
            SELECT 1
            FROM users u
            JOIN roles r ON r.id = u.role_id
            WHERE r.name = $1
        )`, RoleAdministrator).Scan(&exists)

	return exists, err
}

// CreateAdmin membuat user Administrator pertama. Aman dari race condition
// karena memakai advisory lock transaksional dan mengecek ulang di dalamnya.
func (r *Repository) CreateAdmin(ctx context.Context, input RegisterAdminInput, passwordHash, passwordEncrypted string) (User, error) {
	if !r.Ready() {
		return User{}, ErrDatabaseUnready
	}

	tx, err := r.pool().Begin(ctx)

	if err != nil {
		return User{}, err
	}

	defer func() {
		_ = tx.Rollback(ctx)
	}()

	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, adminRegistrationLock); err != nil {
		return User{}, err
	}

	var exists bool

	if err := tx.QueryRow(ctx, `
        SELECT EXISTS (
            SELECT 1
            FROM users u
            JOIN roles r ON r.id = u.role_id
            WHERE r.name = $1
        )`, RoleAdministrator).Scan(&exists); err != nil {
		return User{}, err
	}

	if exists {
		return User{}, ErrAdminExists
	}

	var roleID string

	if err := tx.QueryRow(ctx, `
        INSERT INTO roles (name)
        VALUES ($1)
        ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
        RETURNING id`, RoleAdministrator).Scan(&roleID); err != nil {
		return User{}, err
	}

	var user User

	err = tx.QueryRow(ctx, `
        INSERT INTO users (role_id, name, email, username, password_hash, password_encrypted, phone, status, base_salary, salary_period)
        VALUES ($1, $2, $3, $4, $5, NULLIF($6, ''), $7, 'Aktif', 0, 'Bulanan')
        RETURNING id, name, email, username, status, created_at`,
		roleID, input.Name, input.Email, input.Username, passwordHash, passwordEncrypted, input.Phone,
	).Scan(&user.ID, &user.Name, &user.Email, &user.Username, &user.Status, &user.CreatedAt)

	if err != nil {
		return User{}, err
	}

	user.RoleID = roleID
	user.RoleName = RoleAdministrator
	user.Phone = input.Phone

	if err := tx.Commit(ctx); err != nil {
		return User{}, err
	}

	return user, nil
}

// FindByEmail mengambil user berdasarkan email atau username (case-insensitive).
func (r *Repository) FindByEmail(ctx context.Context, email string) (User, error) {
	if !r.Ready() {
		return User{}, ErrDatabaseUnready
	}

	return scanUser(r.pool().QueryRow(
		ctx,
		userSelect+` WHERE lower(u.email) = $1 OR lower(u.username) = $1`,
		email,
	))
}

// TenantNameBySlug mengambil nama tampilan cabang untuk pesan login.
func (r *Repository) TenantNameBySlug(ctx context.Context, slug string) (string, error) {
	if !r.Ready() {
		return "", ErrDatabaseUnready
	}

	var name string

	err := r.pool().QueryRow(
		ctx,
		`SELECT name FROM tenants WHERE lower(slug) = $1`,
		strings.ToLower(strings.TrimSpace(slug)),
	).Scan(&name)

	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}

	return name, err
}

// FindByID mengambil user berdasarkan id.
func (r *Repository) FindByID(ctx context.Context, id string) (User, error) {
	if !r.Ready() {
		return User{}, ErrDatabaseUnready
	}

	return scanUser(r.pool().QueryRow(ctx, userSelect+` WHERE u.id = $1`, id))
}

func scanUser(row pgx.Row) (User, error) {
	var user User

	err := row.Scan(
		&user.ID,
		&user.TenantID,
		&user.StoreID,
		&user.RoleID,
		&user.Name,
		&user.Email,
		&user.Username,
		&user.PasswordHash,
		&user.PasswordEncrypted,
		&user.Phone,
		&user.KTPFile,
		&user.ProfilePhoto,
		&user.Status,
		&user.RoleName,
		&user.StoreName,
		&user.TenantSlug,
		&user.CreatedAt,
		&user.Division,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, pgx.ErrNoRows
	}

	return user, err
}

// StoreRefreshToken menyimpan hash refresh token yang baru diterbitkan.
func (r *Repository) StoreRefreshToken(ctx context.Context, userID, tokenHash string, expiresAt time.Time, meta RequestMeta) error {
	if !r.Ready() {
		return ErrDatabaseUnready
	}

	_, err := r.pool().Exec(ctx, `
        INSERT INTO refresh_tokens (user_id, token_hash, user_agent, ip_address, expires_at)
        VALUES ($1, $2, $3, $4, $5)`,
		userID, tokenHash, meta.UserAgent, meta.IP, expiresAt,
	)

	return err
}

// ConsumeRefreshToken menukar refresh token lama dengan user id (sekali pakai).
func (r *Repository) ConsumeRefreshToken(ctx context.Context, tokenHash string) (string, error) {
	if !r.Ready() {
		return "", ErrDatabaseUnready
	}

	var userID string

	err := r.pool().QueryRow(ctx, `
        DELETE FROM refresh_tokens
        WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
        RETURNING user_id`, tokenHash).Scan(&userID)

	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrInvalidRefresh
	}

	return userID, err
}

// RevokeRefreshToken menonaktifkan refresh token (logout).
func (r *Repository) RevokeRefreshToken(ctx context.Context, tokenHash string) error {
	if !r.Ready() {
		return ErrDatabaseUnready
	}

	_, err := r.pool().Exec(ctx, `
        UPDATE refresh_tokens SET revoked_at = now()
        WHERE token_hash = $1 AND revoked_at IS NULL`, tokenHash)

	return err
}