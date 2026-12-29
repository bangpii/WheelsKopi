package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

// Config menampung seluruh konfigurasi runtime yang dibaca dari environment.
type Config struct {
	AppEnv         string
	LogLevel       string
	Port           string
	CORSOrigins    []string
	DatabaseURL    string
	DatabaseSchema string
	MigrationsPath string
	DBMaxConns     int32
	DBMinConns     int32
	RedisURL       string
	JWT            JWTConfig
	AESKey         string
	OTP            OTPConfig
	SMTP           SMTPConfig
	Cloudinary     CloudinaryConfig
	Branch         BranchConfig
	BranchSync     BranchSyncConfig
}

// JWTConfig mengatur penerbitan dan validasi token.
type JWTConfig struct {
	Secret          string
	Issuer          string
	AccessTokenTTL  time.Duration
	RefreshTokenTTL time.Duration
	// IdleTTL: lama tanpa aktivitas sebelum auto logout.
	IdleTTL time.Duration
}

// OTPConfig mengatur kode OTP yang dikirim lewat email.
type OTPConfig struct {
	Length      int
	TTL         time.Duration
	MaxAttempts int
	UnlockTTL   time.Duration
}

// SMTPConfig menyimpan kredensial pengiriman email (OTP).
type SMTPConfig struct {
	Host     string
	Port     int
	Username string
	Password string
	From     string
	FromName string
}

// BranchConfig mengatur provisioning database/schema cabang.
type BranchConfig struct {
	Mode         string
	ProvisionURL string
	Prefix       string
	// Split true: setiap cabang baru dibuat jadi dua database,
	// <toko>_penjualan dan <toko>_barang (hanya berlaku di mode "database").
	Split bool
	// SplitPrefix opsional, ditaruh di depan nama database split. Default kosong.
	SplitPrefix string
}

// BranchSyncConfig mengatur sinkronisasi data cabang ke database pusat.
type BranchSyncConfig struct {
	Interval time.Duration
}

// CloudinaryConfig menyimpan kredensial Cloudinary.
type CloudinaryConfig struct {
	CloudName string
	APIKey    string
	APISecret string
	Folder    string
}

// Load membaca konfigurasi dari environment dengan fallback yang aman untuk
// pengembangan lokal. File .env sudah dimuat lebih dulu oleh main.
func Load() Config {
	return Config{
		AppEnv:         getenv("APP_ENV", "development"),
		LogLevel:       getenv("LOG_LEVEL", "warn"),
		Port:           getenv("PORT", "8088"),
		DatabaseURL:    getenv("DATABASE_URL", "postgres://postgres@127.0.0.1:5432/wheelskopi?sslmode=disable"),
		DatabaseSchema: getenv("DB_SCHEMA", ""),
		MigrationsPath: getenv("MIGRATIONS_PATH", "migrations"),
		DBMaxConns:     int32(IntEnv("DB_MAX_CONNS", 25)),
		DBMinConns:     int32(IntEnv("DB_MIN_CONNS", 5)),
		RedisURL:       getenv("REDIS_URL", "redis://127.0.0.1:6379/0"),
		JWT: JWTConfig{
			Secret:          getenv("JWT_SECRET", ""),
			Issuer:          getenv("JWT_ISSUER", "wheelskopi"),
			AccessTokenTTL:  getduration("JWT_ACCESS_TTL", 15*time.Minute),
			RefreshTokenTTL: getduration("JWT_REFRESH_TTL", 7*24*time.Hour),
			IdleTTL:         getduration("SESSION_IDLE_TTL", 15*time.Minute),
		},
		AESKey: getenv("AES_KEY", ""),
		OTP: OTPConfig{
			Length:      IntEnv("OTP_LENGTH", 6),
			TTL:         getduration("OTP_TTL", 5*time.Minute),
			MaxAttempts: IntEnv("OTP_MAX_ATTEMPTS", 3),
			UnlockTTL:   getduration("DAILY_OPS_UNLOCK_TTL", 30*time.Minute),
		},
		SMTP: SMTPConfig{
			Host:     getenv("MAIL_HOST", ""),
			Port:     IntEnv("MAIL_PORT", 587),
			Username: getenv("MAIL_USERNAME", ""),
			Password: getenv("MAIL_PASSWORD", ""),
			From:     getenv("MAIL_FROM", ""),
			FromName: getenv("MAIL_FROM_NAME", "WheelsKopi"),
		},
		CORSOrigins: splitList(getenv(
			"CORS_ORIGINS",
			"http://localhost:3000,http://wheelskopi.localhost:3000,http://kokowheels.localhost:3000,http://golden.localhost:3000",
		)),
		Cloudinary: CloudinaryConfig{
			CloudName: getenv("CLOUDINARY_CLOUD_NAME", ""),
			APIKey:    getenv("CLOUDINARY_API_KEY", ""),
			APISecret: getenv("CLOUDINARY_API_SECRET", ""),
			Folder:    getenv("CLOUDINARY_FOLDER", "wheelskopi"),
		},
		Branch: BranchConfig{
			Mode:         getenv("BRANCH_DB_MODE", "schema"),
			ProvisionURL: getenv("PROVISION_DATABASE_URL", ""),
			Prefix:       getenv("BRANCH_DB_PREFIX", "wheelskopi_branch_"),
			Split:        getbool("BRANCH_DB_SPLIT", false),
			SplitPrefix:  getenv("BRANCH_DB_SPLIT_PREFIX", ""),
		},
		BranchSync: BranchSyncConfig{
			Interval: getduration("BRANCH_SYNC_INTERVAL", 30*time.Second),
		},
	}
}

// IsProduction menandai apakah aplikasi berjalan di mode produksi.
func (c Config) IsProduction() bool {
	return strings.EqualFold(c.AppEnv, "production")
}

// CloudinaryEnabled true bila ketiga kredensial wajib terisi.
func (c CloudinaryConfig) Enabled() bool {
	return c.CloudName != "" && c.APIKey != "" && c.APISecret != ""
}

// Enabled true bila alamat SMTP dan pengirim sudah diisi. Username/password
// opsional agar relay lokal tanpa autentikasi (mis. Mailpit) tetap bisa dipakai.
func (c SMTPConfig) Enabled() bool {
	return c.Host != "" && c.Port > 0 && c.From != ""
}

func getenv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok && value != "" {
		return value
	}

	return fallback
}

func getbool(key string, fallback bool) bool {
	raw := strings.ToLower(strings.TrimSpace(getenv(key, "")))

	switch raw {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return fallback
	}
}

func getduration(key string, fallback time.Duration) time.Duration {
	raw := getenv(key, "")

	if raw == "" {
		return fallback
	}

	value, err := time.ParseDuration(raw)

	if err != nil {
		return fallback
	}

	return value
}

func splitList(value string) []string {
	parts := strings.Split(value, ",")
	result := make([]string, 0, len(parts))

	for _, part := range parts {
		trimmed := strings.TrimSpace(part)

		if trimmed != "" {
			result = append(result, trimmed)
		}
	}

	return result
}

// IntEnv membaca integer dari environment, dipakai modul lain bila perlu.
func IntEnv(key string, fallback int) int {
	raw := getenv(key, "")

	if raw == "" {
		return fallback
	}

	value, err := strconv.Atoi(raw)

	if err != nil {
		return fallback
	}

	return value
}