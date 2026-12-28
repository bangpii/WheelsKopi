package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// syncRolesToBranches meneruskan perubahan role dan izin di pusat (buat, ubah
// nama, simpan izin dari Utility, hapus) ke database cabang. Berjalan setelah
// respons sukses dan tidak menunda respons ke browser.
func (h *Handler) syncRolesToBranches(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h.deps.Branch == nil || h.deps.Branch.Mode() != "database" ||
			r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}

		cw := &captureWriter{ResponseWriter: w}
		next.ServeHTTP(cw, r)

		status := cw.status
		if status == 0 {
			status = http.StatusOK
		}
		if status < 200 || status >= 300 {
			return
		}

		id := strings.TrimSpace(chi.URLParam(r, "id"))
		if id == "" {
			var payload struct {
				Data struct {
					ID string `json:"id"`
				} `json:"data"`
			}
			if err := json.Unmarshal(cw.body.Bytes(), &payload); err == nil {
				id = strings.TrimSpace(payload.Data.ID)
			}
		}
		if id == "" {
			return
		}

		// DELETE /roles/{id} menghapus role; PUT /roles/{id}/permissions tidak.
		deleted := r.Method == http.MethodDelete

		go func() {
			defer func() {
				if rec := recover(); rec != nil {
					h.deps.Logger.Error("panic sinkron role ke cabang", "role_id", id, "panic", rec)
				}
			}()

			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()

			if err := h.deps.Branch.SyncRoleToBranches(ctx, id, deleted); err != nil {
				h.deps.Logger.Warn("sinkron role ke cabang gagal", "role_id", id, "err", err)
			}
			// Kabari ulang setelah database cabang diperbarui, supaya user cabang
			// yang sedang login langsung memuat izin terbaru (realtime).
			h.broadcast("roles.permissions.updated", map[string]string{"role_id": id})
		}()
	})
}