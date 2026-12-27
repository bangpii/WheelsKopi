package api

import (
	"net/http"
	"strings"
	"sync"
)

// Pada cabang yang databasenya dipecah, tabel barang (produk, stok, PO,
// receipt) diakses lewat postgres_fdw. Transaksi di sisi database barang
// berjalan REPEATABLE READ, sehingga dua request tulis bersamaan yang mengubah
// baris yang sama gagal dengan SQLSTATE 40001. Frontend memang mengirim PO,
// receipt, produk, dan finance sekaligus, jadi request tulis ke satu database
// cabang di sini dijalankan bergantian.
var branchWriteLocks sync.Map // pool cabang -> *sync.Mutex

func (h *Handler) branchWriteLock(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pool := r.Context().Value(poolContextKey{})
		// Movement antar cabang menulis ke dua database dan mengunci sendiri.
		if _, matched := matchWriteRule(r.URL.Path); !matched || pool == nil || !isWrite(r.Method) || strings.Contains(r.URL.Path, movementPath) {
			next.ServeHTTP(w, r)
			return
		}
		value, _ := branchWriteLocks.LoadOrStore(pool, &sync.Mutex{})
		mu := value.(*sync.Mutex)
		mu.Lock()
		defer mu.Unlock()
		next.ServeHTTP(w, r)
	})
}
