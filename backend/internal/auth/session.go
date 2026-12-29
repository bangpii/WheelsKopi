package auth

// Sesi login dan batas tidak ada aktivitas (idle).
//
// Waktu aktivitas terakhir disimpan di tabel auth_sessions dan HANYA diperbarui
// oleh POST /auth/activity, yang dikirim frontend saat ada interaksi asli.
// Request lain (polling, WebSocket, refresh token, CRUD) tidak memperpanjang.
// Id sesi ikut di dalam JWT (claim "ssn"), jadi rotasi refresh token tetap
// menempel pada sesi dan waktu aktivitas yang sama.

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

// DefaultIdleTTL dipakai bila SESSION_IDLE_TTL tidak diisi.
const DefaultIdleTTL = 15 * time.Minute

const (
	revokedIdle   = "idle"
	revokedLogout = "logout"
)

var (
	ErrSessionIdle    = errors.New("sesi berakhir karena tidak ada aktivitas")
	ErrSessionInvalid = errors.New("sesi tidak valid")
)

// SetIdleTTL mengatur lama tidak ada aktivitas sebelum sesi berakhir.
func (s *Service) SetIdleTTL(ttl time.Duration) {
	if ttl > 0 {
		s.idleTTL = ttl
	}
}

// IdleTTL mengembalikan batas idle yang berlaku.
func (s *Service) IdleTTL() time.Duration {
	if s.idleTTL <= 0 {
		return DefaultIdleTTL
	}

	return s.idleTTL
}

func (r *Repository) CreateSession(ctx context.Context, userID string) (string, error) {
	if !r.Ready() {
		return "", ErrDatabaseUnready
	}

	// Sisa sesi lama milik user ini dibersihkan sekalian.
	if _, err := r.pool().Exec(ctx, `DELETE FROM auth_sessions
		WHERE user_id = $1::uuid AND last_activity_at < now() - interval '30 days'`, userID); err != nil {
		return "", err
	}

	var id string

	err := r.pool().QueryRow(ctx, `INSERT INTO auth_sessions (user_id) VALUES ($1::uuid) RETURNING id::text`, userID).Scan(&id)

	return id, err
}

// CheckSession memastikan sesi masih hidup; sesi yang sudah idle langsung dicabut.
func (r *Repository) CheckSession(ctx context.Context, sessionID, userID string, ttl time.Duration) error {
	if !r.Ready() {
		return ErrDatabaseUnready
	}

	if sessionID == "" {
		return ErrSessionInvalid
	}

	var reason string
	var revoked, expired bool

	err := r.pool().QueryRow(ctx, `
		SELECT revoked_at IS NOT NULL, revoked_reason, last_activity_at <= now() - make_interval(secs => $3::float8)
		FROM auth_sessions WHERE id = $1::uuid AND user_id = $2::uuid`,
		sessionID, userID, ttl.Seconds()).Scan(&revoked, &reason, &expired)

	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrSessionInvalid
	case err != nil:
		return err
	case revoked && reason == revokedIdle:
		return ErrSessionIdle
	case revoked:
		return ErrSessionInvalid
	case expired:
		if err := r.RevokeSession(ctx, sessionID, ttl); err != nil {
			return err
		}

		return ErrSessionIdle
	}

	return nil
}

// TouchSession mencatat aktivitas yang terjadi "idle" yang lalu dan
// mengembalikan sisa waktu sesi. Sesi yang sudah lewat batas tidak bisa dihidupkan.
func (r *Repository) TouchSession(ctx context.Context, sessionID string, idle, ttl time.Duration) (time.Duration, error) {
	if !r.Ready() {
		return 0, ErrDatabaseUnready
	}

	var remaining float64

	err := r.pool().QueryRow(ctx, `
		UPDATE auth_sessions
		SET last_activity_at = GREATEST(last_activity_at, now() - make_interval(secs => $2::float8))
		WHERE id = $1::uuid AND revoked_at IS NULL AND last_activity_at > now() - make_interval(secs => $3::float8)
		RETURNING EXTRACT(EPOCH FROM last_activity_at + make_interval(secs => $3::float8) - now())::float8`,
		sessionID, idle.Seconds(), ttl.Seconds()).Scan(&remaining)

	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrSessionIdle
	}

	return time.Duration(remaining * float64(time.Second)), err
}

// RevokeSession mencabut sesi; alasannya "idle" bila memang sudah lewat batas.
func (r *Repository) RevokeSession(ctx context.Context, sessionID string, ttl time.Duration) error {
	if !r.Ready() {
		return ErrDatabaseUnready
	}

	_, err := r.pool().Exec(ctx, `
		UPDATE auth_sessions SET revoked_at = now(),
			revoked_reason = CASE WHEN last_activity_at <= now() - make_interval(secs => $2::float8) THEN $3 ELSE $4 END
		WHERE id = $1::uuid AND revoked_at IS NULL`,
		sessionID, ttl.Seconds(), revokedIdle, revokedLogout)

	return err
}

type activityInput struct {
	// IdleSeconds: sudah berapa lama sejak interaksi terakhir di browser.
	IdleSeconds float64 `json:"idleSeconds"`
}

func (s *Service) handleActivity(w http.ResponseWriter, r *http.Request) {
	claims, ok := ClaimsFrom(r.Context())

	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")

		return
	}

	var input activityInput

	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")

		return
	}

	ttl := s.IdleTTL()
	// Dibatasi supaya nilai aneh tidak meluap; lebih dari ttl tidak mengubah apa pun.
	idle := time.Duration(min(max(input.IdleSeconds, 0), ttl.Seconds()) * float64(time.Second))
	remaining, err := s.repo.TouchSession(r.Context(), claims.SessionID, idle, ttl)

	if err != nil {
		s.respondError(w, err)

		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"idleTimeout": int64(ttl.Seconds()),
		"remaining":   int64(remaining.Seconds()),
	})
}
