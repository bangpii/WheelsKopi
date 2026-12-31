package auth

// Keamanan login.
//
//   - Selain Administrator/Owner: 3x salah password -> diblokir 60 detik;
//     3x salah lagi -> akun terkunci sampai dibuka Administrator/Owner.
//   - Administrator/Owner: 3x salah password -> wajib OTP yang dikirim ke email.
//     Bila email tidak bisa dikirimi: Administrator diblokir 60 detik (supaya
//     tidak pernah terkunci permanen), Owner terkunci sampai dibuka Administrator.

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	maxLoginFails    = 3
	loginBlockFor    = 60 * time.Second
	maxOTPSendHourly = 5
)

// OTPSender dipenuhi oleh *otp.Service.
type OTPSender interface {
	Ready() bool
	SendTo(ctx context.Context, key, email string) error
	Verify(ctx context.Context, key, code string) error
}

// SetOTP memasang pengirim OTP untuk login Administrator/Owner.
func (s *Service) SetOTP(sender OTPSender) { s.otp = sender }

// LoginStateError membawa status dan pesan keamanan login ke klien.
type LoginStateError struct {
	Status  int
	Code    string
	Message string
	Field   string // detik tunggu (login_blocked) atau email tersamar (otp_required)
}

func (e *LoginStateError) Error() string { return e.Message }

func blockedError(wait time.Duration) error {
	seconds := int(math.Ceil(wait.Seconds()))
	return &LoginStateError{http.StatusTooManyRequests, "login_blocked",
		fmt.Sprintf("Terlalu banyak percobaan. Coba lagi dalam %d detik.", seconds), strconv.Itoa(seconds)}
}

func lockedError() error {
	return &LoginStateError{Status: http.StatusLocked, Code: "account_locked",
		Message: "Akun Anda terblokir. Hubungi Administrator atau Owner untuk membukanya."}
}

func otpError(email, message string) error {
	return &LoginStateError{http.StatusForbidden, "otp_required", message, maskEmail(email)}
}

func maskEmail(email string) string {
	name, domain, ok := strings.Cut(email, "@")
	if !ok || name == "" {
		return "email Anda"
	}
	return name[:min(2, len(name))] + "***@" + domain
}

// usesOTP: Administrator, Owner pusat, dan Owner cabang ("Owner <TOKO>").
func usesOTP(role string) bool { return isCentralRole(role) || isBranchOwner(role) }

func isBranchOwner(role string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(role)), "owner ")
}

var guardReady atomic.Bool

const guardSchema = `
CREATE TABLE IF NOT EXISTS login_guards (
    user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    fail_count      int NOT NULL DEFAULT 0,
    stage           int NOT NULL DEFAULT 0,
    blocked_until   timestamptz,
    locked_at       timestamptz,
    otp_required    boolean NOT NULL DEFAULT false,
    otp_sent_at     timestamptz,
    otp_window_at   timestamptz,
    otp_sends       int NOT NULL DEFAULT 0
);
ALTER TABLE login_guards ADD COLUMN IF NOT EXISTS browse_count int NOT NULL DEFAULT 0;
ALTER TABLE login_guards ADD COLUMN IF NOT EXISTS lock_reason text NOT NULL DEFAULT ''`

func (r *Repository) ensureGuard(ctx context.Context) error {
	if !r.Ready() {
		return ErrDatabaseUnready
	}
	if guardReady.Load() {
		return nil
	}
	if _, err := r.pool().Exec(ctx, guardSchema); err != nil {
		return err
	}
	guardReady.Store(true)
	return nil
}

type guardState struct {
	fails, stage    int
	wait            time.Duration
	locked, needOTP bool
	reason          string
}

// lockGuard membuat baris bila belum ada lalu menguncinya, sehingga percobaan
// bersamaan pada satu akun dihitung satu per satu.
func (r *Repository) lockGuard(ctx context.Context, userID string) (pgx.Tx, guardState, error) {
	var g guardState
	if err := r.ensureGuard(ctx); err != nil {
		return nil, g, err
	}
	tx, err := r.pool().Begin(ctx)
	if err != nil {
		return nil, g, err
	}
	var waitSeconds float64
	_, err = tx.Exec(ctx, `INSERT INTO login_guards (user_id) VALUES ($1::uuid) ON CONFLICT DO NOTHING`, userID)
	if err == nil {
		err = tx.QueryRow(ctx, `
			SELECT fail_count, stage, locked_at IS NOT NULL, otp_required, lock_reason,
			       COALESCE(EXTRACT(EPOCH FROM blocked_until - clock_timestamp()), 0)::float8
			FROM login_guards WHERE user_id = $1::uuid FOR UPDATE`, userID).
			Scan(&g.fails, &g.stage, &g.locked, &g.needOTP, &g.reason, &waitSeconds)
	}
	if err != nil {
		_ = tx.Rollback(ctx)
		return nil, g, err
	}
	g.wait = time.Duration(waitSeconds * float64(time.Second))
	return tx, g, nil
}

// checkPassword memverifikasi password sambil menegakkan batas percobaan.
func (s *Service) checkPassword(ctx context.Context, user User, password string) error {
	tx, g, err := s.repo.lockGuard(ctx, user.ID)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	central := usesOTP(user.RoleName)

	switch {
	case g.needOTP && central:
		_ = tx.Rollback(ctx)
		return s.requireOTP(ctx, user)
	case g.locked && g.reason == browseReason:
		return browseLockedError()
	case g.locked:
		return lockedError()
	case g.wait > 0:
		return blockedError(g.wait)
	}

	var ok bool
	if err := s.withHash(ctx, func() error {
		ok = verifyPassword(user.PasswordHash, password)
		return nil
	}); err != nil {
		return err
	}

	if ok {
		if _, err := tx.Exec(ctx, `UPDATE login_guards SET fail_count = 0, stage = 0, blocked_until = NULL WHERE user_id = $1::uuid`, user.ID); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}

	fails := g.fails + 1
	query := `UPDATE login_guards SET fail_count = $2 WHERE user_id = $1::uuid`
	args := []any{user.ID, fails}
	var result error = &LoginStateError{Status: http.StatusUnauthorized, Code: "invalid_password",
		Message: fmt.Sprintf("Password anda salah. Sisa %d percobaan.", maxLoginFails-fails)}

	if fails >= maxLoginFails {
		args = []any{user.ID}
		switch {
		case central:
			query = `UPDATE login_guards SET fail_count = 0, otp_required = true WHERE user_id = $1::uuid`
			result = nil // OTP dikirim setelah commit
		case g.stage == 0:
			query = `UPDATE login_guards SET fail_count = 0, stage = 1,
				blocked_until = clock_timestamp() + make_interval(secs => $2::float8) WHERE user_id = $1::uuid`
			args = append(args, loginBlockFor.Seconds())
			result = blockedError(loginBlockFor)
		default:
			query = `UPDATE login_guards SET fail_count = 0, locked_at = now() WHERE user_id = $1::uuid`
			result = lockedError()
		}
	}

	if _, err := tx.Exec(ctx, query, args...); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if result == nil {
		return s.requireOTP(ctx, user)
	}
	return result
}

// requireOTP mengirim kode (maksimal sekali per 60 detik, 5 kali per jam).
func (s *Service) requireOTP(ctx context.Context, user User) error {
	email := strings.ToLower(strings.TrimSpace(user.Email))
	// Email bawaan otomatis (@wheelskopi.local) tidak bisa menerima pesan.
	if s.otp == nil || !s.otp.Ready() || strings.HasSuffix(email, ".local") {
		return s.otpUnavailable(ctx, user)
	}

	tag, err := s.repo.pool().Exec(ctx, `
		UPDATE login_guards SET
			otp_sent_at = now(),
			otp_sends = CASE WHEN otp_window_at > now() - interval '1 hour' THEN otp_sends + 1 ELSE 1 END,
			otp_window_at = CASE WHEN otp_window_at > now() - interval '1 hour' THEN otp_window_at ELSE now() END
		WHERE user_id = $1::uuid
		  AND (otp_sent_at IS NULL OR otp_sent_at <= now() - interval '60 seconds')
		  AND (otp_window_at IS NULL OR otp_window_at <= now() - interval '1 hour' OR otp_sends < $2)`,
		user.ID, maxOTPSendHourly)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return otpError(email, "Masukkan kode OTP yang sudah dikirim. Kirim ulang bisa setelah 60 detik (maksimal 5 kali per jam).")
	}

	if err := s.otp.SendTo(ctx, "login:"+user.ID, email); err != nil {
		s.logError("gagal kirim OTP login", err)
		return s.otpUnavailable(ctx, user)
	}

	return otpError(email, "Kode OTP sudah dikirim ke email Anda.")
}

func (s *Service) otpUnavailable(ctx context.Context, user User) error {
	admin := strings.EqualFold(user.RoleName, RoleAdministrator)
	query := `UPDATE login_guards SET otp_required = false, otp_sent_at = NULL, locked_at = now() WHERE user_id = $1::uuid`
	if admin {
		query = `UPDATE login_guards SET otp_required = false, otp_sent_at = NULL,
			blocked_until = clock_timestamp() + interval '60 seconds' WHERE user_id = $1::uuid`
	}
	if _, err := s.repo.pool().Exec(ctx, query, user.ID); err != nil {
		return err
	}
	if admin {
		return blockedError(loginBlockFor)
	}
	return &LoginStateError{Status: http.StatusLocked, Code: "account_locked",
		Message: "Akun terblokir dan OTP tidak bisa dikirim ke email Anda. Hubungi Administrator."}
}

// OTPInput adalah payload verifikasi dan kirim ulang OTP login.
type OTPInput struct {
	Email  string `json:"email"`
	Code   string `json:"code"`
	Tenant string `json:"tenant"`
}

func (s *Service) otpUser(ctx context.Context, identifier string) (User, error) {
	user, err := s.repo.FindByEmail(ctx, strings.ToLower(strings.TrimSpace(identifier)))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrEmailNotFound
	}
	if err == nil && !usesOTP(user.RoleName) {
		return User{}, ErrInvalidCredentials
	}
	return user, err
}

// LoginOTP hanya berlaku bila akun memang sedang diwajibkan OTP.
func (s *Service) LoginOTP(ctx context.Context, input OTPInput, meta RequestMeta) (AuthResult, error) {
	user, err := s.otpUser(ctx, input.Email)
	if err != nil {
		return AuthResult{}, err
	}
	tx, g, err := s.repo.lockGuard(ctx, user.ID)
	if err != nil {
		return AuthResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if !g.needOTP || s.otp == nil {
		return AuthResult{}, &LoginStateError{Status: http.StatusBadRequest, Code: "otp_not_required",
			Message: "Silakan login dengan password."}
	}
	if err := s.checkAccess(ctx, user, input.Tenant); err != nil {
		return AuthResult{}, err
	}
	if err := s.otp.Verify(ctx, "login:"+user.ID, strings.TrimSpace(input.Code)); err != nil {
		return AuthResult{}, &LoginStateError{Status: http.StatusUnauthorized, Code: "invalid_otp",
			Message: "OTP ditolak: " + err.Error() + "."}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM login_guards WHERE user_id = $1::uuid`, user.ID); err != nil {
		return AuthResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return AuthResult{}, err
	}
	return s.issueTokens(ctx, user, meta, "")
}

// ResendOTP mengirim ulang kode untuk akun yang sedang diwajibkan OTP.
func (s *Service) ResendOTP(ctx context.Context, identifier string) error {
	user, err := s.otpUser(ctx, identifier)
	if err != nil {
		return err
	}
	tx, g, err := s.repo.lockGuard(ctx, user.ID)
	if err != nil {
		return err
	}
	_ = tx.Rollback(ctx)
	if !g.needOTP {
		return &LoginStateError{Status: http.StatusBadRequest, Code: "otp_not_required", Message: "Silakan login dengan password."}
	}
	return s.requireOTP(ctx, user)
}

func (s *Service) handleLoginOTP(w http.ResponseWriter, r *http.Request) {
	var input OTPInput
	if !s.Ready() {
		s.respondError(w, ErrDatabaseUnready)
		return
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	result, err := s.LoginOTP(r.Context(), input, metaFrom(r))
	if err != nil {
		s.respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Service) handleResendOTP(w http.ResponseWriter, r *http.Request) {
	var input OTPInput
	if !s.Ready() {
		s.respondError(w, ErrDatabaseUnready)
		return
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	// ResendOTP selalu mengembalikan status; otp_required berarti berhasil.
	s.respondError(w, s.ResendOTP(r.Context(), input.Email))
}

// lockScope: Administrator/Owner pusat melihat semua akun; Owner cabang hanya
// akun tokonya sendiri. Role lain ditolak.
func lockScope(claims *Claims) (storeID string, ok bool) {
	switch {
	case claims == nil:
		return "", false
	case isCentralRole(claims.Role):
		return "", true
	case isBranchOwner(claims.Role) && claims.StoreID != "":
		return claims.StoreID, true
	}
	return "", false
}

const lockFilter = ` FROM login_guards g JOIN users u ON u.id = g.user_id
	LEFT JOIN roles r ON r.id = u.role_id
	WHERE g.locked_at IS NOT NULL
	  AND ($1 = '' OR (u.store_id::text = $1 AND COALESCE(r.name, '') <> 'Administrator'))`

func (s *Service) handleListLocks(w http.ResponseWriter, r *http.Request) {
	claims, _ := ClaimsFrom(r.Context())
	store, ok := lockScope(claims)
	if !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya Administrator atau Owner.")
		return
	}
	ids := []string{}
	err := s.repo.ensureGuard(r.Context())
	if err == nil {
		var rows pgx.Rows
		rows, err = s.repo.pool().Query(r.Context(), `SELECT u.id::text`+lockFilter, store)
		if err == nil {
			ids, err = pgx.CollectRows(rows, pgx.RowTo[string])
		}
	}
	if err != nil {
		s.respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ids": ids})
}

func (s *Service) handleUnlock(w http.ResponseWriter, r *http.Request) {
	claims, _ := ClaimsFrom(r.Context())
	store, ok := lockScope(claims)
	if !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya Administrator atau Owner.")
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_id", "ID user tidak valid.")
		return
	}
	if err := s.repo.ensureGuard(r.Context()); err != nil {
		s.respondError(w, err)
		return
	}
	tag, err := s.repo.pool().Exec(r.Context(),
		`DELETE FROM login_guards WHERE user_id = $2::uuid AND user_id IN (SELECT u.id`+lockFilter+`)`, store, id.String())
	if err != nil {
		s.respondError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Akun tidak terblokir atau di luar toko Anda.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
