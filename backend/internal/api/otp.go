package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"wheelskopi-backend/internal/auth"
)

func (h *Handler) handleDailyOpsRequestOTP(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	if h.deps.Mail == nil {
		writeError(w, http.StatusServiceUnavailable, "mail_unready", "SMTP belum dikonfigurasi.")
		return
	}

	adminEmail, err := administratorEmail(r.Context(), pool, claim.TenantID)
	if err != nil {
		if isNotFound(err) {
			if strings.EqualFold(claim.Role, auth.RoleAdministrator) && claim.Email != "" {
				adminEmail = claim.Email
			} else {
				writeError(w, http.StatusNotFound, "administrator_not_found", "Email Administrator tidak ditemukan.")
				return
			}
		} else {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
	}

	var cooling bool
	_ = pool.QueryRow(r.Context(), `
		SELECT EXISTS (
			SELECT 1 FROM otp_codes
			WHERE email = $1 AND purpose = 'daily_ops_unlock'
			  AND created_at > now() - interval '60 seconds'
		)`, adminEmail).Scan(&cooling)
	if cooling {
		writeError(w, http.StatusTooManyRequests, "otp_cooldown", "Tunggu 60 detik sebelum meminta kode baru.")
		return
	}

	length := h.deps.Config.OTP.Length
	if length <= 0 {
		length = 6
	}
	ttl := h.deps.Config.OTP.TTL
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	maxAttempts := h.deps.Config.OTP.MaxAttempts
	if maxAttempts <= 0 {
		maxAttempts = 3
	}
	code, err := randomDigits(length)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "otp_failed", err.Error())
		return
	}

	var otpID string
	err = pool.QueryRow(r.Context(), `
		INSERT INTO otp_codes (email, code_hash, purpose, max_attempts, expires_at)
		VALUES ($1, $2, 'daily_ops_unlock', $3, now() + $4::interval)
		RETURNING id`, adminEmail, hashCode(code), maxAttempts, ttl.String()).Scan(&otpID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	if err := h.deps.Mail.SendOTP(r.Context(), adminEmail, code, ttl); err != nil {
		_, _ = pool.Exec(r.Context(), `DELETE FROM otp_codes WHERE id = $1::uuid`, otpID)
		writeError(w, http.StatusBadGateway, "mail_failed", "Gagal mengirim OTP: "+err.Error())
		return
	}

	h.audit(r.Context(), claim.TenantID, claim.UserID, "request_otp", "daily_ops", "", "Meminta OTP Daily Ops", map[string]string{"email": adminEmail})
	writeJSON(w, http.StatusOK, map[string]any{
		"sent":      true,
		"email":     maskEmail(adminEmail),
		"expiresIn": int(ttl.Seconds()),
		"attempts":  maxAttempts,
	})
}

func (h *Handler) handleDailyOpsVerifyOTP(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	if h.deps.JWT == nil {
		writeError(w, http.StatusServiceUnavailable, "jwt_unready", "JWT belum dikonfigurasi.")
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if err := decodeBody(w, r, &body, 1<<20); err != nil || strings.TrimSpace(body.Code) == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Kode OTP wajib diisi.")
		return
	}
	code := strings.TrimSpace(body.Code)

	rows, err := pool.Query(r.Context(), `
		SELECT id, email, code_hash, attempts, max_attempts
		FROM otp_codes
		WHERE purpose = 'daily_ops_unlock'
		  AND consumed_at IS NULL
		  AND expires_at > now()
		  AND ($1 = '' OR email IN (
		      SELECT u.email FROM users u
		      JOIN roles ro ON ro.id = u.role_id
		      WHERE ro.name = 'Administrator' AND u.status = 'Aktif' AND u.tenant_id = NULLIF($1,'')::uuid
		  ))
		ORDER BY created_at DESC
		LIMIT 10`, claim.TenantID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	defer rows.Close()

	type candidate struct {
		id, email, hash string
		attempts, max   int
	}
	var candidates []candidate
	for rows.Next() {
		var c candidate
		if err := rows.Scan(&c.id, &c.email, &c.hash, &c.attempts, &c.max); err != nil {
			continue
		}
		candidates = append(candidates, c)
	}
	if len(candidates) == 0 {
		writeError(w, http.StatusBadRequest, "otp_expired", "Kode OTP sudah kedaluwarsa. Minta kode baru.")
		return
	}

	matched := -1
	for index, c := range candidates {
		if subtle.ConstantTimeCompare([]byte(c.hash), []byte(hashCode(code))) == 1 {
			matched = index
			break
		}
	}
	if matched < 0 {
		latest := candidates[0]
		if latest.attempts+1 >= latest.max {
			_, _ = pool.Exec(r.Context(), `UPDATE otp_codes SET attempts = attempts + 1, consumed_at = now() WHERE id = $1::uuid`, latest.id)
			writeError(w, http.StatusTooManyRequests, "otp_attempts", "Terlalu banyak percobaan. Minta kode baru.")
			return
		}
		_, _ = pool.Exec(r.Context(), `UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1::uuid`, latest.id)
		writeError(w, http.StatusBadRequest, "otp_invalid", "Kode OTP salah.")
		return
	}

	chosen := candidates[matched]
	if _, err := pool.Exec(r.Context(), `UPDATE otp_codes SET consumed_at = now() WHERE id = $1::uuid`, chosen.id); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	ttl := h.deps.Config.OTP.UnlockTTL
	if ttl <= 0 {
		ttl = 30 * time.Minute
	}
	token, err := h.deps.JWT.GenerateDailyOpsUnlock(auth.Identity{
		UserID:   claim.UserID,
		TenantID: claim.TenantID,
		StoreID:  claim.StoreID,
		Email:    claim.Email,
		Name:     claim.Name,
		Role:     claim.Role,
		Store:    claim.Store,
		Tenant:   claim.Tenant,
	}, ttl)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "token_failed", err.Error())
		return
	}

	h.audit(r.Context(), claim.TenantID, claim.UserID, "unlock_daily_ops", "daily_ops", "", "Membuka Daily Ops via OTP", map[string]string{"email": chosen.email})
	writeJSON(w, http.StatusOK, map[string]any{
		"unlockToken": token,
		"tokenType":   "Bearer",
		"expiresIn":   int(ttl.Seconds()),
		"scope":       "daily_ops",
	})
}

func (h *Handler) handleListDailyOps(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	args := []any{}
	where := []string{}
	if claim != nil && claim.TenantID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.TenantID)
		where = append(where, "a.tenant_id = $"+itoa(len(args))+"::uuid")
	}
	if claim != nil && claim.StoreID != "" && !isCentralRole(claim.Role) {
		args = append(args, claim.StoreID)
		where = append(where, "sec.store_id = $"+itoa(len(args))+"::uuid")
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}
	var raw []byte
	sql := `
		SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
		FROM (
			SELECT a.*, sec.store_id, sec.mechanic_id, sec.sellout_id, s.store_name
			FROM daily_ops_activities a
			LEFT JOIN daily_ops_sections sec ON sec.id = a.section_id
			LEFT JOIN stores s ON s.id = sec.store_id` + whereSQL + `
			ORDER BY a.activity_date DESC, a.activity_time DESC
		) t`
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleCreateDailyOps(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	claim, _ := claims(r)
	var body map[string]any
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	storeID := asString(body["store_id"])
	if storeID == "" && claim != nil {
		storeID = claim.StoreID
	}
	title := asString(body["title"])
	if title == "" {
		writeError(w, http.StatusBadRequest, "validation_error", "Judul aktivitas wajib diisi.")
		return
	}
	tx, err := pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "transaction_failed", err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	var sectionID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO daily_ops_sections (store_id, mechanic_id, sellout_id, created_by)
		VALUES (NULLIF($1,'')::uuid, NULLIF($2,'')::uuid, NULLIF($3,'')::uuid, NULLIF($4,'')::uuid)
		RETURNING id`,
		storeID, asString(body["mechanic_id"]), asString(body["sellout_id"]), claim.UserID).Scan(&sectionID); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}

	date := firstNonEmpty(asString(body["activity_date"]), asString(body["date"]), time.Now().Format("2006-01-02"))
	timeValue := firstNonEmpty(asString(body["activity_time"]), asString(body["time"]), time.Now().Format("15:04"))
	status := firstNonEmpty(asString(body["status"]), "Pending")
	var raw []byte
	if err := tx.QueryRow(r.Context(), `
		WITH ins AS (
			INSERT INTO daily_ops_activities (tenant_id, section_id, activity_date, activity_time, title, subtitle, status)
			VALUES (NULLIF($1,'')::uuid, $2::uuid, $3::date, $4::time, $5, NULLIF($6,''), $7)
			RETURNING *
		)
		SELECT row_to_json(ins) FROM ins`,
		tenantFor(claim, body), sectionID, date, timeValue, title, asString(body["subtitle"]), status).Scan(&raw); err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "commit_failed", err.Error())
		return
	}
	h.broadcast("daily-ops.created", json.RawMessage(raw))
	writeJSON(w, http.StatusCreated, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleUpdateDailyOps(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	var body map[string]any
	if err := decodeBody(w, r, &body, 1<<20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
		return
	}
	args := []any{id}
	set := []string{}
	addText := func(column, key string) {
		if value := asString(body[key]); value != "" {
			args = append(args, value)
			set = append(set, column+" = $"+itoa(len(args)))
		}
	}
	addText("title", "title")
	addText("subtitle", "subtitle")
	addText("status", "status")
	if value := firstNonEmpty(asString(body["activity_date"]), asString(body["date"])); value != "" {
		args = append(args, value)
		set = append(set, "activity_date = $"+itoa(len(args))+"::date")
	}
	if value := firstNonEmpty(asString(body["activity_time"]), asString(body["time"])); value != "" {
		args = append(args, value)
		set = append(set, "activity_time = $"+itoa(len(args))+"::time")
	}
	if len(set) == 0 {
		writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
		return
	}
	set = append(set, "updated_at = now()")
	var raw []byte
	sql := `WITH upd AS (UPDATE daily_ops_activities SET ` + strings.Join(set, ", ") + ` WHERE id = $1::uuid RETURNING *) SELECT row_to_json(upd) FROM upd`
	if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Aktivitas tidak ditemukan.")
			return
		}
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	h.broadcast("daily-ops.updated", json.RawMessage(raw))
	writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
}

func (h *Handler) handleDeleteDailyOps(w http.ResponseWriter, r *http.Request) {
	pool := h.db(r.Context())
	if pool == nil {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
		return
	}
	id := chi.URLParam(r, "id")
	tag, err := pool.Exec(r.Context(), `DELETE FROM daily_ops_activities WHERE id = $1::uuid`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "not_found", "Aktivitas tidak ditemukan.")
		return
	}
	h.broadcast("daily-ops.deleted", map[string]string{"id": id})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func administratorEmail(ctx context.Context, pool interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, tenantID string) (string, error) {
	var email string
	err := pool.QueryRow(ctx, `
		SELECT u.email
		FROM users u
		JOIN roles r ON r.id = u.role_id
		WHERE r.name = 'Administrator' AND u.status = 'Aktif'
		  AND ($1 = '' OR u.tenant_id = NULLIF($1,'')::uuid)
		ORDER BY u.created_at ASC
		LIMIT 1`, tenantID).Scan(&email)
	return email, err
}

func randomDigits(length int) (string, error) {
	if length <= 0 {
		length = 6
	}
	var builder strings.Builder
	for i := 0; i < length; i++ {
		digit, err := rand.Int(rand.Reader, big.NewInt(10))
		if err != nil {
			return "", err
		}
		builder.WriteByte(byte('0' + digit.Int64()))
	}
	return builder.String(), nil
}

func hashCode(code string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(code)))
	return hex.EncodeToString(sum[:])
}

func maskEmail(email string) string {
	at := strings.LastIndex(email, "@")
	if at <= 1 {
		return "***"
	}
	return email[:1] + "***" + email[at:]
}

var _ = context.Background