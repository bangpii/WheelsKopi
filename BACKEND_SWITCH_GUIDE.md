# Panduan Peralihan Frontend: Static <-> Backend

## Status Saat Ini (Static)

Frontend WheelsKopi sedang berjalan dalam mode **STATIC** (untuk deploy ke Vercel gratis).

- Data disimpan di `localStorage` browser (key: `wheelskopi_logged_in_user`, `wheelskopi_v5_stores`, dll.)
- Login menggunakan `seedUsers` dari `lib/context/data-context.tsx`
- Tidak perlu backend untuk berjalan
- File `lib/api.ts` ada tapi **tidak digunakan** oleh frontend saat ini

## Backend (Tetap Utuh)

Backend Go masih lengkap dan tidak diubah, ada di folder `backend/`.

| Item | Detail |
|------|--------|
| Folder | `backend/` |
| Port | `8088` |
| Bahasa | Go 1.26.10 |
| Framework | chi v5 |
| Database | PostgreSQL `wheelskopi` di `127.0.0.1:5432` |
| DB User | `wheelskopi` / `wheelskopi_dev_7f3a` |
| JWT Secret | di `backend/.env` |

### Endpoint Auth yang Sudah Jadi

```
GET  /api/v1/auth/setup-status
POST /api/v1/auth/register-admin
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
GET  /api/v1/auth/me      (butuh Bearer token)
```

### Endpoint Store yang Sudah Jadi

```
GET    /api/v1/stores
POST   /api/v1/stores     (Administrator / Owner only)
GET    /api/v1/stores/{id}
PUT    /api/v1/stores/{id}
DELETE /api/v1/stores/{id}
```

## Cara Aktifkan Kembali Mode Backend di Frontend

Kalau nanti disuruh kembali ke mode backend, lakukan hal berikut:

### 1. Restore 3 File Frontend ke Versi Backend

File-file ini saat ini sudah dikembalikan ke versi static (via `git restore`). Simpan cadangan versi backend di tempat aman, atau minta Kilo untuk menuliskan ulang kembali:

- `lib/auth.ts` — perlu ditulis ulang dengan fungsi backend (`authenticate`, `registerAdmin`, `checkSetupStatus`, `refreshSession`, `validateSession`, `logout`)
- `components/auth-gate.tsx` — perlu ditulis ulang dengan validasi `/me` + refresh token
- `components/login-modal.tsx` — perlu ditulis ulang dengan setup-status + register-admin flow

### 2. Pastikan Backend Berjalan

```bash
cd backend
go run ./cmd/api
```

Backend akan jalan di `http://localhost:8088`.

### 3. Pastikan Database Sudah Di-Setup

```bash
cd backend
# Jalankan migrasi (kalau belum)
make migrate-up

# Jalankan seed store (opsional, untuk data toko awal)
psql -h 127.0.0.1 -p 5432 -U wheelskopi -d wheelskopi -f seeds/store_seed.sql
```

### 4. Cek `NEXT_PUBLIC_API_URL`

Pastikan di file `.env` frontend ada:

```
NEXT_PUBLIC_API_URL=http://localhost:8088
```

## File Penting

| File | Fungsi |
|------|--------|
| `lib/api.ts` | Wrapper fetch + fungsi API (login, register, refresh, logout, /me, stores) — **sudah siap, tidak digunakan saat mode static** |
| `lib/auth.ts` | Logika autentikasi frontend (saat ini versi static) |
| `components/auth-gate.tsx` | Gate halaman (saat ini versi static) |
| `components/login-modal.tsx` | Modal login/register (saat ini versi static) |
| `lib/context/data-context.tsx` | Data provider dengan seedUsers (mode static) |
| `backend/.env` | Konfigurasi backend (DB, JWT, CORS, Cloudinary) |
| `backend/seeds/store_seed.sql` | Seed data toko awal ke database |
| `backend/docs/multi-branch-architecture.md` | Rencana arsitektur multi-branch (DRAF) |

## Load Test (Opsional)

File load test ada di `backend/loadtest/main.go`. Jalankan untuk mengecek performa backend:

```bash
cd backend/loadtest
go run main.go
```

## Catatan Penting

- Jangan hapus folder `backend/` — database dan semua kode auth/store masih ada di sana.
- Jangan hapus database PostgreSQL `wheelskopi` — data toko & user masih tersimpan di sana.
- Mode static cocok untuk Vercel gratis (tanpa server backend).
- Mode backend diperlukan kalau ingin multi-user, database terpusat, dan fitur multi-cabang (Fase 2).
