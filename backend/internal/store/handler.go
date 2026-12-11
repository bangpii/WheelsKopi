package store

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

// Handler menangani HTTP request untuk toko.
type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

// Mount mendaftarkan route toko pada router.
func (h *Handler) Mount(r chi.Router, authMiddleware func(http.Handler) http.Handler, roleMiddleware func(...string) func(http.Handler) http.Handler) {
	r.Route("/stores", func(r chi.Router) {
		r.Get("/", h.List)

		protected := r.With(authMiddleware, roleMiddleware("Administrator", "Owner"))

		protected.Post("/", h.Create)
		protected.Get("/{id}", h.GetByID)
		protected.Put("/{id}", h.Update)
		protected.Delete("/{id}", h.Delete)
		protected.Post("/{id}/provision", h.Provision)
	})
}

func (h *Handler) respondJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (h *Handler) respondError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrNotFound):
		h.respondJSON(w, http.StatusNotFound, map[string]string{"error": "toko tidak ditemukan", "code": "not_found"})
	case errors.Is(err, ErrDatabaseUnready):
		h.respondJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "database belum siap", "code": "database_unready"})
	case errors.Is(err, ErrCentralStoreProtected):
		h.respondJSON(w, http.StatusConflict, map[string]string{"error": "toko pusat tidak dapat dihapus", "code": "central_store_protected"})
	default:
		var fieldErr *FieldError
		if errors.As(err, &fieldErr) {
			h.respondJSON(w, http.StatusBadRequest, map[string]string{
				"error": fieldErr.Message,
				"code":  "validation_error",
				"field": fieldErr.Field,
			})
			return
		}
		h.respondJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error(), "code": "internal_error"})
	}
}

// List mengambil daftar toko.
// GET /api/v1/stores?limit=10&offset=0
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	limitStr := r.URL.Query().Get("limit")
	offsetStr := r.URL.Query().Get("offset")

	limit := 50
	offset := 0

	if limitStr != "" {
		if v, err := strconv.Atoi(limitStr); err == nil && v > 0 {
			limit = v
		}
	}
	if offsetStr != "" {
		if v, err := strconv.Atoi(offsetStr); err == nil && v >= 0 {
			offset = v
		}
	}

	stores, total, err := h.service.List(r.Context(), limit, offset)

	if err != nil {
		h.respondError(w, err)
		return
	}

	h.respondJSON(w, http.StatusOK, map[string]any{
		"stores": stores,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// Create membuat toko baru.
// POST /api/v1/stores
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var input CreateInput

	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		h.respondJSON(w, http.StatusBadRequest, map[string]string{
			"error": "body JSON tidak valid",
			"code":  "invalid_body",
		})
		return
	}

	dto, err := h.service.Create(r.Context(), input)

	if err != nil {
		h.respondError(w, err)
		return
	}

	h.respondJSON(w, http.StatusCreated, map[string]any{"store": dto})
}

// GetByID mengambil satu toko.
// GET /api/v1/stores/{id}
func (h *Handler) GetByID(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	dto, err := h.service.GetByID(r.Context(), id)

	if err != nil {
		h.respondError(w, err)
		return
	}

	h.respondJSON(w, http.StatusOK, map[string]any{"store": dto})
}

// Update memperbarui toko.
// PUT /api/v1/stores/{id}
func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	var input UpdateInput

	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		h.respondJSON(w, http.StatusBadRequest, map[string]string{
			"error": "body JSON tidak valid",
			"code":  "invalid_body",
		})
		return
	}

	dto, err := h.service.Update(r.Context(), id, input)

	if err != nil {
		h.respondError(w, err)
		return
	}

	h.respondJSON(w, http.StatusOK, map[string]any{"store": dto})
}

// Delete menghapus toko.
// DELETE /api/v1/stores/{id}
// Provision membuat database/schema cabang untuk toko.
// POST /api/v1/stores/{id}/provision
func (h *Handler) Provision(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	dto, err := h.service.Provision(r.Context(), id)

	if err != nil {
		h.respondError(w, err)
		return
	}

	h.respondJSON(w, http.StatusOK, map[string]any{"store": dto})
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	if err := h.service.Delete(r.Context(), id); err != nil {
		h.respondError(w, err)
		return
	}

	h.respondJSON(w, http.StatusOK, map[string]string{"ok": "true", "message": "toko berhasil dihapus"})
}
