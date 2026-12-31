package main

import (
	"github.com/google/uuid"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/joho/godotenv"

	"wheelskopi-backend/internal/api"
	"wheelskopi-backend/internal/auth"
	"wheelskopi-backend/internal/branch"
	"wheelskopi-backend/internal/branchsync"
	"wheelskopi-backend/internal/cache"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/database"
	"wheelskopi-backend/internal/mailer"
	"wheelskopi-backend/internal/media"
	"wheelskopi-backend/internal/otp"
	"wheelskopi-backend/internal/realtime"
	"wheelskopi-backend/internal/secure"
	"wheelskopi-backend/internal/server"
	"wheelskopi-backend/internal/startup"
	"wheelskopi-backend/internal/store"
)

func main() {
	// .env dibaca dari working directory (jalankan dari folder backend/).
	_ = godotenv.Load()

	cfg := config.Load()
	logger := newLogger(cfg.LogLevel)
	slog.SetDefault(logger)

	ctx := context.Background()

	dbItem := startup.Item{Tool: "PostgreSQL", Status: startup.Off, Detail: "tidak terhubung"}
	redisItem := startup.Item{Tool: "Redis", Status: startup.Off, Detail: "tidak terhubung"}
	mediaItem := startup.Item{Tool: "Cloudinary", Status: startup.Off, Detail: "belum dikonfigurasi"}

	db, err := database.New(ctx, cfg.DatabaseURL, cfg.DBMaxConns, cfg.DBMinConns, cfg.DatabaseSchema)

	if err != nil {
		logger.Warn("PostgreSQL tidak tersedia", "err", err)
		dbItem.Detail = "gagal: " + shortError(err)
	} else {
		defer db.Close()

		dbItem.Status = startup.OK
		dbItem.Detail = dbLabel(cfg.DatabaseURL)
	}

	redisClient, err := cache.New(ctx, cfg.RedisURL)

	if err != nil {
		logger.Warn("Redis tidak tersedia", "err", err)
		redisItem.Detail = "gagal: " + shortError(err)
	} else {
		defer func() {
			_ = redisClient.Close()
		}()

		redisItem.Status = startup.OK
		redisItem.Detail = urlHost(cfg.RedisURL)
	}

	var mediaService *media.Service

	if cfg.Cloudinary.Enabled() {
		service, mediaErr := media.New(
			cfg.Cloudinary.CloudName,
			cfg.Cloudinary.APIKey,
			cfg.Cloudinary.APISecret,
			cfg.Cloudinary.Folder,
		)

		if mediaErr != nil {
			logger.Error("Cloudinary gagal diinisialisasi", "err", mediaErr)
			mediaItem.Detail = "gagal: " + shortError(mediaErr)
		} else {
			mediaService = service
			mediaItem.Status = startup.OK
			mediaItem.Detail = fmt.Sprintf("cloud=%s • folder=%s", cfg.Cloudinary.CloudName, cfg.Cloudinary.Folder)
		}
	}

	jwtItem := startup.Item{Tool: "JWT Auth", Status: startup.Off, Detail: "JWT_SECRET belum diisi"}
	aesItem := startup.Item{Tool: "AES Crypto", Status: startup.Off, Detail: "AES_KEY belum diisi"}
	mailItem := startup.Item{Tool: "OTP Mail", Status: startup.Warn, Detail: "isi MAIL_* di .env"}

	var jwtManager *auth.Manager

	if cfg.JWT.Secret != "" {
		jwtManager = auth.NewManager(cfg.JWT.Secret, cfg.JWT.Issuer, cfg.JWT.AccessTokenTTL, cfg.JWT.RefreshTokenTTL)
		jwtItem.Status = startup.OK
		jwtItem.Detail = fmt.Sprintf("HS256 • access %s", cfg.JWT.AccessTokenTTL)

		if len(cfg.JWT.Secret) < 32 {
			jwtItem.Status = startup.Warn
			jwtItem.Detail = "JWT_SECRET < 32 karakter, perpanjang"
			logger.Warn("JWT_SECRET terlalu pendek, sebaiknya minimal 32 karakter")
		}
	} else {
		logger.Warn("JWT_SECRET kosong, autentikasi token tidak aktif")
	}

	var aesCipher *secure.Cipher

	if cfg.AESKey != "" {
		cipherService, cipherErr := secure.NewCipher(cfg.AESKey)

		if cipherErr != nil {
			logger.Error("AES_KEY tidak valid", "err", cipherErr)
			aesItem.Detail = "gagal: " + shortError(cipherErr)
		} else {
			aesCipher = cipherService
			aesItem.Status = startup.OK
			aesItem.Detail = "AES-256-GCM • key 32 byte"
		}
	}

	var mailService *mailer.Service

	if cfg.SMTP.Enabled() {
		service, mailErr := mailer.New(cfg.SMTP)

		if mailErr != nil {
			logger.Error("SMTP gagal diinisialisasi", "err", mailErr)
			mailItem.Status = startup.Off
			mailItem.Detail = "gagal: " + shortError(mailErr)
		} else {
			mailService = service
			mailItem.Status = startup.OK
			mailItem.Detail = fmt.Sprintf("%s • OTP %d digit/%s", service.Endpoint(), cfg.OTP.Length, cfg.OTP.TTL)
		}
	}

	otpService := otp.New(redisClient, mailService, cfg.OTP)

	if mailService != nil && !otpService.Ready() {
		mailItem.Status = startup.Warn
		mailItem.Detail = "SMTP siap • Redis belum siap untuk OTP"
	}

	hub := realtime.NewHub(logger, !cfg.IsProduction(), cfg.CORSOrigins)

	authService := auth.NewService(auth.NewRepository(db), jwtManager, aesCipher, logger)
	authService.SetIdleTTL(cfg.JWT.IdleTTL)
	authService.SetOTP(otpService)

	authItem := startup.Item{Tool: "Auth API", Status: startup.Warn, Detail: "menunggu database & JWT"}

	if authService.Ready() {
		authItem.Status = startup.OK
		authItem.Detail = "/api/v1/auth • JWT • bcrypt"
	}

	var branchManager *branch.Manager
	if db != nil {
		branchManager = branch.New(db.Pool(), cfg.DatabaseURL, cfg.Branch, cfg.MigrationsPath, logger)
		defer branchManager.Close()

		// Kolom divisi Penjualan/Backoffice untuk pusat dan cabang yang sudah ada.
		divisionCtx, cancelDivision := context.WithTimeout(context.Background(), 2*time.Minute)
		if err := branchManager.ApplyDivisions(divisionCtx); err != nil {
			logger.Warn("siapkan divisi user gagal", "err", err)
		}
		cancelDivision()
	}

	syncCtx, stopSync := context.WithCancel(context.Background())
	defer stopSync()

	var syncNow func(uuid.UUID, string)
	var pauseSync func() func()
	if db != nil && branchManager != nil {
		syncer := branchsync.New(db.Pool(), branchManager, cfg.BranchSync.Interval, logger)
		syncer.OnSynced(func(event string) { hub.Broadcast(realtime.Event{Type: event}) })
		syncNow = syncer.Trigger
		pauseSync = syncer.Pause
		go syncer.Run(syncCtx)
	}

	storeService := store.NewService(store.NewRepository(db.Pool()), branchManager, aesCipher, mediaService, logger)
	storeHandler := store.NewHandler(storeService)

	apiHandler := api.New(api.Deps{
		Config: cfg,
		Logger: logger,
		DB:     db,
		Hub:    hub,
		JWT:    jwtManager,
		Auth:   authService,
		AES:    aesCipher,
		Mail:   mailService,
		OTP:    otpService,
		Media:  mediaService,
		Branch: branchManager,

		SyncNow:   syncNow,
		PauseSync: pauseSync,
	})

	app := server.New(server.Deps{
		Config: cfg,
		Logger: logger,
		Hub:    hub,
		DB:     db,
		Redis:  redisClient,
		Media:  mediaService,
		JWT:    jwtManager,
		AES:    aesCipher,
		Mail:   mailService,
		OTP:    otpService,
		Auth:   authService,
		Store:  storeHandler,
		API:    apiHandler,
	})

	httpServer := &http.Server{
		Handler:           app.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	listener, err := net.Listen("tcp", ":"+cfg.Port)

	if err != nil {
		logger.Error("gagal bind port", "port", cfg.Port, "err", err)
		os.Exit(1)
	}

	items := []startup.Item{
		dbItem,
		redisItem,
		mediaItem,
		jwtItem,
		aesItem,
		mailItem,
		authItem,
		{Tool: "WebSocket", Status: startup.OK, Detail: "ws://localhost:" + cfg.Port + "/ws"},
		{Tool: "Compression", Status: startup.OK, Detail: "gzip • /api/v1"},
		{Tool: "HTTP Server", Status: startup.OK, Detail: "http://localhost:" + cfg.Port},
	}

	startup.Print("WHEELSKOPI BACKEND — READY", items)
	fmt.Print("  \x1b[2mTekan Ctrl+C untuk berhenti\x1b[0m\n\n")

	go func() {
		if serveErr := httpServer.Serve(listener); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			logger.Error("server berhenti tidak normal", "err", serveErr)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	stopSync()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if shutdownErr := httpServer.Shutdown(shutdownCtx); shutdownErr != nil {
		logger.Error("gagal shutdown", "err", shutdownErr)
	}

	fmt.Print("\n  \x1b[2mServer dihentikan.\x1b[0m\n")
}

func newLogger(level string) *slog.Logger {
	var parsed slog.Level

	switch strings.ToLower(level) {
	case "debug":
		parsed = slog.LevelDebug
	case "info":
		parsed = slog.LevelInfo
	case "error":
		parsed = slog.LevelError
	default:
		parsed = slog.LevelWarn
	}

	return slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: parsed}))
}

func shortError(err error) string {
	message := err.Error()

	if len(message) > 48 {
		message = message[:45] + "..."
	}

	return message
}

func dbLabel(databaseURL string) string {
	parsed, err := url.Parse(databaseURL)

	if err != nil {
		return "tersambung"
	}

	name := strings.TrimPrefix(parsed.Path, "/")

	if name == "" {
		name = "postgres"
	}

	host := parsed.Host

	if host == "" {
		host = "localhost:5432"
	}

	return name + " @ " + host
}

func urlHost(raw string) string {
	parsed, err := url.Parse(raw)

	if err != nil || parsed.Host == "" {
		return raw
	}

	return parsed.Host + parsed.Path
}
