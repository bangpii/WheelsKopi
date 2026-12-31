package otp

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"math/big"
	"strings"

	"github.com/redis/go-redis/v9"

	"wheelskopi-backend/internal/cache"
	"wheelskopi-backend/internal/config"
	"wheelskopi-backend/internal/mailer"
)

var (
	// ErrExpired berarti kode tidak ada atau sudah kedaluwarsa.
	ErrExpired = errors.New("kode OTP tidak ditemukan atau sudah kedaluwarsa")
	// ErrInvalidCode berarti kode salah.
	ErrInvalidCode = errors.New("kode OTP salah")
	// ErrTooManyAttempts berarti batas percobaan sudah tercapai.
	ErrTooManyAttempts = errors.New("terlalu banyak percobaan, minta kode baru")
)

// Service membuat, menyimpan (Redis), dan memverifikasi kode OTP.
type Service struct {
	rdb    *redis.Client
	mailer *mailer.Service
	cfg    config.OTPConfig
}

// New membuat service OTP. Jika Redis atau SMTP belum siap, Ready() = false.
func New(redisClient *cache.Client, mailerService *mailer.Service, cfg config.OTPConfig) *Service {
	var rdb *redis.Client

	if redisClient != nil {
		rdb = redisClient.Raw()
	}

	return &Service{rdb: rdb, mailer: mailerService, cfg: cfg}
}

// Ready menandai OTP bisa dipakai (Redis + SMTP tersedia).
func (s *Service) Ready() bool {
	return s.rdb != nil && s.mailer != nil
}

// Send membuat kode baru, menyimpannya di Redis, lalu mengirimnya lewat email.
func (s *Service) Send(ctx context.Context, email string) error {
	return s.SendTo(ctx, email, email)
}

// SendTo menyimpan kode di bawah key tersendiri (dipakai OTP login agar tidak
// bertabrakan dengan OTP Daily Ops) lalu mengirimnya ke email.
func (s *Service) SendTo(ctx context.Context, key, email string) error {
	if s.rdb == nil || s.mailer == nil {
		return mailer.ErrNotConfigured
	}

	code, err := generateCode(s.cfg.Length)

	if err != nil {
		return err
	}

	codeKey := s.codeKey(key)
	attemptKey := s.attemptKey(key)

	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, codeKey, hash(code), s.cfg.TTL)
	pipe.Del(ctx, attemptKey)

	if _, err := pipe.Exec(ctx); err != nil {
		return err
	}

	if err := s.mailer.SendOTP(ctx, email, code, s.cfg.TTL); err != nil {
		_ = s.rdb.Del(ctx, codeKey).Err()

		return err
	}

	return nil
}

// Verify mencocokkan kode dan menegakkan batas percobaan.
func (s *Service) Verify(ctx context.Context, email, code string) error {
	if s.rdb == nil {
		return ErrExpired
	}

	codeKey := s.codeKey(email)
	attemptKey := s.attemptKey(email)

	stored, err := s.rdb.Get(ctx, codeKey).Result()

	if errors.Is(err, redis.Nil) {
		return ErrExpired
	}

	if err != nil {
		return err
	}

	attempts, _ := s.rdb.Get(ctx, attemptKey).Int()

	if attempts >= s.cfg.MaxAttempts {
		return ErrTooManyAttempts
	}

	if subtle.ConstantTimeCompare([]byte(stored), []byte(hash(code))) == 1 {
		_ = s.rdb.Del(ctx, codeKey, attemptKey).Err()

		return nil
	}

	pipe := s.rdb.TxPipeline()
	pipe.Incr(ctx, attemptKey)

	if ttl, ttlErr := s.rdb.TTL(ctx, codeKey).Result(); ttlErr == nil && ttl > 0 {
		pipe.Expire(ctx, attemptKey, ttl)
	}

	if _, err := pipe.Exec(ctx); err != nil {
		return err
	}

	if attempts+1 >= s.cfg.MaxAttempts {
		return ErrTooManyAttempts
	}

	return ErrInvalidCode
}

func (s *Service) codeKey(email string) string {
	return "otp:code:" + normalize(email)
}

func (s *Service) attemptKey(email string) string {
	return "otp:attempts:" + normalize(email)
}

func normalize(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func hash(code string) string {
	sum := sha256.Sum256([]byte(code))

	return hex.EncodeToString(sum[:])
}

func generateCode(length int) (string, error) {
	if length <= 0 {
		length = 6
	}

	var builder strings.Builder

	for index := 0; index < length; index++ {
		digit, err := rand.Int(rand.Reader, big.NewInt(10))

		if err != nil {
			return "", err
		}

		builder.WriteByte(byte('0' + digit.Int64()))
	}

	return builder.String(), nil
}
