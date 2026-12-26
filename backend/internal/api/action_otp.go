package api

// OTP untuk aksi sensitif di cabang. Kode selalu dikirim ke email akun yang
// sedang login (dibaca dari database pusat, bukan dari input browser).

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	otpRegisterProduct = "register_product"
	otpBackofficeSync  = "backoffice_sync"
	otpGrantHeader     = "X-OTP-Grant"
	otpGrantTTL        = 10 * time.Minute
	divisionBackoffice = "backoffice"
)

const actionOTPTableSQL = `
CREATE TABLE IF NOT EXISTS action_otps (
	id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id          uuid NOT NULL,
	purpose          text NOT NULL,
	code_hash        text NOT NULL,
	attempts         integer NOT NULL DEFAULT 0,
	max_attempts     integer NOT NULL DEFAULT 3,
	expires_at       timestamptz NOT NULL,
	consumed_at      timestamptz,
	grant_hash       text,
	grant_expires_at timestamptz,
	created_at       timestamptz NOT NULL DEFAULT now()
)`

var errOTP = errors.New("Kode OTP salah atau sudah kedaluwarsa.")

type actor struct {
	Email, Name, Division string
}

// actorOf membaca data akun dari database pusat (sumber kebenaran Utility).
func (h *Handler) actorOf(ctx context.Context, userID string) (actor, error) {
	var a actor
	if h.deps.DB == nil || h.deps.DB.Pool() == nil {
		return a, errors.New("database belum siap")
	}
	err := h.deps.DB.Pool().QueryRow(ctx, `
		SELECT u.email, u.name,
			CASE WHEN r.division = 'backoffice' THEN 'backoffice' ELSE 'penjualan' END
		FROM users u LEFT JOIN roles r ON r.id = u.role_id
		WHERE u.id = $1::uuid AND u.status = 'Aktif'`, userID).Scan(&a.Email, &a.Name, &a.Division)

	return a, err
}

func validOTPPurpose(purpose string) bool {
	return purpose == otpRegisterProduct || purpose == otpBackofficeSync
}

func (h *Handler) handleRequestActionOTP(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	var body struct {
		Purpose string `json:"purpose"`
	}
	if err := decodeBody(w, r, &body, 1<<16); err != nil || !validOTPPurpose(body.Purpose) {
		writeError(w, http.StatusBadRequest, "validation_error", "Jenis OTP tidak dikenal.")
		return
	}
	if h.deps.Mail == nil {
		writeError(w, http.StatusServiceUnavailable, "mail_unready", "SMTP belum dikonfigurasi.")
		return
	}
	user, err := h.actorOf(r.Context(), claim.UserID)
	if err != nil || strings.TrimSpace(user.Email) == "" {
		writeError(w, http.StatusNotFound, "email_not_found", "Email akun Anda tidak ditemukan.")
		return
	}
	pool := h.deps.DB.Pool()
	if _, err := pool.Exec(r.Context(), actionOTPTableSQL); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	var cooling bool
	if err := pool.QueryRow(r.Context(), `
		SELECT EXISTS (SELECT 1 FROM action_otps
			WHERE user_id = $1::uuid AND purpose = $2 AND consumed_at IS NULL
			  AND created_at > now() - interval '60 seconds')`, claim.UserID, body.Purpose).Scan(&cooling); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if cooling {
		writeError(w, http.StatusTooManyRequests, "otp_cooldown", "Kode sudah dikirim. Cek email, atau tunggu 60 detik untuk kirim ulang.")
		return
	}

	length, ttl, maxAttempts := h.deps.Config.OTP.Length, h.deps.Config.OTP.TTL, h.deps.Config.OTP.MaxAttempts
	if length <= 0 {
		length = 6
	}
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	if maxAttempts <= 0 {
		maxAttempts = 3
	}
	code, err := randomDigits(length)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "otp_failed", err.Error())
		return
	}
	var id string
	if err := pool.QueryRow(r.Context(), `
		INSERT INTO action_otps (user_id, purpose, code_hash, max_attempts, expires_at)
		VALUES ($1::uuid, $2, $3, $4, now() + make_interval(secs => $5)) RETURNING id`,
		claim.UserID, body.Purpose, hashCode(code), maxAttempts, ttl.Seconds()).Scan(&id); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if err := h.deps.Mail.SendOTP(r.Context(), user.Email, code, ttl); err != nil {
		_, _ = pool.Exec(r.Context(), `DELETE FROM action_otps WHERE id = $1::uuid`, id)
		writeError(w, http.StatusBadGateway, "mail_failed", "Gagal mengirim OTP: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"email": maskEmail(user.Email), "expiresIn": int(ttl.Seconds())})
}

// consumeOTP memakai kode terbaru milik user. Percobaan dihitung secara atomik
// sehingga batas percobaan tidak bisa ditembus dengan request bersamaan.
func (h *Handler) consumeOTP(ctx context.Context, userID, purpose, code string) (string, error) {
	pool := h.deps.DB.Pool()
	var id, hash string
	err := pool.QueryRow(ctx, `
		UPDATE action_otps SET attempts = attempts + 1
		WHERE id = (SELECT id FROM action_otps WHERE user_id = $1::uuid AND purpose = $2
		            ORDER BY created_at DESC LIMIT 1)
		  AND consumed_at IS NULL AND expires_at > now() AND attempts < max_attempts
		RETURNING id, code_hash`, userID, purpose).Scan(&id, &hash)
	if err != nil || hash != hashCode(code) {
		return "", errOTP
	}
	tag, err := pool.Exec(ctx, `UPDATE action_otps SET consumed_at = now() WHERE id = $1::uuid AND consumed_at IS NULL`, id)
	if err != nil || tag.RowsAffected() == 0 {
		return "", errOTP
	}

	return id, nil
}

// handleVerifyRegisterOTP menukar kode dengan izin singkat untuk registrasi barang.
func (h *Handler) handleVerifyRegisterOTP(w http.ResponseWriter, r *http.Request) {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if err := decodeBody(w, r, &body, 1<<16); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	id, err := h.consumeOTP(r.Context(), claim.UserID, otpRegisterProduct, body.Code)
	if err != nil {
		writeError(w, http.StatusBadRequest, "otp_invalid", err.Error())
		return
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		writeError(w, http.StatusInternalServerError, "otp_failed", err.Error())
		return
	}
	grant := hex.EncodeToString(raw)
	if _, err := h.deps.DB.Pool().Exec(r.Context(), `
		UPDATE action_otps SET grant_hash = $2, grant_expires_at = now() + make_interval(secs => $3)
		WHERE id = $1::uuid`, id, hashCode(grant), otpGrantTTL.Seconds()); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"grant": grant, "expiresIn": int(otpGrantTTL.Seconds())})
}

// registrationAllowed: registrasi barang adalah tugas Backoffice. User cabang
// divisi lain (mis. Admin) wajib membawa izin OTP. Administrator/Owner bebas.
func (h *Handler) registrationAllowed(w http.ResponseWriter, r *http.Request) bool {
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return false
	}
	if isCentralRole(claim.Role) {
		return true
	}
	user, err := h.actorOf(r.Context(), claim.UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusForbidden, "forbidden", "Akun tidak aktif.")
		return false
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return false
	}
	if user.Division == divisionBackoffice {
		return true
	}
	var valid bool
	if grant := strings.TrimSpace(r.Header.Get(otpGrantHeader)); grant != "" {
		_ = h.deps.DB.Pool().QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM action_otps
				WHERE user_id = $1::uuid AND purpose = $2 AND grant_hash = $3 AND grant_expires_at > now())`,
			claim.UserID, otpRegisterProduct, hashCode(grant)).Scan(&valid)
	}
	if !valid {
		writeError(w, http.StatusForbidden, "otp_required", "Registrasi barang butuh verifikasi OTP email.")
		return false
	}

	return true
}
