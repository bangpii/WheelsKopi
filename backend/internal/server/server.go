package server

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5"

	"wheelskopi-backend/internal/api"
	"wheelskopi-backend/internal/auth"
	"wheelskopi-backend/internal/cache"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/database"
	"wheelskopi-backend/internal/mailer"
	"wheelskopi-backend/internal/media"
	"wheelskopi-backend/internal/otp"
	"wheelskopi-backend/internal/realtime"
	"wheelskopi-backend/internal/secure"
	"wheelskopi-backend/internal/store"
)

const maxUploadBytes = 20 << 20 // 20 MB

// Deps adalah semua dependensi yang dibutuhkan server.
type Deps struct {
	Config config.Config
	Logger *slog.Logger
	Hub    *realtime.Hub
	DB     *database.DB
	Redis  *cache.Client
	Media  *media.Service
	JWT    *auth.Manager
	AES    *secure.Cipher
	Mail   *mailer.Service
	OTP    *otp.Service
	Auth   *auth.Service
	Store  *store.Handler
	API    *api.Handler
}

// Server membungkus router HTTP.
type Server struct {
	deps   Deps
	router http.Handler
}

// New membuat server beserta router-nya.
func New(deps Deps) *Server {
	s := &Server{deps: deps}
	s.router = s.buildRouter()

	return s
}

// Handler mengembalikan http.Handler untuk dipakai http.Server.
func (s *Server) Handler() http.Handler {
	return s.router
}

func (s *Server) buildRouter() http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Timeout(30 * time.Second))
	r.Use(cors.Handler(cors.Options{
		AllowOriginFunc: func(_ *http.Request, origin string) bool {
			for _, allowed := range s.deps.Config.CORSOrigins {
				if originAllowed(allowed, origin) {
					return true
				}
			}
			parsed, err := url.Parse(origin)
			if err != nil {
				return false
			}
			host := strings.ToLower(parsed.Hostname())
			if host == "localhost" || strings.HasSuffix(host, ".localhost") {
				return true
			}
			// Izinkan domain ngrok agar backend bisa diakses online saat development/demo.
			if strings.HasSuffix(host, ".ngrok-free.app") ||
				strings.HasSuffix(host, ".ngrok.app") ||
				strings.HasSuffix(host, ".ngrok.io") {
				return true
			}
			// Izinkan frontend Vercel (preview/production) untuk sementara.
			return strings.HasSuffix(host, ".vercel.app") ||
				host == "wheelskopi.com" ||
				strings.HasSuffix(host, ".wheelskopi.com")
		},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Requested-With", "X-Branch-Store", "ngrok-skip-browser-warning"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	r.Get("/", s.handleIndex)
	r.Get("/health", s.handleHealth)

	// WebSocket sengaja TIDAK melewati middleware compression agar upgrade
	// koneksi tidak terganggu.
	r.Get("/ws", s.deps.Hub.ServeWS)

	r.Route("/api/v1", func(r chi.Router) {
		r.Use(middleware.Compress(5))

		r.Get("/ping", s.handlePing)
		r.Get("/public/tenant", s.handlePublicTenant)

		if s.deps.API != nil {
			s.deps.API.MountPublic(r)
		}

		if s.deps.Auth != nil {
			s.deps.Auth.Mount(r)
		}

		if s.deps.Store != nil {
			s.deps.Store.Mount(r, s.deps.Auth.RequireAuth, s.deps.Auth.RequireRole)
		}

		if s.deps.API != nil {
			s.deps.API.Mount(r)
		}
	})

	return r
}

func (s *Server) handleIndex(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"service": "wheelskopi-backend",
		"version": "0.1.0",
		"endpoints": []string{
			"GET /health",
			"GET /ws",
			"GET /api/v1/ping",
			"POST /api/v1/media/upload",
			"GET /api/v1/auth/setup-status",
			"POST /api/v1/auth/register-admin",
			"POST /api/v1/auth/login",
			"POST /api/v1/auth/refresh",
			"POST /api/v1/auth/logout",
			"GET /api/v1/auth/me",
		},
	})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	postgresStatus := "disabled"

	if s.deps.DB != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := s.deps.DB.Ping(ctx); err != nil {
			postgresStatus = "error"
		} else {
			postgresStatus = "ok"
		}
	}

	redisStatus := "disabled"

	if s.deps.Redis != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := s.deps.Redis.Ping(ctx); err != nil {
			redisStatus = "error"
		} else {
			redisStatus = "ok"
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"status":            "ok",
		"app_env":           s.deps.Config.AppEnv,
		"postgres":          postgresStatus,
		"redis":             redisStatus,
		"cloudinary":        s.deps.Media != nil,
		"jwt":               s.deps.JWT != nil,
		"aes":               s.deps.AES != nil,
		"mail":              s.deps.Mail != nil,
		"otp":               s.deps.OTP != nil && s.deps.OTP.Ready(),
		"websocket_clients": s.deps.Hub.Count(),
		"time":              time.Now().Format(time.RFC3339),
	})
}

func (s *Server) handlePing(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"message": "pong"})
}

func (s *Server) handlePublicTenant(w http.ResponseWriter, r *http.Request) {
	slug := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("slug")))
	if slug == "" {
		writeJSON(w, http.StatusOK, map[string]any{"tenant": nil})
		return
	}
	// "tenant": null berarti cabang tidak ada. Gangguan database harus dibalas
	// error agar website tidak menganggap cabang sudah dihapus.
	if s.deps.DB == nil || s.deps.DB.Pool() == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "database tidak tersedia"})
		return
	}

	var storeName, logoFile, themeColor, websiteStatus, tenantSlug string
	err := s.deps.DB.Pool().QueryRow(r.Context(), `
		SELECT s.store_name, COALESCE(s.logo_file, ''), COALESCE(s.theme_color, ''),
		       COALESCE(s.website_status, 'live'), COALESCE(t.slug, '')
		FROM stores s
		LEFT JOIN tenants t ON t.id = s.tenant_id
		WHERE LOWER(COALESCE(t.slug, '')) = $1
		   OR LOWER(REPLACE(COALESCE(t.slug, ''), '-', '')) = REPLACE($1, '-', '')
		   OR LOWER(TRIM(BOTH '-' FROM REGEXP_REPLACE(s.store_name, '[^a-zA-Z0-9]+', '-', 'g'))) = $1
		   OR LOWER(REPLACE(s.store_name, ' ', '')) = REPLACE($1, '-', '')
		LIMIT 1`, slug).Scan(&storeName, &logoFile, &themeColor, &websiteStatus, &tenantSlug)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{"tenant": nil})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "gagal membaca data cabang"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"tenant": map[string]any{
			"slug":           tenantSlug,
			"store_name":     storeName,
			"logo_file":      logoFile,
			"theme_color":    themeColor,
			"website_status": websiteStatus,
		},
	})
}

func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	if s.deps.Media == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{
			"error": "Cloudinary belum dikonfigurasi",
		})

		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes)

	if err := r.ParseMultipartForm(maxUploadBytes); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "gagal membaca form: " + err.Error(),
		})

		return
	}

	file, header, err := r.FormFile("file")

	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "field 'file' wajib diisi",
		})

		return
	}

	_ = file.Close()

	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()

	result, err := s.deps.Media.Upload(ctx, header, r.FormValue("resource_type"))

	if err != nil {
		s.deps.Logger.Error("upload cloudinary gagal", "err", err)

		writeJSON(w, http.StatusBadGateway, map[string]string{
			"error": "upload ke Cloudinary gagal: " + err.Error(),
		})

		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"filename": header.Filename,
		"result":   result,
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)

	_ = json.NewEncoder(w).Encode(payload)
}

func originAllowed(pattern, origin string) bool {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return false
	}
	if strings.EqualFold(pattern, origin) {
		return true
	}
	if !strings.Contains(pattern, "://") {
		return hostPatternMatch(pattern, origin)
	}
	parsedPattern, err := url.Parse(pattern)
	if err != nil {
		return false
	}
	parsedOrigin, err := url.Parse(origin)
	if err != nil {
		return false
	}
	if !strings.EqualFold(parsedPattern.Scheme, parsedOrigin.Scheme) {
		return false
	}
	return hostPatternMatch(parsedPattern.Hostname(), parsedOrigin.Hostname())
}

func hostPatternMatch(pattern, host string) bool {
	pattern = strings.ToLower(strings.TrimSpace(pattern))
	host = strings.ToLower(strings.TrimSpace(host))
	if pattern == "" || host == "" {
		return false
	}
	if strings.HasPrefix(pattern, "*.") {
		suffix := pattern[1:]
		return len(host) > len(suffix) && strings.HasSuffix(host, suffix)
	}
	return pattern == host
}
