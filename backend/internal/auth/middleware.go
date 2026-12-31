package auth

import (
	"context"
	"net/http"
	"strings"
)

type contextKey string

const claimsContextKey contextKey = "wheelskopi.auth.claims"

// RequireAuth memvalidasi access token Bearer dan menaruh claims di context.
func (s *Service) RequireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, ok := s.parseAccessToken(r)

		if !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid atau sudah kedaluwarsa.")

			return
		}

		if !s.Ready() {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")

			return
		}

		// Gangguan database dijawab 5xx (bukan 401) supaya user tidak ter-logout.
		if err := s.repo.CheckSession(r.Context(), claims.SessionID, claims.UserID, s.IdleTTL()); err != nil {
			s.respondError(w, err)

			return
		}

		ctx := context.WithValue(r.Context(), claimsContextKey, claims)
		s.serveTracked(w, r.WithContext(ctx), next, claims)
	})
}

// RequireRole membatasi akses ke role tertentu. Harus dipasang setelah RequireAuth.
func (s *Service) RequireRole(roles ...string) func(http.Handler) http.Handler {
	allowed := make(map[string]struct{}, len(roles))

	for _, role := range roles {
		allowed[role] = struct{}{}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claims, ok := ClaimsFrom(r.Context())

			if !ok {
				writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")

				return
			}

			if _, ok := allowed[claims.Role]; !ok {
				writeError(w, http.StatusForbidden, "forbidden", "Anda tidak punya akses ke sumber daya ini.")

				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// RequireDailyOpsUnlock memvalidasi token unlock Daily Ops (bukan access token).
func (s *Service) RequireDailyOpsUnlock(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw := bearerToken(r)

		if raw == "" {
			writeError(w, http.StatusUnauthorized, "daily_ops_locked", "Buka Daily Ops dengan OTP terlebih dahulu.")

			return
		}

		claims, err := s.jwt.Parse(raw)

		if err != nil || claims.TokenType != DailyOpsUnlockToken {
			writeError(w, http.StatusUnauthorized, "daily_ops_locked", "Token Daily Ops tidak valid atau sudah kedaluwarsa.")

			return
		}

		ctx := context.WithValue(r.Context(), claimsContextKey, claims)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// ClaimsFrom mengambil claims auth dari context.
func ClaimsFrom(ctx context.Context) (*Claims, bool) {
	claims, ok := ctx.Value(claimsContextKey).(*Claims)

	return claims, ok
}

func (s *Service) parseAccessToken(r *http.Request) (*Claims, bool) {
	if s == nil || s.jwt == nil {
		return nil, false
	}

	raw := bearerToken(r)

	if raw == "" {
		return nil, false
	}

	claims, err := s.jwt.Parse(raw)

	if err != nil || claims.TokenType != AccessToken {
		return nil, false
	}

	return claims, true
}

func bearerToken(r *http.Request) string {
	header := r.Header.Get("Authorization")

	if header == "" {
		return ""
	}

	parts := strings.SplitN(header, " ", 2)

	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}

	return strings.TrimSpace(parts[1])
}
