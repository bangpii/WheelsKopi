package store

import (
	"context"
	"errors"
	"log/slog"
	"strings"

	"github.com/google/uuid"

	"wheelskopi-backend/internal/branch"
)

// Service menjalankan logika bisnis toko di atas Repository.
type Service struct {
	repo        *Repository
	provisioner *branch.Manager
	logger      *slog.Logger
}

// NewService membuat service toko.
func NewService(repo *Repository, provisioner *branch.Manager, logger *slog.Logger) *Service {
	if logger == nil {
		logger = slog.Default()
	}

	return &Service{repo: repo, provisioner: provisioner, logger: logger}
}

// Ready memeriksa apakah service siap.
func (s *Service) Ready() bool {
	return s != nil && s.repo != nil && s.repo.Ready()
}

// CreateInput untuk membuat toko baru (dari API).
type CreateInput struct {
	TenantID       string `json:"tenant_id"`
	TenantSlug     string `json:"tenant_slug"`
	Code           string `json:"code"`
	StoreName      string `json:"store_name"`
	Warehouse      string `json:"warehouse"`
	Province       string `json:"province"`
	City           string `json:"city"`
	Kecamatan      string `json:"kecamatan"`
	Kelurahan      string `json:"kelurahan"`
	Address        string `json:"address"`
	LocationType   string `json:"location_type"`
	PrimaryPhone   string `json:"primary_phone"`
	SecondaryPhone string `json:"secondary_phone"`
	LetterFile     string `json:"letter_file"`
	LogoFile       string `json:"logo_file"`
	ThemeColor     string `json:"theme_color"`
	WebsiteStatus  string `json:"website_status"`
	Status         string `json:"status"`
}

// UpdateInput untuk memperbarui toko (dari API).
type UpdateInput struct {
	StoreName      *string `json:"store_name"`
	Warehouse      *string `json:"warehouse"`
	Province       *string `json:"province"`
	City           *string `json:"city"`
	Kecamatan      *string `json:"kecamatan"`
	Kelurahan      *string `json:"kelurahan"`
	Address        *string `json:"address"`
	LocationType   *string `json:"location_type"`
	PrimaryPhone   *string `json:"primary_phone"`
	SecondaryPhone *string `json:"secondary_phone"`
	LetterFile     *string `json:"letter_file"`
	LogoFile       *string `json:"logo_file"`
	ThemeColor     *string `json:"theme_color"`
	WebsiteStatus  *string `json:"website_status"`
	Status         *string `json:"status"`
}

// StoreDTO adalah data toko untuk respons API.
type StoreDTO struct {
	ID             *string `json:"id"`
	BranchStatus   string  `json:"branch_status,omitempty"`
	BranchDatabase string  `json:"branch_database,omitempty"`
	BranchMode     string  `json:"branch_mode,omitempty"`
	BranchError    string  `json:"branch_error,omitempty"`
	TenantID       *string `json:"tenant_id"`
	TenantSlug     string  `json:"tenant_slug"`
	Code           string  `json:"code"`
	StoreName      string  `json:"store_name"`
	Warehouse      *string `json:"warehouse"`
	Province       *string `json:"province"`
	City           *string `json:"city"`
	Kecamatan      *string `json:"kecamatan"`
	Kelurahan      *string `json:"kelurahan"`
	Address        *string `json:"address"`
	LocationType   *string `json:"location_type"`
	PrimaryPhone   *string `json:"primary_phone"`
	SecondaryPhone *string `json:"secondary_phone"`
	LetterFile     *string `json:"letter_file"`
	LogoFile       *string `json:"logo_file"`
	ThemeColor     *string `json:"theme_color"`
	WebsiteStatus  string  `json:"website_status"`
	Status         string  `json:"status"`
	CreatedAt      string  `json:"created_at"`
	UpdatedAt      string  `json:"updated_at"`
}

// Create membuat toko baru dengan validasi.
func (s *Service) Create(ctx context.Context, input CreateInput) (*StoreDTO, error) {
	if !s.Ready() {
		return nil, ErrDatabaseUnready
	}

	if strings.TrimSpace(input.StoreName) == "" {
		return nil, &FieldError{Field: "store_name", Message: "Nama toko wajib diisi."}
	}

	if strings.TrimSpace(input.Code) == "" {
		return nil, &FieldError{Field: "code", Message: "Kode toko wajib diisi."}
	}

	if input.WebsiteStatus == "" {
		input.WebsiteStatus = "live"
	}

	if input.Status == "" {
		input.Status = "ACTIVE"
	}

	var tenantID uuid.UUID
	var tenantSlug string
	var err error

	if strings.TrimSpace(input.TenantID) == "" {
		tenantSlug = normalizeTenantSlug(input.TenantSlug)
		if tenantSlug == "" {
			tenantSlug = normalizeTenantSlug(input.Code)
		}
		if tenantSlug == "" {
			tenantSlug = normalizeTenantSlug("store-" + input.StoreName)
		}
		if !validTenantSlug(tenantSlug) {
			return nil, &FieldError{Field: "tenant_slug", Message: "Slug tenant tidak valid."}
		}
		tenantID, err = s.repo.EnsureTenant(ctx, tenantSlug, input.StoreName)
	} else {
		tenantID, err = parseUUID(input.TenantID)
	}

	if err != nil {
		return nil, &FieldError{Field: "tenant_id", Message: "ID tenant tidak valid."}
	}

	repoInput := RepoCreateInput{
		TenantID:       tenantID,
		Code:           input.Code,
		StoreName:      input.StoreName,
		Warehouse:      input.Warehouse,
		Province:       input.Province,
		City:           input.City,
		Kecamatan:      input.Kecamatan,
		Kelurahan:      input.Kelurahan,
		Address:        input.Address,
		LocationType:   input.LocationType,
		PrimaryPhone:   input.PrimaryPhone,
		SecondaryPhone: input.SecondaryPhone,
		LetterFile:     input.LetterFile,
		LogoFile:       input.LogoFile,
		ThemeColor:     input.ThemeColor,
		WebsiteStatus:  input.WebsiteStatus,
		Status:         input.Status,
	}

	st, err := s.repo.Create(ctx, repoInput)

	if err != nil {
		return nil, err
	}

	if st.TenantSlug == "" {
		st.TenantSlug = tenantSlug
	}

	dto := toDTO(st)

	if s.provisioner != nil {
		info, provErr := s.provisioner.Provision(ctx, st.TenantID, st.ID, st.Code, st.StoreName)

		if provErr != nil {
			s.logger.Error("provisioning database cabang gagal", "store_id", st.ID, "err", provErr)
			dto.BranchStatus = "failed"
			dto.BranchError = provErr.Error()
		} else {
			dto.BranchStatus = info.Status
			dto.BranchDatabase = info.DatabaseName
			dto.BranchMode = info.Mode
		}
	}

	return dto, nil
}

// Provision membuat ulang database cabang untuk toko yang sudah ada.
func (s *Service) Provision(ctx context.Context, id string) (*StoreDTO, error) {
	if !s.Ready() {
		return nil, ErrDatabaseUnready
	}
	uid, err := parseUUID(id)
	if err != nil {
		return nil, &FieldError{Field: "id", Message: "ID toko tidak valid."}
	}
	st, err := s.repo.GetByID(ctx, uid)
	if err != nil {
		return nil, err
	}
	dto := toDTO(st)
	if s.provisioner == nil {
		return nil, errors.New("provisioner cabang belum dikonfigurasi")
	}
	info, provErr := s.provisioner.Provision(ctx, st.TenantID, st.ID, st.Code, st.StoreName)
	if provErr != nil {
		dto.BranchStatus = "failed"
		dto.BranchError = provErr.Error()
		return dto, provErr
	}
	dto.BranchStatus = info.Status
	dto.BranchDatabase = info.DatabaseName
	dto.BranchMode = info.Mode
	return dto, nil
}

// List mengambil daftar toko.
func (s *Service) List(ctx context.Context, limit, offset int) ([]StoreDTO, int, error) {
	if !s.Ready() {
		return nil, 0, ErrDatabaseUnready
	}

	stores, err := s.repo.List(ctx, limit, offset)

	if err != nil {
		return nil, 0, err
	}

	total, err := s.repo.Count(ctx)

	if err != nil {
		return nil, 0, err
	}

	dtos := make([]StoreDTO, len(stores))

	for i, st := range stores {
		dto := toDTO(&st)
		dtos[i] = *dto
	}

	return dtos, total, nil
}

// GetByID mengambil satu toko.
func (s *Service) GetByID(ctx context.Context, id string) (*StoreDTO, error) {
	if !s.Ready() {
		return nil, ErrDatabaseUnready
	}

	uid, err := parseUUID(id)

	if err != nil {
		return nil, &FieldError{Field: "id", Message: "ID toko tidak valid."}
	}

	st, err := s.repo.GetByID(ctx, uid)

	if err != nil {
		return nil, err
	}

	return toDTO(st), nil
}

// Update memperbarui toko.
func (s *Service) Update(ctx context.Context, id string, input UpdateInput) (*StoreDTO, error) {
	if !s.Ready() {
		return nil, ErrDatabaseUnready
	}

	uid, err := parseUUID(id)

	if err != nil {
		return nil, &FieldError{Field: "id", Message: "ID toko tidak valid."}
	}

	repoInput := RepoUpdateInput{
		StoreName:      input.StoreName,
		Warehouse:      input.Warehouse,
		Province:       input.Province,
		City:           input.City,
		Kecamatan:      input.Kecamatan,
		Kelurahan:      input.Kelurahan,
		Address:        input.Address,
		LocationType:   input.LocationType,
		PrimaryPhone:   input.PrimaryPhone,
		SecondaryPhone: input.SecondaryPhone,
		LetterFile:     input.LetterFile,
		LogoFile:       input.LogoFile,
		ThemeColor:     input.ThemeColor,
		WebsiteStatus:  input.WebsiteStatus,
		Status:         input.Status,
	}

	st, err := s.repo.Update(ctx, uid, repoInput)

	if err != nil {
		return nil, err
	}

	return toDTO(st), nil
}

// Delete menghapus toko.
func (s *Service) Delete(ctx context.Context, id string) error {
	if !s.Ready() {
		return ErrDatabaseUnready
	}

	uid, err := parseUUID(id)

	if err != nil {
		return &FieldError{Field: "id", Message: "ID toko tidak valid."}
	}

	return s.repo.Delete(ctx, uid)
}

// toDTO mengonversi model repository menjadi DTO pointer.
func toDTO(st *Store) *StoreDTO {
	id := st.ID.String()
	tenantID := st.TenantID.String()

	return &StoreDTO{
		ID:             &id,
		TenantID:       &tenantID,
		TenantSlug:     st.TenantSlug,
		Code:           st.Code,
		StoreName:      st.StoreName,
		Warehouse:      st.Warehouse,
		Province:       st.Province,
		City:           st.City,
		Kecamatan:      st.Kecamatan,
		Kelurahan:      st.Kelurahan,
		Address:        st.Address,
		LocationType:   st.LocationType,
		PrimaryPhone:   st.PrimaryPhone,
		SecondaryPhone: st.SecondaryPhone,
		LetterFile:     st.LetterFile,
		LogoFile:       st.LogoFile,
		ThemeColor:     st.ThemeColor,
		WebsiteStatus:  st.WebsiteStatus,
		Status:         st.Status,
		CreatedAt:      st.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
		UpdatedAt:      st.UpdatedAt.Format("2006-01-02T15:04:05Z07:00"),
	}
}

func normalizeTenantSlug(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))

	var b strings.Builder
	lastDash := false

	for _, r := range value {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		case r == '-' || r == ' ' || r == '_' || r == '.':
			if b.Len() > 0 && !lastDash {
				b.WriteByte('-')
				lastDash = true
			}
		}
	}

	return strings.Trim(b.String(), "-")
}

func validTenantSlug(value string) bool {
	return len(value) > 0 && len(value) <= 63 &&
		value[0] != '-' && value[len(value)-1] != '-'
}

// parseUUID mengurai string ke uuid.UUID.
func parseUUID(s string) (uuid.UUID, error) {
	return uuid.Parse(s)
}

// Errors.
var (
	ErrDatabaseUnready = errors.New("database belum siap")
)
