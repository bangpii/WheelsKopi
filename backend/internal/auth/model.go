package auth

import (
	"errors"
	"time"
)

const (
	RoleAdministrator = "Administrator"
	RoleOwner         = "Owner"
)

var (
	ErrAdminExists        = errors.New("administrator sudah terdaftar")
	ErrInvalidCredentials = errors.New("email atau password salah")
	ErrEmailNotFound      = errors.New("email tidak ditemukan")
	ErrWrongPassword      = errors.New("password salah")
	ErrNotAdministrator   = errors.New("bukan administrator")
	ErrTenantMismatch     = errors.New("bukan karyawan cabang")
	ErrInactiveUser       = errors.New("akun tidak aktif")
	ErrInvalidRefresh     = errors.New("refresh token tidak valid")
	ErrDatabaseUnready    = errors.New("database belum siap")
)

// BranchAccessError membawa nama cabang yang dicoba agar pesan login jelas.
type BranchAccessError struct {
	Branch string
}

func (e *BranchAccessError) Error() string {
	return ErrTenantMismatch.Error()
}

// FieldError menandai kesalahan validasi input dari pengguna.
type FieldError struct {
	Field   string
	Message string
}

func (e *FieldError) Error() string {
	return e.Message
}

// User adalah representasi baris `users` beserta relasi yang sering dipakai.
type User struct {
	ID                string
	TenantID          string
	StoreID           string
	RoleID            string
	Name              string
	Email             string
	Username          string
	PasswordHash      string
	PasswordEncrypted string
	Phone             string
	KTPFile           string
	ProfilePhoto      string
	Status            string
	RoleName          string
	StoreName         string
	TenantSlug        string
	CreatedAt         time.Time
	Division          string
}

// UserDTO adalah bentuk aman user untuk dikirim ke klien (tanpa hash password).
type UserDTO struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Email    string `json:"email"`
	Username string `json:"username"`
	Role     string `json:"role"`
	Store    string `json:"store,omitempty"`
	StoreID  string `json:"storeId,omitempty"`
	Tenant   string `json:"tenant,omitempty"`
	TenantID string `json:"tenantId,omitempty"`
	Photo    string `json:"photo,omitempty"`
	Status   string `json:"status"`
	Division string `json:"division,omitempty"`
}

func (u User) DTO() UserDTO {
	return UserDTO{
		ID:       u.ID,
		Name:     u.Name,
		Email:    u.Email,
		Username: u.Username,
		Role:     u.RoleName,
		Store:    u.StoreName,
		StoreID:  u.StoreID,
		Tenant:   u.TenantSlug,
		TenantID: u.TenantID,
		Photo:    u.ProfilePhoto,
		Status:   u.Status,
		Division: u.Division,
	}
}

// RegisterAdminInput adalah payload pendaftaran administrator pertama.
type RegisterAdminInput struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Username string `json:"username"`
	Phone    string `json:"phone"`
	Password string `json:"password"`
}

// LoginInput adalah payload login.
type LoginInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Tenant   string `json:"tenant"`
}

// TokenInput dipakai endpoint refresh dan logout.
type TokenInput struct {
	RefreshToken string `json:"refreshToken"`
}

// RequestMeta berisi informasi klien untuk audit refresh token.
type RequestMeta struct {
	UserAgent string
	IP        string
}

// AuthResult adalah hasil login/registrasi yang dikirim ke klien.
type AuthResult struct {
	User         UserDTO `json:"user"`
	AccessToken  string  `json:"accessToken"`
	RefreshToken string  `json:"refreshToken"`
	ExpiresIn    int64   `json:"expiresIn"`
	TokenType    string  `json:"tokenType"`
	// IdleTimeout: detik tanpa aktivitas sebelum sesi berakhir.
	IdleTimeout int64 `json:"idleTimeout"`
}