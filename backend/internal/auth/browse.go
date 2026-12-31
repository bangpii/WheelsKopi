package auth

// Deteksi pola mencurigakan (tanpa blokir otomatis). Selain Administrator/Owner,
// pola di bawah membuat peringatan yang diputuskan manusia. Jejak dihapus setiap
// ada data yang benar-benar tersimpan.

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

// Ambang deteksi; ubah di sini bila terlalu peka atau terlalu longgar.
const (
	fastMenus, fastMinutes   = 10, 3
	sweepMenus, sweepMinutes = 15, 30
	emptyForms, emptyMinutes = 4, 10
)

const browseReason = "browse"

func browseLockedError() error {
	return &LoginStateError{Status: http.StatusLocked, Code: "browse_locked",
		Message: "Akun diblokir karena aktivitas mencurigakan. Hubungi Administrator atau Owner."}
}

var browseReady atomic.Bool

const browseSchema = `
CREATE TABLE IF NOT EXISTS browse_events (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind    text NOT NULL,
    label   text NOT NULL,
    at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_browse_events_user ON browse_events (user_id, at);
CREATE TABLE IF NOT EXISTS browse_alerts (
    id         bigserial PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reasons    text NOT NULL,
    menus      text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    seen_at    timestamptz
)`

func (s *Service) ensureBrowse(ctx context.Context) error {
	if err := s.repo.ensureGuard(ctx); err != nil || browseReady.Load() {
		return err
	}
	if _, err := s.repo.pool().Exec(ctx, browseSchema); err != nil {
		return err
	}
	browseReady.Store(true)
	return nil
}

// Request tulis otomatis/pendukung ini tidak dihitung sebagai pekerjaan.
func isWorkRequest(r *http.Request) bool {
	switch r.Method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
	default:
		return false
	}
	for _, skip := range []string{"/auth/", "/activity-logs", "/media/", "sync", "otp", "unlock"} {
		if strings.Contains(r.URL.Path, skip) {
			return false
		}
	}
	return true
}

// serveTracked menjalankan request lalu menghapus jejak bila data tersimpan.
func (s *Service) serveTracked(w http.ResponseWriter, r *http.Request, next http.Handler, claims *Claims) {
	if !isWorkRequest(r) || usesOTP(claims.Role) {
		next.ServeHTTP(w, r)
		return
	}
	recorder := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
	next.ServeHTTP(recorder, r)
	ctx := context.WithoutCancel(r.Context())
	if recorder.Status() >= 300 || s.ensureBrowse(ctx) != nil {
		return
	}
	if _, err := s.repo.pool().Exec(ctx, `DELETE FROM browse_events WHERE user_id = $1::uuid`, claims.UserID); err != nil {
		s.logError("gagal reset jejak", err)
	}
}

// recordBrowse menyimpan jejak lalu membuat/memperbarui peringatan bila polanya cocok.
func (s *Service) recordBrowse(ctx context.Context, userID, kind, label string) error {
	if err := s.ensureBrowse(ctx); err != nil {
		return err
	}
	pool := s.repo.pool()
	if _, err := pool.Exec(ctx, `DELETE FROM browse_events WHERE user_id = $1::uuid AND at < now() - interval '1 hour'`, userID); err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, `INSERT INTO browse_events (user_id, kind, label) VALUES ($1::uuid, $2, $3)`, userID, kind, label); err != nil {
		return err
	}

	var fast, sweep, empty int
	var menus string
	if err := pool.QueryRow(ctx, `
		SELECT count(DISTINCT label) FILTER (WHERE kind = 'nav' AND at > now() - make_interval(mins => $2)),
		       count(DISTINCT label) FILTER (WHERE kind = 'nav' AND at > now() - make_interval(mins => $3)),
		       count(*) FILTER (WHERE kind = 'form_empty' AND at > now() - make_interval(mins => $4)),
		       COALESCE(string_agg(DISTINCT label, ', '), '')
		FROM browse_events WHERE user_id = $1::uuid`,
		userID, fastMinutes, sweepMinutes, emptyMinutes).Scan(&fast, &sweep, &empty, &menus); err != nil {
		return err
	}

	var reasons []string
	if fast >= fastMenus {
		reasons = append(reasons, strconv.Itoa(fast)+" menu dibuka dalam "+strconv.Itoa(fastMinutes)+" menit")
	}
	if sweep >= sweepMenus {
		reasons = append(reasons, "Menyisir "+strconv.Itoa(sweep)+" menu dalam "+strconv.Itoa(sweepMinutes)+" menit")
	}
	if empty >= emptyForms {
		reasons = append(reasons, strconv.Itoa(empty)+" form tambah/edit ditutup tanpa diisi")
	}
	if len(reasons) == 0 {
		return nil
	}

	text := strings.Join(reasons, "; ")
	// Satu peringatan terbuka per user; yang baru dicek tidak muncul lagi 10 menit.
	tag, err := pool.Exec(ctx, `UPDATE browse_alerts SET reasons = $2, menus = $3, updated_at = now()
		WHERE user_id = $1::uuid AND seen_at IS NULL`, userID, text, menus)
	if err != nil || tag.RowsAffected() > 0 {
		return err
	}
	_, err = pool.Exec(ctx, `INSERT INTO browse_alerts (user_id, reasons, menus)
		SELECT $1::uuid, $2, $3 WHERE NOT EXISTS (
			SELECT 1 FROM browse_alerts WHERE user_id = $1::uuid AND seen_at > now() - interval '10 minutes')`,
		userID, text, menus)
	return err
}

type browseInput struct {
	Kind  string `json:"kind"`
	Label string `json:"label"`
}

func (s *Service) handleBrowse(w http.ResponseWriter, r *http.Request) {
	claims, ok := ClaimsFrom(r.Context())
	var input browseInput
	if !ok || decodeJSON(w, r, &input) != nil || (input.Kind != "nav" && input.Kind != "form_empty") {
		writeError(w, http.StatusBadRequest, "invalid_body", "Data tidak valid.")
		return
	}
	if !usesOTP(claims.Role) {
		label := []rune(input.Label)
		if err := s.recordBrowse(r.Context(), claims.UserID, input.Kind, string(label[:min(len(label), 80)])); err != nil {
			s.respondError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type alertDTO struct {
	ID      int64  `json:"id"`
	Name    string `json:"name"`
	Role    string `json:"role"`
	Store   string `json:"store"`
	Reasons string `json:"reasons"`
	Menus   string `json:"menus"`
	Time    string `json:"time"`
}

const alertScope = ` FROM browse_alerts a JOIN users u ON u.id = a.user_id
	LEFT JOIN roles r ON r.id = u.role_id LEFT JOIN stores s ON s.id = u.store_id
	WHERE a.seen_at IS NULL AND ($1 = '' OR u.store_id::text = $1)`

func (s *Service) handleListAlerts(w http.ResponseWriter, r *http.Request) {
	claims, _ := ClaimsFrom(r.Context())
	store, ok := lockScope(claims)
	if !ok {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya Administrator atau Owner.")
		return
	}
	alerts := []alertDTO{}
	err := s.ensureBrowse(r.Context())
	if err == nil {
		rows, queryErr := s.repo.pool().Query(r.Context(), `SELECT a.id, u.name, COALESCE(r.name,''), COALESCE(s.store_name,''),
			a.reasons, a.menus, to_char(a.updated_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM HH24:MI')`+alertScope+`
			ORDER BY a.updated_at DESC LIMIT 5`, store)
		if err = queryErr; err == nil {
			defer rows.Close()
			for rows.Next() {
				var a alertDTO
				if err = rows.Scan(&a.ID, &a.Name, &a.Role, &a.Store, &a.Reasons, &a.Menus, &a.Time); err != nil {
					break
				}
				alerts = append(alerts, a)
			}
			if err == nil {
				err = rows.Err()
			}
		}
	}
	if err != nil {
		s.respondError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alerts": alerts})
}

// handleAlertAction: "seen" menutup peringatan, "block" juga mengunci akun.
func (s *Service) handleAlertAction(w http.ResponseWriter, r *http.Request) {
	claims, _ := ClaimsFrom(r.Context())
	store, ok := lockScope(claims)
	action := chi.URLParam(r, "action")
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if !ok || err != nil || (action != "seen" && action != "block") {
		writeError(w, http.StatusForbidden, "forbidden", "Aksi tidak diizinkan.")
		return
	}
	ctx := r.Context()
	if err := s.ensureBrowse(ctx); err != nil {
		s.respondError(w, err)
		return
	}
	var userID string
	if err := s.repo.pool().QueryRow(ctx, `UPDATE browse_alerts SET seen_at = now()
		WHERE id = $2 AND id IN (SELECT a.id`+alertScope+`) RETURNING user_id::text`, store, id).Scan(&userID); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Peringatan tidak ditemukan.")
		return
	}
	if action == "block" {
		for _, query := range []string{
			`INSERT INTO login_guards (user_id, locked_at, lock_reason) VALUES ($1::uuid, now(), 'browse')
				ON CONFLICT (user_id) DO UPDATE SET locked_at = now(), lock_reason = 'browse'`,
			`UPDATE auth_sessions SET revoked_at = now(), revoked_reason = 'logout' WHERE user_id = $1::uuid AND revoked_at IS NULL`,
			`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1::uuid AND revoked_at IS NULL`,
		} {
			if _, err := s.repo.pool().Exec(ctx, query, userID); err != nil {
				s.respondError(w, err)
				return
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
