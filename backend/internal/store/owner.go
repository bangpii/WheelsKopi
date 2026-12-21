package store

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

// OwnerInput adalah data opsional untuk pembuatan akun owner cabang.
type OwnerInput struct {
	Name     string
	Email    string
	Username string
	Password string
	Phone    string
}

// OwnerDTO adalah akun owner cabang yang otomatis dibuat bersama toko.
type OwnerDTO struct {
	UserID   string `json:"user_id,omitempty"`
	Name     string `json:"name"`
	Email    string `json:"email"`
	Username string `json:"username"`
	Password string `json:"password,omitempty"`
	RoleName string `json:"role_name"`
	Created  bool   `json:"created"`
}

// ensureOwner memastikan role "Owner <NAMA TOKO>" dan satu user owner cabang
// tersedia di database pusat. Dipanggil sebelum provisioning agar role/user
// ikut tersalin ke database cabang.
func (s *Service) ensureOwner(ctx context.Context, st *Store, input OwnerInput) (*OwnerDTO, error) {
	pool := s.repo.Pool
	if pool == nil {
		return nil, ErrDatabaseUnready
	}

	roleName := ownerRoleName(st.StoreName)

	var roleID uuid.UUID
	err := pool.QueryRow(ctx, `
		INSERT INTO roles (name, is_system)
		VALUES ($1, false)
		ON CONFLICT (name) DO UPDATE SET updated_at = now()
		RETURNING id`, roleName).Scan(&roleID)
	if err != nil {
		return nil, fmt.Errorf("buat role owner: %w", err)
	}

	// Salin izin dari role Admin (akses penuh di aplikasi). Bila tidak ada,
	// pakai role Owner, lalu role dengan izin terbanyak.
	if _, err := pool.Exec(ctx, `
		INSERT INTO role_permissions (role_id, permission_id)
		SELECT $1, rp.permission_id
		FROM role_permissions rp
		WHERE rp.role_id = COALESCE(
			(SELECT id FROM roles WHERE name = 'Admin' LIMIT 1),
			(SELECT id FROM roles WHERE name = 'Owner' LIMIT 1),
			(SELECT role_id FROM role_permissions GROUP BY role_id ORDER BY count(*) DESC LIMIT 1)
		)
		ON CONFLICT DO NOTHING`, roleID); err != nil {
		return nil, fmt.Errorf("salin izin owner: %w", err)
	}

	var existingID uuid.UUID
	var existingName, existingEmail, existingUsername string
	err = pool.QueryRow(ctx, `
		SELECT id, name, email, username
		FROM users
		WHERE store_id = $1 AND role_id = $2
		ORDER BY created_at
		LIMIT 1`, st.ID, roleID).Scan(&existingID, &existingName, &existingEmail, &existingUsername)
	if err == nil {
		return &OwnerDTO{
			UserID:   existingID.String(),
			Name:     existingName,
			Email:    existingEmail,
			Username: existingUsername,
			RoleName: roleName,
			Created:  false,
		}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("cek owner: %w", err)
	}

	base := ownerLoginBase(st.Code, st.TenantSlug, st.StoreName)
	name := strings.TrimSpace(input.Name)
	if name == "" {
		name = "Owner " + strings.TrimSpace(st.StoreName)
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	if email == "" {
		email = base + "@wheelskopi.local"
	}
	username := strings.ToLower(strings.TrimSpace(input.Username))
	if username == "" {
		username = base
	}
	password := input.Password
	if len(password) < 8 {
		password, err = randomPassword(14)
		if err != nil {
			return nil, err
		}
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password owner: %w", err)
	}

	var encrypted string
	if s.cipher != nil {
		encrypted, err = s.cipher.Encrypt(password)
		if err != nil {
			return nil, fmt.Errorf("enkripsi password owner: %w", err)
		}
	}

	var userID uuid.UUID
	err = pool.QueryRow(ctx, `
		INSERT INTO users (
			tenant_id, store_id, role_id, name, email, username,
			password_hash, password_encrypted, phone, status, salary_period
		) VALUES (
			$1, $2, $3, $4, lower($5), lower($6),
			$7, NULLIF($8, ''), NULLIF($9, ''), 'Aktif', 'Bulanan'
		)
		ON CONFLICT DO NOTHING
		RETURNING id`,
		st.TenantID, st.ID, roleID, name, email, username,
		string(hash), encrypted, strings.TrimSpace(input.Phone),
	).Scan(&userID)

	if errors.Is(err, pgx.ErrNoRows) {
		var foundStore *uuid.UUID
		var foundRole *uuid.UUID
		err = pool.QueryRow(ctx, `
			SELECT id, store_id, role_id, name, email, username
			FROM users
			WHERE email = lower($1) OR username = lower($2)
			LIMIT 1`, email, username).Scan(
			&userID, &foundStore, &foundRole, &existingName, &existingEmail, &existingUsername,
		)
		if err != nil {
			return nil, fmt.Errorf("cek konflik owner: %w", err)
		}
		if foundStore == nil || *foundStore != st.ID || foundRole == nil || *foundRole != roleID {
			return nil, fmt.Errorf("email/username owner sudah dipakai user lain")
		}

		return &OwnerDTO{
			UserID:   userID.String(),
			Name:     existingName,
			Email:    existingEmail,
			Username: existingUsername,
			RoleName: roleName,
			Created:  false,
		}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("buat user owner: %w", err)
	}

	return &OwnerDTO{
		UserID:   userID.String(),
		Name:     name,
		Email:    email,
		Username: username,
		Password: password,
		RoleName: roleName,
		Created:  true,
	}, nil
}

// EnsureOwner memastikan role owner dan akun owner untuk toko yang sudah ada.
func (s *Service) EnsureOwner(ctx context.Context, id string) (*OwnerDTO, error) {
	if !s.Ready() {
		return nil, ErrDatabaseUnready
	}

	uid, err := parseUUID(id)
	if err != nil {
		return nil, &FieldError{Field: "id", Message: "ID toko tidak valid."}
	}

	st, err := s.repo.GetByID(ctx, uid)
	if err != nil {
		return nil, err
	}

	return s.ensureOwner(ctx, st, OwnerInput{})
}

func ownerRoleName(storeName string) string {
	name := strings.Join(strings.Fields(strings.ToUpper(strings.TrimSpace(storeName))), " ")
	if name == "" {
		name = "CABANG"
	}
	return "Owner " + name
}

func ownerLoginBase(code, slug, storeName string) string {
	base := normalizeTenantSlug(slug)
	if base == "" {
		base = normalizeTenantSlug(storeName)
	}
	if base == "" {
		base = normalizeTenantSlug(code)
	}
	if base == "" {
		base = "cabang"
	}
	// hindari suffix acak pada login owner (contoh: -izwpq)
	if len(base) > 6 {
		parts := strings.Split(base, "-")
		last := parts[len(parts)-1]
		if len(parts) > 2 && len(last) == 5 {
			allDigitOrAlpha := true
			for _, r := range last {
				if (r < 'a' || r > 'z') && (r < '0' || r > '9') {
					allDigitOrAlpha = false
					break
				}
			}
			if allDigitOrAlpha {
				base = strings.Join(parts[:len(parts)-1], "-")
			}
		}
	}
	return "owner-" + base
}

func randomPassword(length int) (string, error) {
	const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
	max := big.NewInt(int64(len(charset)))
	out := make([]byte, length)

	for i := range out {
		idx, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", fmt.Errorf("generate password: %w", err)
		}
		out[i] = charset[idx.Int64()]
	}

	return string(out), nil
}
