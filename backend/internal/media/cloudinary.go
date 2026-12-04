package media

import (
	"context"
	"errors"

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
	cld    *cloudinary.Cloudinary
	folder string
}

// New membuat service Cloudinary dari kredensial yang diberikan.
func New(cloudName, apiKey, apiSecret, folder string) (*Service, error) {
	cld, err := cloudinary.NewFromParams(cloudName, apiKey, apiSecret)

	if err != nil {
		return nil, err
	}

	cld.Config.URL.Secure = true

	return &Service{cld: cld, folder: folder}, nil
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
