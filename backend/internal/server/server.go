package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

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
		AllowedOrigins:   s.deps.Config.CORSOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Requested-With"},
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
		r.Post("/media/upload", s.handleUpload)

		if s.deps.Auth != nil {
			s.deps.Auth.Mount(r)
		}

		if s.deps.Store != nil {
			s.deps.Store.Mount(r, s.deps.Auth.RequireAuth, s.deps.Auth.RequireRole)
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
