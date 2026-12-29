package auth

import (
	"crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// TokenType membedakan access token dan refresh token.
type TokenType string

const (
	AccessToken         TokenType = "access"
	RefreshToken        TokenType = "refresh"
	DailyOpsUnlockToken TokenType = "daily_ops_unlock"
)

// ErrInvalidToken dikembalikan bila token tidak lolos validasi.
var ErrInvalidToken = errors.New("token tidak valid")

// Claims adalah isi payload JWT WheelsKopi.
type Claims struct {
	UserID    string    `json:"uid"`
	TenantID  string    `json:"tid,omitempty"`
	StoreID   string    `json:"sid,omitempty"`
	Email     string    `json:"email,omitempty"`
	Name      string    `json:"name,omitempty"`
	Role      string    `json:"role,omitempty"`
	Store     string    `json:"store,omitempty"`
	Tenant    string    `json:"tenant,omitempty"`
	TokenType TokenType `json:"typ"`
	Jti       string    `json:"jti"`
	// SessionID menunjuk baris auth_sessions ("sid" sudah dipakai untuk store).
	SessionID string `json:"ssn,omitempty"`
	jwt.RegisteredClaims
}

// Identity adalah data pengguna yang ditanam ke dalam token.
type Identity struct {
	UserID   string
	TenantID string
	StoreID  string
	Email    string
	Name     string
	Role     string
	Store    string
	Tenant   string
	// SessionID dipertahankan saat refresh token dirotasi.
	SessionID string
}

// Manager menandatangani dan memvalidasi JWT memakai HS256.
type Manager struct {
	secret     []byte
	issuer     string
	accessTTL  time.Duration
	refreshTTL time.Duration
	now        func() time.Time
}

// NewManager membuat Manager JWT. Secret sebaiknya minimal 32 byte.
func NewManager(secret, issuer string, accessTTL, refreshTTL time.Duration) *Manager {
	return &Manager{
		secret:     []byte(secret),
		issuer:     issuer,
		accessTTL:  accessTTL,
		refreshTTL: refreshTTL,
		now:        time.Now,
	}
}

// GeneratePair membuat access token dan refresh token sekaligus.
func (m *Manager) GeneratePair(identity Identity) (string, string, error) {
	access, err := m.sign(identity, AccessToken, m.accessTTL)

	if err != nil {
		return "", "", err
	}

	refresh, err := m.sign(identity, RefreshToken, m.refreshTTL)

	if err != nil {
		return "", "", err
	}

	return access, refresh, nil
}

// GenerateDailyOpsUnlock membuat token sementara untuk membuka konten Daily Ops.
func (m *Manager) GenerateDailyOpsUnlock(identity Identity, ttl time.Duration) (string, error) {
	return m.sign(identity, DailyOpsUnlockToken, ttl)
}

func (m *Manager) sign(identity Identity, tokenType TokenType, ttl time.Duration) (string, error) {
	now := m.now()

	jti := make([]byte, 16)

	if _, err := rand.Read(jti); err != nil {
		return "", fmt.Errorf("gagal generate jti: %w", err)
	}

	claims := Claims{
		UserID:    identity.UserID,
		TenantID:  identity.TenantID,
		StoreID:   identity.StoreID,
		Email:     identity.Email,
		Name:      identity.Name,
		Role:      identity.Role,
		Store:     identity.Store,
		Tenant:    identity.Tenant,
		TokenType: tokenType,
		Jti:       fmt.Sprintf("%x", jti),
		SessionID: identity.SessionID,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    m.issuer,
			Subject:   identity.UserID,
			ID:        fmt.Sprintf("%x", jti),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)

	return token.SignedString(m.secret)
}

// Parse memvalidasi tanda tangan, issuer, dan masa berlaku token.
func (m *Manager) Parse(raw string) (*Claims, error) {
	claims := &Claims{}

	token, err := jwt.ParseWithClaims(
		raw,
		claims,
		func(token *jwt.Token) (any, error) {
			if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
				return nil, fmt.Errorf("algoritma tidak didukung: %s", token.Method.Alg())
			}

			return m.secret, nil
		},
		jwt.WithIssuer(m.issuer),
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
	)

	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidToken, err)
	}

	if !token.Valid {
		return nil, ErrInvalidToken
	}

	return claims, nil
}

// AccessTTL mengembalikan masa berlaku access token.
func (m *Manager) AccessTTL() time.Duration {
	return m.accessTTL
}

// RefreshTTL mengembalikan masa berlaku refresh token.
func (m *Manager) RefreshTTL() time.Duration {
	return m.refreshTTL
}

// Issuer mengembalikan issuer token.
func (m *Manager) Issuer() string {
	return m.issuer
}

// SecretLength mengembalikan panjang secret (untuk peringatan keamanan).
func (m *Manager) SecretLength() int {
	return len(m.secret)
}
