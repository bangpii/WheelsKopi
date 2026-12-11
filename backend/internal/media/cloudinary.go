package media

import (
	"context"
	"errors"
	"net/url"
	"strings"

	"github.com/cloudinary/cloudinary-go/v2"
	"github.com/cloudinary/cloudinary-go/v2/api/uploader"
)

// UploadResult adalah hasil unggah yang ramah untuk dikirim ke frontend.
type UploadResult struct {
	PublicID     string `json:"public_id"`
	URL          string `json:"url"`
	SecureURL    string `json:"secure_url"`
	Format       string `json:"format"`
	ResourceType string `json:"resource_type"`
	Bytes        int    `json:"bytes"`
}

// Service membungkus client Cloudinary.
type Service struct {
	cld       *cloudinary.Cloudinary
	folder    string
	cloudName string
}

// New membuat service Cloudinary dari kredensial yang diberikan.
func New(cloudName, apiKey, apiSecret, folder string) (*Service, error) {
	cld, err := cloudinary.NewFromParams(cloudName, apiKey, apiSecret)

	if err != nil {
		return nil, err
	}

	cld.Config.URL.Secure = true

	return &Service{cld: cld, folder: folder, cloudName: cloudName}, nil
}

// Upload mengunggah file ke Cloudinary. file sebaiknya berupa *multipart.FileHeader
// agar nama dan ekstensi asli dipertahankan. resourceType: "image" | "video" | "raw" | "auto".
func (s *Service) Upload(ctx context.Context, file any, resourceType string) (UploadResult, error) {
	if resourceType == "" {
		resourceType = "auto"
	}

	result, err := s.cld.Upload.Upload(ctx, file, uploader.UploadParams{
		Folder:       s.folder,
		ResourceType: resourceType,
	})

	if err != nil {
		return UploadResult{}, err
	}

	if result == nil {
		return UploadResult{}, errors.New("respons Cloudinary kosong")
	}

	if result.Error.Message != "" {
		return UploadResult{}, errors.New(result.Error.Message)
	}

	return UploadResult{
		PublicID:     result.PublicID,
		URL:          result.URL,
		SecureURL:    result.SecureURL,
		Format:       result.Format,
		ResourceType: result.ResourceType,
		Bytes:        result.Bytes,
	}, nil
}

// DeleteByURL menghapus asset Cloudinary berdasarkan URL secure-nya. URL yang
// bukan milik Cloudinary (data URL, nama file lokal) diabaikan. Idempoten:
// asset yang sudah tidak ada dianggap berhasil.
func (s *Service) DeleteByURL(ctx context.Context, rawURL string) error {
	if s == nil || s.cld == nil {
		return nil
	}

	publicID, resourceType, ok := s.parseAssetURL(rawURL)
	if !ok {
		return nil
	}

	invalidate := true

	result, err := s.cld.Upload.Destroy(ctx, uploader.DestroyParams{
		PublicID:     publicID,
		ResourceType: resourceType,
		Invalidate:   &invalidate,
	})
	if err != nil {
		return err
	}

	if result != nil && result.Error.Message != "" {
		return errors.New(result.Error.Message)
	}

	return nil
}

func (s *Service) parseAssetURL(rawURL string) (string, string, bool) {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" || !strings.HasPrefix(strings.ToLower(rawURL), "http") {
		return "", "", false
	}

	parsed, err := url.Parse(rawURL)
	if err != nil || !strings.EqualFold(parsed.Hostname(), "res.cloudinary.com") {
		return "", "", false
	}

	parts := strings.Split(strings.Trim(parsed.Path, "/"), "/")
	if len(parts) < 4 {
		return "", "", false
	}
	if s.cloudName != "" && parts[0] != s.cloudName {
		return "", "", false
	}

	resourceType := parts[1]

	switch resourceType {
	case "image", "video", "raw":
	default:
		return "", "", false
	}

	if parts[2] != "upload" {
		return "", "", false
	}

	rest := parts[3:]
	index := 0

	for index < len(rest) {
		segment := rest[index]
		if len(segment) > 1 && segment[0] == 'v' && allDigits(segment[1:]) {
			index++
			break
		}
		index++
	}

	if index >= len(rest) {
		return "", "", false
	}

	publicID := strings.Join(rest[index:], "/")
	if resourceType != "raw" {
		if dot := strings.LastIndex(publicID, "."); dot > 0 {
			publicID = publicID[:dot]
		}
	}

	if publicID == "" {
		return "", "", false
	}

	return publicID, resourceType, true
}

func allDigits(value string) bool {
	if value == "" {
		return false
	}

	for _, r := range value {
		if r < '0' || r > '9' {
			return false
		}
	}

	return true
}
