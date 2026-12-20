package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// captureWriter merekam status dan isi respons agar id user yang baru dibuat
// bisa dibaca setelah handler selesai.
type captureWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (c *captureWriter) WriteHeader(code int) {
	c.status = code
	c.ResponseWriter.WriteHeader(code)
}

func (c *captureWriter) Write(b []byte) (int, error) {
	if c.status == 0 {
		c.status = http.StatusOK
	}
	if c.body.Len() < 1<<20 {
		c.body.Write(b)
	}

	return c.ResponseWriter.Write(b)
}

func (c *captureWriter) Unwrap() http.ResponseWriter { return c.ResponseWriter }

// syncUsersToBranches meneruskan perubahan user di pusat (tambah, ubah, status,
// hapus) ke database cabang yang berhak. Berjalan setelah respons sukses dan
// tidak menunda respons ke browser.
func (h *Handler) syncUsersToBranches(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h.deps.Branch == nil || h.deps.Branch.Mode() != "database" ||
			r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions ||
			strings.HasSuffix(r.URL.Path, "/password/reveal") {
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

		deleted := r.Method == http.MethodDelete

		go func() {
			// Panic di goroutine tidak ditangkap middleware Recoverer dan akan
			// mematikan seluruh backend, jadi tangkap di sini.
			defer func() {
				if rec := recover(); rec != nil {
					h.deps.Logger.Error("panic sinkron user ke cabang", "user_id", id, "panic", rec)
				}
			}()

			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()

			if err := h.deps.Branch.SyncUserToBranches(ctx, id, deleted); err != nil {
				h.deps.Logger.Warn("sinkron user ke cabang gagal", "user_id", id, "err", err)
			}
		}()
	})
}