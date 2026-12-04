package config

import (
	"os"
	"strconv"
	"strings"
)

// Config menampung seluruh konfigurasi runtime yang dibaca dari environment.
type Config struct {
	AppEnv      string
	Port        string
	CORSOrigins []string
	RedisURL    string
	Cloudinary  CloudinaryConfig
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
		AppEnv:   getenv("APP_ENV", "development"),
		Port:     getenv("PORT", "8088"),
		RedisURL: getenv("REDIS_URL", "redis://127.0.0.1:6379/0"),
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

func getenv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok && value != "" {
		return value
	}

	return fallback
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
