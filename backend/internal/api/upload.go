package api

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"time"

	_ "image/gif"
)

const (
	maxUploadInputBytes = 25 << 20
	maxUploadOutputBytes = 2 << 20
)

var errImageTooLarge = errors.New("ukuran gambar masih melebihi 2 MB setelah kompresi")

func (h *Handler) handleUpload(w http.ResponseWriter, r *http.Request) {
	if h.deps.Media == nil {
		writeError(w, http.StatusServiceUnavailable, "cloudinary_unready", "Cloudinary belum dikonfigurasi.")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxUploadInputBytes)
	if err := r.ParseMultipartForm(maxUploadInputBytes); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_form", "Gagal membaca form: "+err.Error())
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "missing_file", "Field 'file' wajib diisi.")
		return
	}
	defer file.Close()

	original, err := io.ReadAll(file)
	if err != nil {
		writeError(w, http.StatusBadRequest, "read_failed", "Gagal membaca file.")
		return
	}

	payload, contentType, compressed, err := compressToLimit(original, maxUploadOutputBytes)
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", err.Error())
		return
	}

	resourceType := r.FormValue("resource_type")
	if resourceType == "" {
		resourceType = "auto"
	}
	if compressed {
		resourceType = "image"
	}

	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()

	result, err := h.deps.Media.Upload(ctx, bytes.NewReader(payload), resourceType)
	if err != nil {
		h.deps.Logger.Error("upload cloudinary gagal", "err", err)
		writeError(w, http.StatusBadGateway, "upload_failed", "Upload ke Cloudinary gagal: "+err.Error())
		return
	}

	h.broadcast("media.uploaded", map[string]any{
		"filename": header.Filename,
		"url":      result.SecureURL,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"filename":       header.Filename,
		"content_type":   contentType,
		"original_bytes": len(original),
		"bytes":          len(payload),
		"compressed":     compressed,
		"max_bytes":      maxUploadOutputBytes,
		"result":         result,
	})
}

func compressToLimit(data []byte, limit int64) ([]byte, string, bool, error) {
	detected := http.DetectContentType(data)
	img, format, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		if int64(len(data)) > limit {
			return nil, detected, false, errImageTooLarge
		}
		return data, detected, false, nil
	}

	if int64(len(data)) <= limit && (format == "jpeg" || format == "png") {
		return data, detected, false, nil
	}

	alpha := hasAlpha(img)
	contentType := "image/jpeg"
	if alpha || format == "png" {
		contentType = "image/png"
	}

	scale := 1.0
	for attempts := 0; attempts < 8; attempts++ {
		resized := resizeNearest(img, scale)
		if alpha || format == "png" {
			buf := &bytes.Buffer{}
			encoder := png.Encoder{CompressionLevel: png.BestCompression}
			if err := encoder.Encode(buf, resized); err == nil && int64(buf.Len()) <= limit {
				return buf.Bytes(), contentType, true, nil
			}
		}
		for quality := 85; quality >= 35; quality -= 10 {
			buf := &bytes.Buffer{}
			if err := jpeg.Encode(buf, resized, &jpeg.Options{Quality: quality}); err != nil {
				continue
			}
			if int64(buf.Len()) <= limit {
				return buf.Bytes(), "image/jpeg", true, nil
			}
		}
		scale *= 0.75
	}

	return nil, contentType, false, errImageTooLarge
}

func hasAlpha(img image.Image) bool {
	bounds := img.Bounds()
	for y := bounds.Min.Y; y < bounds.Max.Y; y += 4 {
		for x := bounds.Min.X; x < bounds.Max.X; x += 4 {
			if _, _, _, a := img.At(x, y).RGBA(); a < 0xffff {
				return true
			}
		}
	}
	return false
}

func resizeNearest(src image.Image, scale float64) image.Image {
	if scale >= 0.999 {
		return src
	}
	bounds := src.Bounds()
	width := int(float64(bounds.Dx()) * scale)
	height := int(float64(bounds.Dy()) * scale)
	if width < 1 {
		width = 1
	}
	if height < 1 {
		height = 1
	}
	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		sy := bounds.Min.Y + y*bounds.Dy()/height
		for x := 0; x < width; x++ {
			sx := bounds.Min.X + x*bounds.Dx()/width
			dst.Set(x, y, src.At(sx, sy))
		}
	}
	return dst
}
