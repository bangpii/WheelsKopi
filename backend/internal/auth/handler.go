package auth

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
)

const maxAuthBodyBytes = 16 << 10

// Mount mendaftarkan seluruh route autentikasi pada router /api/v1.
func (s *Service) Mount(r chi.Router) {
	r.Route("/auth", func(r chi.Router) {
		r.Get("/setup-status", s.handleSetupStatus)
		r.Post("/register-admin", s.handleRegisterAdmin)
		r.Post("/login", s.handleLogin)
		r.Post("/refresh", s.handleRefresh)
		r.Post("/login/otp", s.handleLoginOTP)
		r.Post("/login/otp/resend", s.handleResendOTP)
		r.Post("/logout", s.handleLogout)

		r.Group(func(r chi.Router) {
			r.Use(s.RequireAuth)
			r.Get("/me", s.handleMe)
			r.Post("/activity", s.handleActivity)
			r.Post("/browse", s.handleBrowse)
			r.Get("/alerts", s.handleListAlerts)
			r.Post("/alerts/{id}/{action}", s.handleAlertAction)
			r.Get("/locks", s.handleListLocks)
			r.Post("/locks/{id}/unlock", s.handleUnlock)
		})
	})
}

func (s *Service) handleSetupStatus(w http.ResponseWriter, r *http.Request) {
	if !s.Ready() {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")

		return
	}

	exists, err := s.AdminExists(r.Context())

	if err != nil {
		s.logError("gagal cek administrator", err)

		writeError(w, http.StatusServiceUnavailable, "database_error", "Tidak dapat memeriksa data administrator.")

		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"adminExists": exists,
		"needsSetup":  !exists,
	})
}

func (s *Service) handleRegisterAdmin(w http.ResponseWriter, r *http.Request) {
	if !s.Ready() {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")

		return
	}

	var input RegisterAdminInput

	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")

		return
	}

	result, err := s.RegisterAdmin(r.Context(), input, metaFrom(r))

	if err != nil {
		s.respondError(w, err)

		return
	}

	writeJSON(w, http.StatusCreated, result)
}

func (s *Service) handleLogin(w http.ResponseWriter, r *http.Request) {
	if !s.Ready() {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")

		return
	}

	var input LoginInput

	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")

		return
	}

	result, err := s.Login(r.Context(), input, metaFrom(r))

	if err != nil {
		s.respondError(w, err)

		return
	}

	writeJSON(w, http.StatusOK, result)
}

func (s *Service) handleRefresh(w http.ResponseWriter, r *http.Request) {
	if !s.Ready() {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")

		return
	}

	var input TokenInput

	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")

		return
	}

	result, err := s.Refresh(r.Context(), input.RefreshToken, metaFrom(r))

	if err != nil {
		s.respondError(w, err)

		return
	}

	writeJSON(w, http.StatusOK, result)
}

func (s *Service) handleLogout(w http.ResponseWriter, r *http.Request) {
	if !s.Ready() {
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")

		return
	}

	var input TokenInput

	_ = decodeJSON(w, r, &input)

	if err := s.Logout(r.Context(), input.RefreshToken); err != nil {
		s.respondError(w, err)

		return
	}

	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Service) handleMe(w http.ResponseWriter, r *http.Request) {
	claims, ok := ClaimsFrom(r.Context())

	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")

		return
	}

	user, err := s.Me(r.Context(), claims.UserID)

	if err != nil {
		s.respondError(w, err)

		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Service) respondError(w http.ResponseWriter, err error) {
	var fieldErr *FieldError
	var branchErr *BranchAccessError
	var stateErr *LoginStateError

	switch {
	case errors.As(err, &stateErr):
		writeJSON(w, stateErr.Status, map[string]string{
			"error": stateErr.Message,
			"code":  stateErr.Code,
			"field": stateErr.Field,
		})
	case errors.As(err, &fieldErr):
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": fieldErr.Message,
			"code":  "validation_error",
			"field": fieldErr.Field,
		})
	case errors.As(err, &branchErr):
		message := "Anda bukan Karyawan cabang ini."

		if branch := strings.TrimSpace(branchErr.Branch); branch != "" {
			message = "Anda bukan Karyawan " + branch + "."
		}

		writeError(w, http.StatusForbidden, "not_employee", message)
	case errors.Is(err, ErrAdminExists):
		writeError(w, http.StatusConflict, "admin_exists", "Administrator sudah terdaftar. Silakan login.")
	case errors.Is(err, ErrEmailNotFound):
		writeError(w, http.StatusUnauthorized, "email_not_found", "Email Anda salah.")
	case errors.Is(err, ErrWrongPassword):
		writeError(w, http.StatusUnauthorized, "invalid_password", "Password anda salah.")
	case errors.Is(err, ErrNotAdministrator):
		writeError(w, http.StatusForbidden, "not_administrator", "Anda bukan Administrator.")
	case errors.Is(err, ErrTenantMismatch):
		writeError(w, http.StatusForbidden, "not_employee", "Anda bukan Karyawan cabang ini.")
	case errors.Is(err, ErrInvalidCredentials):
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Email atau password salah.")
	case errors.Is(err, ErrInactiveUser):
		writeError(w, http.StatusForbidden, "inactive_user", "Akun ini tidak aktif. Hubungi Administrator.")
	case errors.Is(err, ErrInvalidRefresh):
		writeError(w, http.StatusUnauthorized, "invalid_refresh", "Sesi sudah berakhir. Silakan login kembali.")
	case errors.Is(err, ErrSessionIdle):
		writeError(w, http.StatusUnauthorized, "session_idle", "Sesi berakhir karena tidak ada aktivitas.")
	case errors.Is(err, ErrSessionInvalid):
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid atau sudah kedaluwarsa.")
	case errors.Is(err, ErrDatabaseUnready):
		writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
	default:
		s.logError("kesalahan autentikasi", err)

		writeError(w, http.StatusInternalServerError, "internal_error", "Terjadi kesalahan pada server.")
	}
}

func (s *Service) logError(message string, err error) {
	if s != nil && s.logger != nil {
		s.logger.Error(message, "err", err)
	}
}

func decodeJSON(w http.ResponseWriter, r *http.Request, target any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxAuthBodyBytes)

	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()

	return decoder.Decode(target)
}

func metaFrom(r *http.Request) RequestMeta {
	ip := r.RemoteAddr

	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		ip = host
	}

	return RequestMeta{
		UserAgent: strings.TrimSpace(r.UserAgent()),
		IP:        ip,
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)

	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{
		"error": message,
		"code":  code,
	})
}
