package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/mail"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"wheelskopi-backend/internal/secure"
)

var usernamePattern = regexp.MustCompile(`^[a-z0-9._-]{3,32}$`)

// Service menjalankan logika autentikasi di atas Repository dan Manager JWT.
type Service struct {
	idleTTL time.Duration
	repo    *Repository
	jwt     *Manager
	cipher  *secure.Cipher
	logger  *slog.Logger
	hashSem chan struct{}
	otp     OTPSender
}

// NewService membuat service auth. Semaphore membatasi jumlah operasi bcrypt
// yang berjalan bersamaan agar ratusan login tidak menghabiskan CPU.
func NewService(repo *Repository, jwt *Manager, cipher *secure.Cipher, logger *slog.Logger) *Service {
	workers := runtime.GOMAXPROCS(0)

	if workers < 4 {
		workers = 4
	}

	if workers > 16 {
		workers = 16
	}

	if logger == nil {
		logger = slog.Default()
	}

	return &Service{
		repo:    repo,
		jwt:     jwt,
		cipher:  cipher,
		logger:  logger,
		hashSem: make(chan struct{}, workers),
	}
}

// Ready menandai apakah service siap melayani request.
func (s *Service) Ready() bool {
	return s != nil && s.jwt != nil && s.repo != nil && s.repo.Ready()
}

// AdminExists menjawab apakah sistem sudah punya Administrator.
func (s *Service) AdminExists(ctx context.Context) (bool, error) {
	if s == nil || s.repo == nil {
		return false, ErrDatabaseUnready
	}

	return s.repo.AdminExists(ctx)
}

// RegisterAdmin mendaftarkan Administrator pertama. Ditolak bila sudah ada.
func (s *Service) RegisterAdmin(ctx context.Context, input RegisterAdminInput, meta RequestMeta) (AuthResult, error) {
	if !s.Ready() {
		return AuthResult{}, ErrDatabaseUnready
	}

	input, err := validateRegisterAdmin(input)

	if err != nil {
		return AuthResult{}, err
	}

	var passwordHash string
	var passwordEncrypted string

	if err := s.withHash(ctx, func() error {
		hashed, hashErr := hashPassword(input.Password)

		if hashErr != nil {
			return hashErr
		}

		passwordHash = hashed

		return nil
	}); err != nil {
		return AuthResult{}, err
	}

	if s.cipher != nil {
		encrypted, encryptErr := s.cipher.Encrypt(input.Password)

		if encryptErr != nil {
			return AuthResult{}, encryptErr
		}

		passwordEncrypted = encrypted
	}

	user, err := s.repo.CreateAdmin(ctx, input, passwordHash, passwordEncrypted)

	if err != nil {
		return AuthResult{}, normalizeWriteError(err)
	}

	return s.issueTokens(ctx, user, meta, "")
}

// Login memverifikasi kredensial dan menerbitkan pasangan token.
func (s *Service) Login(ctx context.Context, input LoginInput, meta RequestMeta) (AuthResult, error) {
	if !s.Ready() {
		return AuthResult{}, ErrDatabaseUnready
	}

	email := strings.ToLower(strings.TrimSpace(input.Email))

	if email == "" || input.Password == "" {
		return AuthResult{}, &FieldError{Field: "credentials", Message: "Email dan password wajib diisi."}
	}

	user, err := s.repo.FindByEmail(ctx, email)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			equalizeTiming(input.Password)

			return AuthResult{}, ErrEmailNotFound
		}

		return AuthResult{}, err
	}

	// Verifikasi password sekaligus batas percobaan (lihat guard.go).
	if err := s.checkPassword(ctx, user, input.Password); err != nil {
		return AuthResult{}, err
	}

	if err := s.checkAccess(ctx, user, input.Tenant); err != nil {
		return AuthResult{}, err
	}

	return s.issueTokens(ctx, user, meta, "")
}

// checkAccess memeriksa status akun dan website mana yang boleh dimasuki.
func (s *Service) checkAccess(ctx context.Context, user User, requested string) error {
	if user.Status != "Aktif" {
		return ErrInactiveUser
	}

	tenant := strings.ToLower(strings.TrimSpace(requested))
	if tenant == "" {
		tenant = "pusat"
	}

	// Administrator/Owner pusat boleh ke mana saja. Owner cabang boleh ke pusat
	// (data tetap dibatasi ke tokonya) dan ke cabangnya sendiri.
	if isCentralRole(user.RoleName) || (tenant == "pusat" && isBranchOwner(user.RoleName)) {
		return nil
	}

	if tenant == "pusat" {
		return ErrNotAdministrator
	}

	if !strings.EqualFold(strings.TrimSpace(user.TenantSlug), tenant) {
		branchName, err := s.repo.TenantNameBySlug(ctx, tenant)
		if err != nil {
			return err
		}

		return &BranchAccessError{Branch: branchName}
	}

	return nil
}

func isCentralRole(role string) bool {
	return strings.EqualFold(role, RoleAdministrator) || strings.EqualFold(role, RoleOwner)
}

// Refresh menukar refresh token sekali pakai dengan pasangan token baru.
func (s *Service) Refresh(ctx context.Context, refreshToken string, meta RequestMeta) (AuthResult, error) {
	if !s.Ready() {
		return AuthResult{}, ErrDatabaseUnready
	}

	refreshToken = strings.TrimSpace(refreshToken)

	if refreshToken == "" {
		return AuthResult{}, ErrInvalidRefresh
	}

	claims, err := s.jwt.Parse(refreshToken)

	if err != nil || claims.TokenType != RefreshToken {
		return AuthResult{}, ErrInvalidRefresh
	}

	// Sesi yang sudah idle tidak boleh mendapat token baru.
	if err := s.repo.CheckSession(ctx, claims.SessionID, claims.UserID, s.IdleTTL()); err != nil {
		if errors.Is(err, ErrSessionInvalid) {
			return AuthResult{}, ErrInvalidRefresh
		}

		return AuthResult{}, err
	}

	userID, err := s.repo.ConsumeRefreshToken(ctx, hashToken(refreshToken))

	if err != nil {
		return AuthResult{}, err
	}

	user, err := s.repo.FindByID(ctx, userID)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return AuthResult{}, ErrInvalidRefresh
		}

		return AuthResult{}, err
	}

	if user.Status != "Aktif" {
		return AuthResult{}, ErrInactiveUser
	}

	return s.issueTokens(ctx, user, meta, claims.SessionID)
}

// Logout mencabut refresh token.
func (s *Service) Logout(ctx context.Context, refreshToken string) error {
	if s == nil || s.repo == nil {
		return ErrDatabaseUnready
	}

	refreshToken = strings.TrimSpace(refreshToken)

	if refreshToken == "" {
		return nil
	}

	// Sesi ikut dicabut supaya access token lama langsung tidak berlaku.
	if claims, err := s.jwt.Parse(refreshToken); err == nil && claims.SessionID != "" {
		if err := s.repo.RevokeSession(ctx, claims.SessionID, s.IdleTTL()); err != nil {
			return err
		}
	}

	return s.repo.RevokeRefreshToken(ctx, hashToken(refreshToken))
}

// Me mengambil data user terbaru berdasarkan id dari token.
func (s *Service) Me(ctx context.Context, userID string) (UserDTO, error) {
	if s == nil || s.repo == nil {
		return UserDTO{}, ErrDatabaseUnready
	}

	user, err := s.repo.FindByID(ctx, userID)

	if err != nil {
		return UserDTO{}, err
	}

	return user.DTO(), nil
}

// issueTokens membuat sesi baru bila sessionID kosong (login/registrasi).
func (s *Service) issueTokens(ctx context.Context, user User, meta RequestMeta, sessionID string) (AuthResult, error) {
	if sessionID == "" {
		created, err := s.repo.CreateSession(ctx, user.ID)
		if err != nil {
			return AuthResult{}, err
		}

		sessionID = created
	}

	access, refresh, err := s.jwt.GeneratePair(Identity{
		UserID:   user.ID,
		TenantID: user.TenantID,
		StoreID:  user.StoreID,
		Email:    user.Email,
		Name:     user.Name,
		Role:     user.RoleName,
		Store:    user.StoreName,
		Tenant:   user.TenantSlug,

		SessionID: sessionID,
	})

	if err != nil {
		return AuthResult{}, err
	}

	expiresAt := time.Now().Add(s.jwt.RefreshTTL())

	if err := s.repo.StoreRefreshToken(ctx, user.ID, hashToken(refresh), expiresAt, meta); err != nil {
		return AuthResult{}, err
	}

	return AuthResult{
		User:         user.DTO(),
		AccessToken:  access,
		RefreshToken: refresh,
		ExpiresIn:    int64(s.jwt.AccessTTL().Seconds()),
		TokenType:    "Bearer",
		IdleTimeout:  int64(s.IdleTTL().Seconds()),
	}, nil
}

func (s *Service) withHash(ctx context.Context, fn func() error) error {
	select {
	case s.hashSem <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}

	defer func() {
		<-s.hashSem
	}()

	return fn()
}

func validateRegisterAdmin(input RegisterAdminInput) (RegisterAdminInput, error) {
	input.Name = strings.TrimSpace(input.Name)
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	input.Username = strings.ToLower(strings.TrimSpace(input.Username))
	input.Phone = strings.TrimSpace(input.Phone)

	if len(input.Name) < 2 {
		return input, &FieldError{Field: "name", Message: "Nama minimal 2 karakter."}
	}

	if _, err := mail.ParseAddress(input.Email); err != nil {
		return input, &FieldError{Field: "email", Message: "Format email tidak valid."}
	}

	if !usernamePattern.MatchString(input.Username) {
		return input, &FieldError{Field: "username", Message: "Username 3-32 karakter, hanya huruf kecil, angka, titik, garis bawah, atau strip."}
	}

	if len(input.Password) < 8 {
		return input, &FieldError{Field: "password", Message: "Password minimal 8 karakter."}
	}

	if len(input.Password) > 72 {
		return input, &FieldError{Field: "password", Message: "Password maksimal 72 karakter."}
	}

	return input, nil
}

func normalizeWriteError(err error) error {
	var pgErr *pgconn.PgError

	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		switch pgErr.ConstraintName {
		case "users_email_key":
			return &FieldError{Field: "email", Message: "Email sudah digunakan."}
		case "users_username_key":
			return &FieldError{Field: "username", Message: "Username sudah digunakan."}
		default:
			return &FieldError{Field: "credentials", Message: "Data sudah digunakan."}
		}
	}

	return err
}
