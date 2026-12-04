# Rencana Arsitektur Pusat–Cabang (Multi-Database)

Status: **DRAF / BELUM FINAL**
Tujuan: saat user membuat Store baru / membuka cabang, sistem otomatis membuat database untuk cabang itu, lalu cabang terhubung ke pusat. Data pusat dan cabang saling berhubungan.

---

## 1. Gambaran Besar

```
                         ┌─────────────────────────────┐
                         │        DB PUSAT              │
                         │  (wheelskopi_central)        │
                         │                              │
                         │  • tenants / stores          │
                         │  • users, roles, permissions │
                         │  • katalog produk global     │
                         │  • supplier / payment global │
                         │  • branch_databases          │
                         │  • outbox / inbox sync       │
                         │  • tabel agregat laporan     │
                         └──────────────┬──────────────┘
                                        │ mapping hostname → DB cabang
                                        │ sync master ↓ / sync transaksi ↑
              ┌─────────────────────────┼─────────────────────────┐
              │                         │                         │
     ┌────────▼────────┐       ┌────────▼────────┐       ┌────────▼────────┐
     │ DB CABANG A     │       │ DB CABANG B     │       │ DB CABANG C     │
     │ transaksi lokal │       │ transaksi lokal │       │ transaksi lokal │
     └─────────────────┘       └─────────────────┘       └─────────────────┘
```

- **Pusat** = otak: identitas, user, master global, provisioning cabang, laporan agregat.
- **Cabang** = operasional: transaksi harian milik cabang itu sendiri.
- Tidak ada foreign key lintas database. Semua baris tetap membawa `tenant_id` / `store_id` sebagai kunci routing & agregasi.

---

## 2. Keputusan yang Sudah Pasti

1. **DB fisik terpisah per cabang.** Setiap cabang punya database PostgreSQL sendiri
   (`wheelskopi_branch_<kode>`). Tidak ada cabang yang berbagi DB.
2. **Cabang tetap jalan walau pusat down.** Karena cabang berada di luar kota dan jaringan
   ke pusat bisa putus, operasional cabang berjalan penuh secara lokal. Transaksi tetap
   tersimpan di DB cabang; sinkronisasi ke pusat menyusul (antre di outbox) saat koneksi pulih.
3. **Isolasi kegagalan antar cabang.** Satu cabang error/down/migrasi gagal tidak boleh
   mengganggu cabang lain maupun pusat. Pool koneksi, worker sync, dan proses provisioning
   dijalankan terpisah per cabang.
4. **Akses pusat dibatasi hanya untuk role `Administrator` dan `Owner`.**
   Role lain (Kepala Toko, Kasir, Mekanik, Finance, Staff Gudang) hanya bekerja di lingkup cabang.
5. Pusat yang membuat dan mengelola database cabang (provisioning otomatis).
6. Dokumen ini disusun dulu; implementasi menyusul setelah fitur lain selesai.

---

## 3. Pembagian Data — Pusat vs Cabang

| Domain | Pemilik | Catatan |
|---|---|---|
| tenants, stores | Pusat | Sumber kebenaran |
| users, roles, permissions, refresh_tokens, otp | Pusat | Login terpusat |
| products, product_categories, suppliers, payments, services, library_cars, communities, customer_types, spend_categories | Pusat (master) | Disalin ke cabang saat provisioning & saat berubah |
| customers | Pusat + cabang | Customer global pusat, customer lokal cabang; perlu aturan dedup |
| inventory_stocks, stock_movements | Cabang | Stok fisik per cabang |
| sellouts, invoices, work_orders, movements, daily_spends, purchase_orders, receipts, trades, daily_ops | Cabang | Transaksi lokal |
| finance_store_* | Cabang | Tutup buku per cabang |
| laporan global (sellout global, profit, daily spend global) | Pusat | Dibaca dari tabel agregat hasil sync |

Prinsip: **master mengalir turun (pusat → cabang), transaksi mengalir naik (cabang → pusat).**

---

## 4. Alur Membuat Cabang Baru (Provisioning)

1. Admin/Owner di pusat membuka halaman Store → tambah Store baru.
2. Pusat menyimpan `tenants` + `stores` dengan status `provisioning`.
3. Service provisioner (worker Go) membuat database fisik baru:
   - nama: `wheelskopi_branch_<kode>` (contoh: `wheelskopi_branch_wk_mdn_01`)
   - role/credential PostgreSQL khusus cabang.
4. Jalankan **migrasi khusus cabang** ke DB baru.
5. Salin master global dari pusat ke DB cabang (ID UUID tetap sama).
6. Simpan konfigurasi koneksi ke tabel `branch_databases` di pusat
   (host, port, db_name, username, password terenkripsi AES-256-GCM, status).
7. Update store: `status = ACTIVE`, `website_status = live`.
8. Subdomain cabang diarahkan ke backend; tenant resolver mengaktifkan cabang.

Rollback: jika salah satu langkah gagal → hapus DB yang setengah jadi, tandai store `provisioning_failed`, catat error.

---

## 5. Routing Request Cabang (Tenant Resolver)

1. Request masuk ke `cabang.wheelskopi.com` (atau JWT membawa claim tenant).
2. Middleware resolver memetakan hostname → `branch_databases` (cache di Redis).
3. Ambil credential terenkripsi → decrypt → buat / ambil `pgxpool` dari registry pool (lazy + cache).
4. Semua query operasional memakai pool cabang tersebut.
5. Login user dicek ke DB pusat (user terpusat), JWT memuat `tenant` + `store` + `role`.

Catatan: registry pool perlu batas jumlah pool + idle timeout supaya connection tidak bengkak saat cabang banyak.

---

## 6. Sinkronisasi Pusat ↔ Cabang

### Master: pusat → cabang
- Setiap perubahan master global menulis event ke outbox pusat.
- Worker mendorong perubahan ke DB semua cabang (atau cabang yang relevan).
- ID UUID dipertahankan agar relasi tetap konsisten.

### Transaksi: cabang → pusat
- Cabang menulis event ke tabel `sync_outbox` di DB cabang dalam transaksi yang sama dengan data operasional.
- Worker cabang mengirim event ke API pusat (idempoten, pakai `event_id`).
- Pusat menyimpan ke `sync_inbox` + tabel agregat laporan.
- Jika pusat down, event menumpuk di outbox dan dikirim saat pusat hidup lagi.

### Mutasi antar cabang
- Dicatat di pusat sebagai transfer, lalu difan-out sebagai event ke cabang asal & tujuan.

### Idempotensi & konflik
- Setiap event punya `event_id` (UUID) dan `occurred_at`.
- Pusat menyimpan `processed_event_ids` agar tidak dobel.
- Untuk konflik data, gunakan strategi last-write-wins per field atau antrean review manual (perlu diputuskan).

---

## 7. Struktur Migrasi Target

Saat ini migrasi berada di `backend/migrations/` dan berlaku untuk satu DB. Ke depan dipisah:

```
backend/migrations/
  central/     # tenants, stores, users, roles, permissions,
               # katalog master global, branch_databases,
               # sync_outbox/inbox, tabel agregat laporan
  branch/      # salinan master yang dipakai lokal, transaksi,
               # finance, view lokal
```

- Provisioner menjalankan migrasi `branch/` ke tiap DB cabang baru.
- Migrasi `central/` dijalankan sekali di DB pusat.
- Perlu tabel versi migrasi terpisah di tiap DB (sudah otomatis oleh golang-migrate).
- Perubahan skema cabang harus diterapkan ke **semua** DB cabang (job migrasi massal).

---

## 8. Tabel Baru yang Dibutuhkan (Rencana)

### Di pusat
- `branch_databases`: id, store_id, db_name, host, port, username, password_encrypted, status (`provisioning/active/failed`), last_synced_at.
- `sync_outbox`: id, event_id, aggregate, aggregate_id, payload jsonb, created_at, published_at.
- `sync_inbox`: id, event_id unique, source_tenant_id, payload jsonb, processed_at.
- `processed_events`: event_id unique, processed_at.
- `report_sellout`, `report_profit`, `report_daily_spend`, `report_stock` (agregat hasil sync).

### Di cabang
- `sync_outbox`: event transaksi untuk dikirim ke pusat.
- `sync_state`: versi master terakhir yang diterima.
- `branch_settings`: identitas cabang (kode, tenant, dsb).

---

## 9. Di Luar Cakupan / Belum Diputuskan

Pertanyaan terbuka (perlu jawaban sebelum implementasi):

1. **Sinkronisasi**: outbox async (disarankan), dual-write real-time, atau pusat pull via API?
2. **Login**: terpusat di DB pusat (disarankan) atau tiap cabang punya tabel user sendiri?
3. **Customer**: global di pusat, lokal di cabang, atau hybrid? Bagaimana dedup?
4. **Kebijakan konflik sync**: last-write-wins, versioning, atau review manual?

---

## 10. Urutan Pengerjaan yang Diusulkan (nanti)

1. Finalisasi keputusan di bagian 9.
2. Pisahkan migrasi jadi `central/` dan `branch/`.
3. Tambah tabel `branch_databases` + service provisioning (buat DB, migrasi, seed master).
4. Tambah tenant resolver + registry pool cabang.
5. Terapkan login terpusat + pembatasan pusat ke role Administrator/Owner.
6. Tambah outbox/inbox + worker sync transaksi.
7. Bangun tabel agregat laporan di pusat.

> Catatan: implementasi ditunda sampai fitur lain selesai. Dokumen ini jadi acuan saat mulai dikerjakan.
