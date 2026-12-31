package api

// Movement antar cabang: cabang peminta membuat permintaan, cabang pemberi
// meng-ACC, stok berpindah antar database cabang, lalu pembayarannya dilunasi
// belakangan.
//
// Dokumen permintaan disimpan di database PUSAT (tabel branch_transfers) karena
// dipakai dua cabang yang databasenya terpisah. Perubahan stok dan keuangan
// ditulis ke database cabang masing-masing, lalu disalin ke pusat oleh sinkron.
//
// Tidak ada transaksi lintas database, jadi setiap langkah dibuat aman diulang:
// bila ACC / pelunasan gagal di tengah jalan, menekan tombol yang sama sekali
// lagi melanjutkan tanpa memotong stok atau uang dua kali.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"wheelskopi-backend/internal/auth"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	transferWaiting    = "Menunggu"
	transferProcessing = "Diproses"
	transferApproved   = "Disetujui"
	transferRejected   = "Ditolak"
	transferCancelled  = "Dibatalkan"

	// Kategori Daily Spend untuk pembayaran movement. Baris ini hanya boleh
	// diubah dari menu Movement.
	movementSpendCategory = "Movement"

	movementPath = "/transactions/movements/requests"
)

var errMovementSpend = errors.New("Pengeluaran ini berasal dari pembayaran Movement. Ubah lewat menu Movement (Pembayaran > Batalkan pembayaran).")

// Satu proses tulis movement dalam satu waktu, supaya status dan kunci database
// cabang tidak saling menunggu.
var transferMu sync.Mutex

var transferReady sync.Map

const transferSchema = `
CREATE TABLE IF NOT EXISTS branch_transfers (
	id                 uuid PRIMARY KEY,
	number             text NOT NULL UNIQUE,
	requester_store_id uuid NOT NULL,
	requester_name     text NOT NULL,
	source_store_id    uuid NOT NULL,
	source_name        text NOT NULL,
	status             text NOT NULL DEFAULT 'Menunggu'
		CHECK (status IN ('Menunggu', 'Diproses', 'Disetujui', 'Ditolak', 'Dibatalkan')),
	request_date       date NOT NULL DEFAULT CURRENT_DATE,
	approved_date      date,
	arrival_date       date,
	paid               boolean NOT NULL DEFAULT false,
	paid_date          date,
	notes              text NOT NULL DEFAULT '',
	reject_reason      text NOT NULL DEFAULT '',
	items              jsonb NOT NULL DEFAULT '[]'::jsonb,
	total              numeric(18,2) NOT NULL DEFAULT 0,
	created_by         uuid,
	approved_by        uuid,
	created_at         timestamptz NOT NULL DEFAULT now(),
	updated_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE branch_transfers ADD COLUMN IF NOT EXISTS payments jsonb NOT NULL DEFAULT '[]'::jsonb`

type transferItem struct {
	ProductID string  `json:"productId"`
	Name      string  `json:"name"`
	Kind      string  `json:"kind"`
	Qty       int     `json:"qty"`
	Price     float64 `json:"price"`
	// UnitCost adalah modal cabang pemberi; tidak dikirim ke cabang peminta.
	UnitCost      *float64 `json:"unitCost,omitempty"`
	DestProductID string   `json:"destProductId,omitempty"`
	// SoldQty dihitung saat dibaca: sudah terjual di cabang peminta.
	SoldQty int `json:"soldQty,omitempty"`
	// Locked: harga sudah dikunci ACC sebelumnya (movement diubah).
	Locked bool `json:"locked,omitempty"`
}

// installment adalah satu kali pembayaran movement (boleh bertahap).
type installment struct {
	// ID kosong = pelunasan lama (sebelum ada pembayaran bertahap).
	ID     string  `json:"id"`
	Amount float64 `json:"amount"`
	Date   string  `json:"date"`
	Done   bool    `json:"done"`
	// SpendPending: pembayaran sudah masuk Finance Store pemberi, tetapi cabang
	// peminta belum mengonfirmasinya ke Daily Spend. Data lama = false (sudah tercatat).
	SpendPending bool `json:"spendPending,omitempty"`
}

type transfer struct {
	ID               string         `json:"id"`
	Number           string         `json:"number"`
	RequesterStoreID string         `json:"requesterStoreId"`
	RequesterName    string         `json:"requesterName"`
	SourceStoreID    string         `json:"sourceStoreId"`
	SourceName       string         `json:"sourceName"`
	Status           string         `json:"status"`
	RequestDate      string         `json:"requestDate"`
	ApprovedDate     string         `json:"approvedDate"`
	ArrivalDate      string         `json:"arrivalDate"`
	Paid             bool           `json:"paid"`
	PaidDate         string         `json:"paidDate"`
	Notes            string         `json:"notes"`
	RejectReason     string         `json:"rejectReason"`
	Items            []transferItem `json:"items"`
	Total            float64        `json:"total"`
	Payments         []installment  `json:"payments"`
	PaidAmount       float64        `json:"paidAmount"`
}

type branchStore struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	TenantID string `json:"-"`
}

// transferError adalah penolakan yang pesannya boleh ditampilkan ke user.
type transferError struct {
	status  int
	message string
}

func (e *transferError) Error() string { return e.message }

func refuse(status int, format string, args ...any) error {
	return &transferError{status: status, message: fmt.Sprintf(format, args...)}
}

func writeTransferError(w http.ResponseWriter, err error) {
	var refused *transferError
	var shortage *stockError
	switch {
	case errors.As(err, &refused):
		writeError(w, refused.status, "movement_rejected", refused.message)
	case errors.As(err, &shortage):
		writeStockError(w, err)
	case errors.Is(err, errDayClosed):
		writeError(w, http.StatusConflict, "day_closed", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "movement_failed", friendlyPGError(err))
	}
}

func (h *Handler) mountMovementRequests(r chi.Router) {
	r.Get("/movements/requests", h.handleListTransfers)
	r.Get("/movements/requests/branches", h.handleTransferBranches)
	r.Get("/movements/requests/stock", h.handleTransferStock)
	r.Get("/movements/requests/origins", h.handleStockOrigins)
	r.With(h.requireStoreNetwork).Post("/movements/requests", h.handleCreateTransfer)
	r.With(h.requireStoreNetwork).Post("/movements/requests/{id}/{action}", h.handleTransferAction)
	r.With(h.requireStoreNetwork).Delete("/movements/requests/{id}", h.handleDeleteTransfer)
}

func (h *Handler) centralPool(ctx context.Context) (*pgxpool.Pool, error) {
	if h.deps.DB == nil || h.deps.DB.Pool() == nil {
		return nil, refuse(http.StatusServiceUnavailable, "Database belum siap.")
	}
	pool := h.deps.DB.Pool()
	if _, ready := transferReady.Load(pool); !ready {
		if _, err := pool.Exec(ctx, transferSchema); err != nil {
			return nil, fmt.Errorf("siapkan tabel movement: %w", err)
		}
		transferReady.Store(pool, true)
	}
	return pool, nil
}

// storePool: database milik sebuah cabang (database pusat bila cabang belum
// punya database sendiri).
func (h *Handler) storePool(ctx context.Context, storeID string) (*pgxpool.Pool, error) {
	central := h.deps.DB.Pool()
	if h.deps.Branch == nil || h.deps.Branch.Mode() != "database" {
		return central, nil
	}
	parsed, err := uuid.Parse(storeID)
	if err != nil {
		return nil, refuse(http.StatusBadRequest, "ID cabang tidak valid.")
	}
	pool, routed, err := h.deps.Branch.Pool(ctx, parsed)
	if err != nil {
		return nil, refuse(http.StatusServiceUnavailable, "Database cabang tidak bisa dihubungi: %v", err)
	}
	if !routed || pool == nil {
		return central, nil
	}
	return pool, nil
}

// lockPools memakai kunci tulis yang sama dengan request cabang biasa.
func lockPools(pools ...*pgxpool.Pool) func() {
	unique := map[*pgxpool.Pool]bool{}
	ordered := []*pgxpool.Pool{}
	for _, p := range pools {
		if !unique[p] {
			unique[p] = true
			ordered = append(ordered, p)
		}
	}
	sort.Slice(ordered, func(i, j int) bool { return fmt.Sprintf("%p", ordered[i]) < fmt.Sprintf("%p", ordered[j]) })
	locks := []*sync.Mutex{}
	for _, p := range ordered {
		value, _ := branchWriteLocks.LoadOrStore(any(p), &sync.Mutex{})
		mu := value.(*sync.Mutex)
		mu.Lock()
		locks = append(locks, mu)
	}
	return func() {
		for i := len(locks) - 1; i >= 0; i-- {
			locks[i].Unlock()
		}
	}
}

// branchStores: semua cabang, tanpa toko pusat.
func branchStores(ctx context.Context, central *pgxpool.Pool) ([]branchStore, error) {
	rows, err := central.Query(ctx, `
		SELECT s.id::text, s.store_name, COALESCE(s.tenant_id::text, '')
		FROM stores s LEFT JOIN tenants t ON t.id = s.tenant_id
		WHERE COALESCE(t.slug, '') <> 'pusat'
			AND s.store_name !~* '^wheels\s*kopi'
			AND COALESCE(s.status, 'ACTIVE') = 'ACTIVE'
		ORDER BY s.store_name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []branchStore{}
	for rows.Next() {
		var s branchStore
		if err := rows.Scan(&s.ID, &s.Name, &s.TenantID); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func findStore(stores []branchStore, id string) (branchStore, bool) {
	for _, s := range stores {
		if s.ID == id {
			return s, true
		}
	}
	return branchStore{}, false
}

// actsFor: Administrator/Owner pusat boleh atas nama cabang mana pun; user
// cabang hanya atas nama tokonya sendiri.
func actsFor(claim *auth.Claims, storeID string) bool {
	return claim != nil && (isCentralRole(claim.Role) || (claim.StoreID != "" && claim.StoreID == storeID))
}

/* ------------------------------------------------------------------ */
/*  Baca                                                               */
/* ------------------------------------------------------------------ */

const transferSelect = `
	SELECT id::text, number, requester_store_id::text, requester_name, source_store_id::text, source_name, status,
		request_date::text, COALESCE(approved_date::text, ''), COALESCE(arrival_date::text, ''), paid,
		COALESCE(paid_date::text, ''), notes, reject_reason, items, total::float8, payments
	FROM branch_transfers`

func scanTransfer(row pgx.Row) (transfer, error) {
	var t transfer
	var raw, payments []byte
	if err := row.Scan(&t.ID, &t.Number, &t.RequesterStoreID, &t.RequesterName, &t.SourceStoreID, &t.SourceName, &t.Status,
		&t.RequestDate, &t.ApprovedDate, &t.ArrivalDate, &t.Paid, &t.PaidDate, &t.Notes, &t.RejectReason, &raw, &t.Total, &payments); err != nil {
		return t, err
	}
	if err := json.Unmarshal(raw, &t.Items); err != nil {
		return t, err
	}
	if err := json.Unmarshal(payments, &t.Payments); err != nil {
		return t, err
	}
	if len(t.Payments) == 0 && (t.Paid || t.PaidDate != "") {
		t.Payments = []installment{{Amount: t.Total, Date: t.PaidDate, Done: t.Paid}}
	}
	t.PaidAmount = paidAmount(t.Payments)
	return t, nil
}

func paidAmount(list []installment) float64 {
	total := 0.0
	for _, p := range list {
		if p.Done {
			total += p.Amount
		}
	}
	return total
}

// fillSold menghitung barang titipan yang sudah keluar lewat Sellout / Tukar
// Tambah di cabang peminta. Barang yang sama dari beberapa movement dihitung
// dari movement yang paling lama di-ACC.
func (h *Handler) fillSold(ctx context.Context, list []transfer) {
	byStore := map[string][]*transfer{}
	for i := range list {
		if list[i].Status == transferApproved {
			byStore[list[i].RequesterStoreID] = append(byStore[list[i].RequesterStoreID], &list[i])
		}
	}
	for storeID, group := range byStore {
		ids := []string{}
		for _, t := range group {
			for _, item := range t.Items {
				if item.DestProductID != "" {
					ids = append(ids, item.DestProductID)
				}
			}
		}
		if len(ids) == 0 {
			continue
		}
		sold, err := h.soldQty(ctx, storeID, ids)
		if err != nil {
			// Daftar movement tetap tampil walau database cabang itu sedang mati.
			log.Printf("movement: hitung barang terjual %s: %v", storeID, err)
			continue
		}
		sort.Slice(group, func(i, j int) bool {
			if group[i].ApprovedDate != group[j].ApprovedDate {
				return group[i].ApprovedDate < group[j].ApprovedDate
			}
			return group[i].Number < group[j].Number
		})
		for _, t := range group {
			for i := range t.Items {
				item := &t.Items[i]
				n := min(sold[item.DestProductID], item.Qty)
				item.SoldQty = n
				sold[item.DestProductID] -= n
			}
		}
	}
}

func (h *Handler) soldQty(ctx context.Context, storeID string, ids []string) (map[string]int, error) {
	pool, err := h.storePool(ctx, storeID)
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, `
		SELECT product_id::text, SUM(qty)::int FROM (
			SELECT product_id, qty FROM sellout_items WHERE product_id = ANY($1::uuid[])
			UNION ALL
			SELECT product_id, qty FROM trades WHERE product_id = ANY($1::uuid[])
			UNION ALL
			SELECT NULLIF(e->>'productId', '')::uuid, (e->>'qty')::int FROM trades, jsonb_array_elements(extras) e
			WHERE NULLIF(e->>'productId', '')::uuid = ANY($1::uuid[])
		) sold GROUP BY product_id`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var qty int
		if err := rows.Scan(&id, &qty); err != nil {
			return nil, err
		}
		out[id] = qty
	}
	return out, rows.Err()
}

func (h *Handler) handleListTransfers(w http.ResponseWriter, r *http.Request) {
	central, err := h.centralPool(r.Context())
	if err != nil {
		writeTransferError(w, err)
		return
	}
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	all := isCentralRole(claim.Role)
	rows, err := central.Query(r.Context(), transferSelect+`
		WHERE $1 OR requester_store_id::text = $2 OR source_store_id::text = $2
		ORDER BY request_date DESC, created_at DESC LIMIT 1000`, all, claim.StoreID)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	defer rows.Close()
	out := []transfer{}
	for rows.Next() {
		t, err := scanTransfer(rows)
		if err != nil {
			writeTransferError(w, err)
			return
		}
		if !actsFor(claim, t.SourceStoreID) {
			for i := range t.Items {
				t.Items[i].UnitCost = nil
			}
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		writeTransferError(w, err)
		return
	}
	rows.Close()
	h.fillSold(r.Context(), out)
	writeJSON(w, http.StatusOK, map[string]any{"data": out})
}

func (h *Handler) handleTransferBranches(w http.ResponseWriter, r *http.Request) {
	central, err := h.centralPool(r.Context())
	if err != nil {
		writeTransferError(w, err)
		return
	}
	stores, err := branchStores(r.Context(), central)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	claim, _ := claims(r)
	own := ""
	if claim != nil && !isCentralRole(claim.Role) {
		own = claim.StoreID
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": stores, "ownStoreId": own})
}

/* ------------------------------------------------------------------ */
/*  Stok cabang pemberi                                                */
/* ------------------------------------------------------------------ */

type sourceProduct struct {
	ProductID string  `json:"productId"`
	Name      string  `json:"name"`
	Kind      string  `json:"kind"`
	Stock     int     `json:"stock"`
	Price     float64 `json:"price"`
	Origin    string  `json:"origin"`
	Velg      bool    `json:"velg"`

	cost   float64
	row    map[string]any
	hasRow bool
}

type rowQuerier interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

func metaNumber(meta map[string]any, keys ...string) float64 {
	for _, key := range keys {
		if v := asFloat(meta[key]); v > 0 {
			return v
		}
	}
	return 0
}

// sourceCatalog membaca barang yang benar-benar tersedia di sebuah cabang.
// Stok = baris inventory_stocks toko itu; bila barang belum punya baris stok
// sama sekali, angka stok Distribusi (meta.stok) seperti pada sellout.
// returned: qty tambahan per produk (movement yang sedang diubah).
func sourceCatalog(ctx context.Context, db rowQuerier, store branchStore, productID string, returned ...map[string]int) ([]sourceProduct, error) {
	rows, err := db.Query(ctx, `
		SELECT row_to_json(p),
			(SELECT qty FROM inventory_stocks s WHERE s.product_id = p.id AND s.store_id = $1::uuid LIMIT 1),
			EXISTS (SELECT 1 FROM inventory_stocks s WHERE s.product_id = p.id)
		FROM products p
		WHERE p.status = 'Aktif' AND ($2 = '' OR p.id::text = $2)
		ORDER BY p.name`, store.ID, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []sourceProduct{}
	for rows.Next() {
		var raw []byte
		var qty *int
		var anyStock bool
		if err := rows.Scan(&raw, &qty, &anyStock); err != nil {
			return nil, err
		}
		row := map[string]any{}
		if err := json.Unmarshal(raw, &row); err != nil {
			return nil, err
		}
		meta, _ := row["meta"].(map[string]any)

		stock := 0
		switch {
		case qty != nil:
			stock = *qty
		case !anyStock:
			owner := asString(meta["stockOwner"])
			tenant := asString(row["tenant_id"])
			if (owner == "" || strings.EqualFold(owner, store.Name)) && (tenant == "" || tenant == store.TenantID) {
				stock = int(asFloat(meta["stok"]))
			}
		}
		if len(returned) > 0 {
			stock += returned[0][asString(row["id"])]
		}
		if stock <= 0 {
			continue
		}

		// Harga ke cabang lain = Tagihan Toko (sudah termasuk UP, ongkir, dll).
		price := metaNumber(meta, "hargaModalToko")
		if price == 0 {
			price = asFloat(row["store_capital"])
		}
		if price == 0 {
			price = metaNumber(meta, "hargaTagihanToko")
		}
		if price == 0 {
			price = asFloat(row["store_billing"])
		}
		cost := metaNumber(meta, "hargaModalAsli")
		if cost == 0 {
			cost = asFloat(row["capital_price"])
		}
		if cost == 0 {
			cost = price
		}
		out = append(out, sourceProduct{
			Velg:      strings.EqualFold(strings.TrimSpace(asString(meta["subKategori"])), "velg"),
			ProductID: asString(row["id"]), Name: asString(row["name"]), Kind: asString(row["kind"]),
			Stock: stock, Price: price, Origin: firstNonEmpty(asString(meta["asalCabang"]), store.Name),
			cost: cost, row: row, hasRow: qty != nil,
		})
	}
	return out, rows.Err()
}

func (h *Handler) handleTransferStock(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	central, err := h.centralPool(ctx)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	stores, err := branchStores(ctx, central)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	store, ok := findStore(stores, r.URL.Query().Get("store_id"))
	if !ok {
		writeError(w, http.StatusBadRequest, "validation_error", "Cabang pemberi tidak ditemukan.")
		return
	}
	pool, err := h.storePool(ctx, store.ID)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	// Saat mengubah movement yang sudah di-ACC: qty-nya dihitung tersedia lagi
	// dan harganya tetap harga semula.
	var editing transfer
	returned := map[string]int{}
	if id := r.URL.Query().Get("transfer_id"); looksLikeUUID(id) {
		claim, _ := claims(r)
		t, err := scanTransfer(central.QueryRow(ctx, transferSelect+` WHERE id = $1::uuid`, id))
		if err == nil && canOverrideTransfer(claim, t) && stockMoved(t) && t.SourceStoreID == store.ID {
			editing = t
			for _, item := range t.Items {
				returned[item.ProductID] = item.Qty
			}
		}
	}
	products, err := sourceCatalog(ctx, pool, store, "", returned)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	for i := range products {
		for _, item := range editing.Items {
			if item.ProductID == products[i].ProductID {
				products[i].Price = item.Price
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": products})
}

/* ------------------------------------------------------------------ */
/*  Permintaan                                                         */
/* ------------------------------------------------------------------ */

func validDate(value, fallback string) (string, error) {
	if value == "" {
		return fallback, nil
	}
	if _, err := time.Parse("2006-01-02", value); err != nil {
		return "", refuse(http.StatusBadRequest, "Tanggal tidak valid.")
	}
	return value, nil
}

// today mengikuti WIB, sama dengan tanggal yang dilihat user.
func today() string {
	return time.Now().In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02")
}

func (h *Handler) handleCreateTransfer(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	_, claim, body, ok := h.transactionInput(w, r, 1<<20)
	if !ok {
		return
	}
	central, err := h.centralPool(ctx)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	t, err := h.createTransfer(ctx, central, claim, body)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	h.broadcast("transactions.movement.created", map[string]string{"id": t.ID})
	writeJSON(w, http.StatusCreated, map[string]any{"id": t.ID, "number": t.Number})
}

// draftTransfer memvalidasi isian permintaan dan mengunci harga dari stok cabang
// pemberi. Dipakai saat membuat dan saat mengubah permintaan.
func (h *Handler) draftTransfer(ctx context.Context, central *pgxpool.Pool, claim *auth.Claims, body map[string]any) (transfer, error) {
	var t transfer
	stores, err := branchStores(ctx, central)
	if err != nil {
		return t, err
	}
	requesterID := asString(body["requester_store_id"])
	if !isCentralRole(claim.Role) {
		requesterID = claim.StoreID
	}
	requester, ok := findStore(stores, requesterID)
	if !ok {
		return t, refuse(http.StatusBadRequest, "Cabang peminta tidak valid (toko pusat tidak ikut Movement).")
	}
	source, ok := findStore(stores, asString(body["source_store_id"]))
	if !ok || source.ID == requester.ID {
		return t, refuse(http.StatusBadRequest, "Pilih cabang pemberi yang berbeda dari cabang peminta.")
	}
	date, err := validDate(asString(body["request_date"]), today())
	if err != nil {
		return t, err
	}

	wanted := map[string]int{}
	order := []string{}
	for _, item := range itemsFrom(body, "items") {
		id := asString(item["product_id"])
		qty := int(asInt(item["qty"]))
		if !looksLikeUUID(id) || qty <= 0 {
			return t, refuse(http.StatusBadRequest, "Barang atau qty tidak valid.")
		}
		if _, seen := wanted[id]; !seen {
			order = append(order, id)
		}
		wanted[id] += qty
	}
	if len(order) == 0 {
		return t, refuse(http.StatusBadRequest, "Tambahkan minimal satu barang.")
	}

	pool, err := h.storePool(ctx, source.ID)
	if err != nil {
		return t, err
	}
	items := []transferItem{}
	total := 0.0
	for _, id := range order {
		found, err := sourceCatalog(ctx, pool, source, id)
		if err != nil {
			return t, err
		}
		if len(found) == 0 {
			return t, refuse(http.StatusConflict, "Stok barang tidak tersedia di %s.", source.Name)
		}
		p := found[0]
		if wanted[id] > p.Stock {
			return t, &stockError{name: p.Name, available: p.Stock}
		}
		cost := p.cost
		items = append(items, transferItem{ProductID: id, Name: p.Name, Kind: p.Kind, Qty: wanted[id], Price: p.Price, UnitCost: &cost})
		total += p.Price * float64(wanted[id])
	}

	t.RequesterStoreID, t.RequesterName = requester.ID, requester.Name
	t.SourceStoreID, t.SourceName = source.ID, source.Name
	t.RequestDate = date
	t.Notes = strings.TrimSpace(asString(body["notes"]))
	t.Items, t.Total = items, total
	return t, nil
}

func (h *Handler) createTransfer(ctx context.Context, central *pgxpool.Pool, claim *auth.Claims, body map[string]any) (transfer, error) {
	t, err := h.draftTransfer(ctx, central, claim, body)
	if err != nil {
		return t, err
	}
	t.ID = uuid.NewString()
	transferMu.Lock()
	defer transferMu.Unlock()
	if t.Number, err = nextTransferNumber(ctx, central, t.RequestDate); err != nil {
		return t, err
	}
	_, err = central.Exec(ctx, `
		INSERT INTO branch_transfers (id, number, requester_store_id, requester_name, source_store_id, source_name,
			request_date, notes, items, total, created_by)
		VALUES ($1::uuid, $2, $3::uuid, $4, $5::uuid, $6, $7::date, $8, $9::jsonb, $10, NULLIF($11,'')::uuid)`,
		t.ID, t.Number, t.RequesterStoreID, t.RequesterName, t.SourceStoreID, t.SourceName, t.RequestDate,
		t.Notes, jsonValue(t.Items), t.Total, claim.UserID)
	return t, err
}

// editTransfer: hanya selama Menunggu, karena stok belum berpindah. Nomor dan
// cabang peminta tidak berubah.
func (h *Handler) editTransfer(ctx context.Context, central *pgxpool.Pool, claim *auth.Claims, t transfer, body map[string]any) error {
	override := canOverrideTransfer(claim, t)
	if override && stockMoved(t) {
		return h.overrideEditTransfer(ctx, central, claim, t, body)
	}
	if t.Status != transferWaiting && !override {
		return refuse(http.StatusConflict, "Movement berstatus %s tidak bisa diubah.", t.Status)
	}
	input := map[string]any{}
	for key, value := range body {
		input[key] = value
	}
	input["requester_store_id"] = t.RequesterStoreID
	next, err := h.draftTransfer(ctx, central, claim, input)
	if err != nil {
		return err
	}
	_, err = central.Exec(ctx, `UPDATE branch_transfers SET source_store_id = $2::uuid, source_name = $3,
		request_date = $4::date, notes = $5, items = $6::jsonb, total = $7, updated_at = now() WHERE id = $1::uuid`,
		t.ID, next.SourceStoreID, next.SourceName, next.RequestDate, next.Notes, jsonValue(next.Items), next.Total)
	return err
}

// handleDeleteTransfer: hanya permintaan yang belum menggerakkan stok maupun uang.
func (h *Handler) handleDeleteTransfer(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	claim, ok := claims(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Sesi tidak valid.")
		return
	}
	central, err := h.centralPool(ctx)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Movement tidak ditemukan.")
		return
	}

	transferMu.Lock()
	defer transferMu.Unlock()

	t, err := scanTransfer(central.QueryRow(ctx, transferSelect+` WHERE id = $1::uuid`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Movement tidak ditemukan.")
		return
	}
	if err != nil {
		writeTransferError(w, err)
		return
	}
	if !actsFor(claim, t.RequesterStoreID) {
		writeError(w, http.StatusForbidden, "forbidden", "Hanya cabang peminta yang bisa menghapus permintaan ini.")
		return
	}
	moved := stockMoved(t)
	if moved {
		if !canOverrideTransfer(claim, t) {
			writeTransferError(w, refuse(http.StatusConflict, "Movement berstatus %s tidak bisa dihapus karena stok sudah berpindah.", t.Status))
			return
		}
		if err := h.guardTransferChange(ctx, central, t); err != nil {
			writeTransferError(w, err)
			return
		}
		if err := h.revertTransferStock(ctx, central, t); err != nil {
			writeTransferError(w, err)
			return
		}
		h.removeEmptyTransferred(ctx, central, t)
	}
	if _, err := central.Exec(ctx, `DELETE FROM branch_transfers WHERE id = $1::uuid`, t.ID); err != nil {
		writeTransferError(w, err)
		return
	}
	h.broadcast("transactions.movement.deleted", map[string]string{"id": t.ID})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// nextTransferNumber: MV-TANGGAL-URUT, urutan diulang tiap bulan
// (sama gayanya dengan nomor dokumen lain).
func nextTransferNumber(ctx context.Context, central *pgxpool.Pool, date string) (string, error) {
	day := strings.ReplaceAll(date, "-", "")
	var next int
	err := central.QueryRow(ctx, `SELECT COALESCE(MAX(right(number, 4)::int), 0) + 1 FROM branch_transfers
		WHERE number ~ ('^MV-' || $1 || '[0-9]{2}-[0-9]{4}$')`, day[:6]).Scan(&next)
	return fmt.Sprintf("MV-%s-%04d", day, next), err
}

/* ------------------------------------------------------------------ */
/*  Aksi                                                               */
/* ------------------------------------------------------------------ */

func (h *Handler) handleTransferAction(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	_, claim, body, ok := h.transactionInput(w, r, 1<<20)
	if !ok {
		return
	}
	central, err := h.centralPool(ctx)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	id := chi.URLParam(r, "id")
	if !looksLikeUUID(id) {
		writeError(w, http.StatusNotFound, "not_found", "Movement tidak ditemukan.")
		return
	}

	transferMu.Lock()
	defer transferMu.Unlock()

	t, err := scanTransfer(central.QueryRow(ctx, transferSelect+` WHERE id = $1::uuid`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Movement tidak ditemukan.")
		return
	}
	if err != nil {
		writeTransferError(w, err)
		return
	}

	// Batal, edit, dan konfirmasi Daily Spend oleh peminta; aksi lain oleh cabang pemberi.
	action := chi.URLParam(r, "action")
	actor := t.SourceStoreID
	if action == "cancel" || action == "edit" || action == "post-spend" {
		actor = t.RequesterStoreID
	}
	if !actsFor(claim, actor) {
		writeError(w, http.StatusForbidden, "forbidden", "Cabang Anda tidak berhak melakukan aksi ini.")
		return
	}

	switch action {
	case "approve":
		err = h.approveTransfer(ctx, central, claim, t, body)
	case "reject", "cancel":
		status := transferRejected
		if action == "cancel" {
			status = transferCancelled
		}
		if t.Status != transferWaiting {
			err = refuse(http.StatusConflict, "Movement berstatus %s tidak bisa diubah.", t.Status)
			break
		}
		_, err = central.Exec(ctx, `UPDATE branch_transfers SET status = $2, reject_reason = $3, updated_at = now() WHERE id = $1::uuid`,
			t.ID, status, strings.TrimSpace(asString(body["reason"])))
	case "arrival":
		var date string
		date, err = validDate(asString(body["arrival_date"]), "")
		if err == nil && (t.Status != transferApproved || date == "") {
			err = refuse(http.StatusConflict, "Tanggal sampai hanya untuk movement yang sudah di-ACC.")
		}
		if err == nil {
			_, err = central.Exec(ctx, `UPDATE branch_transfers SET arrival_date = $2::date, updated_at = now() WHERE id = $1::uuid`, t.ID, date)
		}
	case "edit":
		err = h.editTransfer(ctx, central, claim, t, body)
	case "post-spend":
		err = h.postTransferSpend(ctx, central, t, body)
	case "pay":
		err = h.payTransfer(ctx, central, t, body)
	case "unpay":
		err = h.unpayTransfer(ctx, central, t)
	default:
		writeError(w, http.StatusNotFound, "not_found", "Aksi tidak dikenal.")
		return
	}
	if err != nil {
		writeTransferError(w, err)
		return
	}

	h.broadcast("transactions.movement.updated", map[string]string{"id": t.ID})
	if action == "post-spend" || action == "unpay" {
		h.broadcast("daily-spends.updated", map[string]string{"id": t.ID})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) syncStores(ids ...string) {
	if h.deps.SyncNow == nil {
		return
	}
	for _, raw := range ids {
		if id, err := uuid.Parse(raw); err == nil {
			h.deps.SyncNow(id, "transactions.movement.synced")
		}
	}
}

/* ------------------------------------------------------------------ */
/*  ACC: stok keluar dari pemberi, masuk ke peminta                    */
/* ------------------------------------------------------------------ */

func stockRecorded(ctx context.Context, tx pgx.Tx, reference, storeID, productID, movementType string) (bool, error) {
	var found bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stock_movements
		WHERE reference = $1 AND store_id = $2::uuid AND product_id = $3::uuid AND type = $4)`,
		reference, storeID, productID, movementType).Scan(&found)
	return found, err
}

// destProductID: barang titipan dari cabang lain selalu baris produk tersendiri
// (tidak digabung dengan barang milik sendiri). Barang sama dengan harga sama
// masuk ke baris yang sama.
func destProductID(destStoreID, sourceProductID string, price float64) string {
	key := fmt.Sprintf("movement|%s|%s|%.2f", destStoreID, sourceProductID, price)
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte(key)).String()
}

func (h *Handler) approveTransfer(ctx context.Context, central *pgxpool.Pool, claim *auth.Claims, t transfer, body map[string]any) error {
	if t.Status != transferWaiting && t.Status != transferProcessing {
		return refuse(http.StatusConflict, "Movement sudah berstatus %s.", t.Status)
	}
	approved, err := validDate(asString(body["approved_date"]), today())
	if err != nil {
		return err
	}
	arrival, err := validDate(asString(body["arrival_date"]), approved)
	if err != nil {
		return err
	}
	stores, err := branchStores(ctx, central)
	if err != nil {
		return err
	}
	source, okSource := findStore(stores, t.SourceStoreID)
	dest, okDest := findStore(stores, t.RequesterStoreID)
	if !okSource || !okDest {
		return refuse(http.StatusConflict, "Salah satu cabang sudah tidak aktif.")
	}
	sourcePool, err := h.storePool(ctx, source.ID)
	if err != nil {
		return err
	}
	destPool, err := h.storePool(ctx, dest.ID)
	if err != nil {
		return err
	}
	unlock := lockPools(sourcePool, destPool)
	defer unlock()

	// 1) Potong stok cabang pemberi. Harga dikunci di sini.
	total := 0.0
	products := map[string]sourceProduct{}
	err = inTx(ctx, sourcePool, func(tx pgx.Tx) error {
		for i := range t.Items {
			item := &t.Items[i]
			done, err := stockRecorded(ctx, tx, t.Number, source.ID, item.ProductID, "Keluar")
			if err != nil {
				return err
			}
			if done {
				total += item.Price * float64(item.Qty)
				continue
			}
			found, err := sourceCatalog(ctx, tx, source, item.ProductID)
			if err != nil {
				return err
			}
			if len(found) == 0 {
				return &stockError{name: item.Name}
			}
			p := found[0]
			if p.Stock < item.Qty {
				return &stockError{name: p.Name, available: p.Stock}
			}
			// Movement yang diubah: barang lama tetap dengan harga semula.
			if item.Locked {
				p.Price = item.Price
				if item.UnitCost != nil {
					p.cost = *item.UnitCost
				}
			}
			if p.Price <= 0 {
				return refuse(http.StatusConflict, "Tagihan Toko %s belum diisi di Distribusi %s.", p.Name, source.Name)
			}
			cost := p.cost
			item.Price, item.UnitCost, item.Name = p.Price, &cost, p.Name
			total += item.Price * float64(item.Qty)
			if !p.hasRow {
				if err := setStockQty(ctx, tx, source.TenantID, source.ID, item.ProductID, int64(p.Stock)); err != nil {
					return err
				}
			}
			if err := adjustStock(ctx, tx, source.TenantID, source.ID, item.ProductID, -item.Qty, t.Number, "",
				"Movement ke "+dest.Name, false); err != nil {
				return err
			}
		}
		// Simpan harga terkunci SEBELUM stok di-commit, supaya pengulangan ACC
		// memakai harga yang sama.
		for i := range t.Items {
			t.Items[i].DestProductID = destProductID(dest.ID, t.Items[i].ProductID, t.Items[i].Price)
		}
		_, err := central.Exec(ctx, `UPDATE branch_transfers SET status = $2, items = $3::jsonb, total = $4, updated_at = now()
			WHERE id = $1::uuid`, t.ID, transferProcessing, jsonValue(t.Items), total)
		return err
	})
	if err != nil {
		return err
	}

	// Data barang pemberi dipakai untuk membuat salinannya di cabang peminta.
	for _, item := range t.Items {
		row, err := productSnapshot(ctx, sourcePool, item.ProductID)
		if err != nil {
			return refuse(http.StatusConflict, "Data barang %s di %s tidak ditemukan.", item.Name, source.Name)
		}
		products[item.ProductID] = row
	}

	// 2) Tambah stok cabang peminta.
	err = inTx(ctx, destPool, func(tx pgx.Tx) error {
		for _, item := range t.Items {
			done, err := stockRecorded(ctx, tx, t.Number, dest.ID, item.DestProductID, "Masuk")
			if err != nil {
				return err
			}
			if done {
				continue
			}
			if err := ensureTransferredProduct(ctx, tx, products[item.ProductID], item, t.Number, arrival, source, dest); err != nil {
				return err
			}
			if err := adjustStock(ctx, tx, dest.TenantID, dest.ID, item.DestProductID, item.Qty, t.Number, "",
				"Movement dari "+source.Name, false); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	if _, err := central.Exec(ctx, `UPDATE branch_transfers SET status = $2, approved_date = $3::date, arrival_date = $4::date,
		approved_by = NULLIF($5,'')::uuid, updated_at = now() WHERE id = $1::uuid`,
		t.ID, transferApproved, approved, arrival, claim.UserID); err != nil {
		return err
	}
	h.syncStores(source.ID, dest.ID)
	h.broadcast("products.updated", map[string]string{"id": t.ID})
	return nil
}

func productSnapshot(ctx context.Context, pool *pgxpool.Pool, id string) (sourceProduct, error) {
	var out sourceProduct
	var product, tire, wheel []byte
	err := pool.QueryRow(ctx, `
		SELECT row_to_json(p),
			(SELECT row_to_json(td) FROM product_tire_details td WHERE td.product_id = p.id),
			(SELECT row_to_json(wd) FROM product_wheel_details wd WHERE wd.product_id = p.id)
		FROM products p WHERE p.id = $1::uuid`, id).Scan(&product, &tire, &wheel)
	if err != nil {
		return out, err
	}
	out.row = map[string]any{}
	if err := json.Unmarshal(product, &out.row); err != nil {
		return out, err
	}
	for key, raw := range map[string][]byte{"__tire": tire, "__wheel": wheel} {
		if len(raw) == 0 {
			continue
		}
		detail := map[string]any{}
		if err := json.Unmarshal(raw, &detail); err != nil {
			return out, err
		}
		out.row[key] = detail
	}
	return out, nil
}

// Rincian harga & pembelian cabang pemberi yang tidak boleh ikut pindah.
var privateMetaKeys = []string{
	"receiptNumber", "poNumber", "sentFromReceipt", "receiptQty", "rawPrice", "rawPriceAfterDisc", "sswDisc", "sswDisc2",
	"shippingFee", "shippingPerSet", "subTotalModalTP", "modal1Set", "modalToko", "up", "dprice", "dealerPrice",
	"discount", "discountType", "paymentTipe", "pembayaran", "paymentDate", "owner", "gambar", "history",
}

// ensureTransferredProduct membuat baris produk di cabang peminta (bila belum
// ada). Modal peminta = harga yang ditagih cabang pemberi.
func ensureTransferredProduct(ctx context.Context, tx pgx.Tx, p sourceProduct, item transferItem, number, arrival string, source, dest branchStore) error {
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM products WHERE id = $1::uuid)`, item.DestProductID).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}

	row := map[string]any{}
	for key, value := range p.row {
		if !strings.HasPrefix(key, "__") {
			row[key] = value
		}
	}
	meta := map[string]any{}
	if old, ok := row["meta"].(map[string]any); ok {
		for key, value := range old {
			meta[key] = value
		}
	}
	for _, key := range privateMetaKeys {
		delete(meta, key)
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	for key, value := range map[string]any{
		"kategori": row["kind"], "kategoriUtama": row["kind"], "namaBarang": row["name"],
		"supplier": source.Name, "stok": 0,
		"hargaModalAsli": item.Price, "hargaModalToko": item.Price, "standarPrice": item.Price,
		"stockOwner": dest.Name, "branchScope": dest.Name,
		"asalCabang": source.Name, "asalStoreId": source.ID, "movementNumber": number,
		"nomorBon": number, "tanggal": arrival, "arrivalDate": arrival,
		"history": []string{"Masuk dari movement " + number + " (" + source.Name + ")"},
	} {
		meta[key] = value
	}
	if asString(row["kind"]) == "Ban" {
		meta["hargaTagihanToko"] = item.Price
	}

	for key, value := range map[string]any{
		"id": item.DestProductID, "tenant_id": nullableUUID(dest.TenantID), "category_id": nil, "supplier_id": nil, "sku": nil,
		"capital_price": item.Price, "store_capital": item.Price, "standard_price": item.Price, "store_billing": item.Price,
		"bon_number": number, "status": "Aktif", "meta": meta, "created_at": now, "updated_at": now,
	} {
		row[key] = value
	}
	if _, err := tx.Exec(ctx, `INSERT INTO products SELECT * FROM jsonb_populate_record(NULL::products, $1::jsonb)`, jsonValue(row)); err != nil {
		return fmt.Errorf("buat barang di cabang peminta: %w", err)
	}

	for key, table := range map[string]string{"__tire": "product_tire_details", "__wheel": "product_wheel_details"} {
		detail, ok := p.row[key].(map[string]any)
		if !ok {
			continue
		}
		detail["product_id"] = item.DestProductID
		if table == "product_tire_details" {
			detail["store_billing"] = item.Price
		}
		if _, err := tx.Exec(ctx, `INSERT INTO `+table+` SELECT * FROM jsonb_populate_record(NULL::`+table+`, $1::jsonb)`, jsonValue(detail)); err != nil {
			return fmt.Errorf("salin detail barang: %w", err)
		}
	}
	return nil
}

/* ------------------------------------------------------------------ */
/*  Pelunasan                                                          */
/* ------------------------------------------------------------------ */

// Pelunasan tercatat di dua buku, dalam dua langkah terpisah:
//  1. "pay" (cabang pemberi): Finance Store pemberi payment naik, sisa naik;
//  2. "post-spend" (cabang peminta, lewat tombol konfirmasi): Daily Spend kategori
//     "Movement" (Finance Store: spend naik, sisa turun).
//
// Cabang pemberi ditandai dengan finance_ledger_entries ber-id tetap, supaya
// uang tidak tercatat dua kali bila diulang.

func transferKey(kind, transferID string) string {
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte("movement-"+kind+"|"+transferID)).String()
}

// financeDay mencari / membuat baris Finance Store sebuah toko pada tanggal itu.
func financeDay(ctx context.Context, tx pgx.Tx, store branchStore, date, dayID, sectionID string) (string, error) {
	var id, status string
	err := tx.QueryRow(ctx, `
		SELECT fd.id::text, fd.status FROM finance_store_days fd
		JOIN finance_store_sections sec ON sec.id = fd.section_id
		WHERE sec.store_id = $1::uuid AND fd.day_date = $2::date
		ORDER BY fd.created_at, fd.id LIMIT 1 FOR UPDATE OF fd`, store.ID, date).Scan(&id, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		if _, err := tx.Exec(ctx, `INSERT INTO finance_store_sections (id, store_id) VALUES ($1::uuid, $2::uuid)`, sectionID, store.ID); err != nil {
			return "", err
		}
		_, err := tx.Exec(ctx, `INSERT INTO finance_store_days (id, tenant_id, section_id, number, day_date, status)
			VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4, $5::date, 'Open')`,
			dayID, store.TenantID, sectionID, "FD-"+date+"-"+dayID[:8], date)
		return dayID, err
	}
	if err != nil {
		return "", err
	}
	if status == "Closed" {
		return "", errDayClosed
	}
	return id, nil
}

func dayClosed(ctx context.Context, pool *pgxpool.Pool, storeID, date string) (bool, error) {
	var closed bool
	err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM finance_store_days fd
		JOIN finance_store_sections sec ON sec.id = fd.section_id
		WHERE sec.store_id = $1::uuid AND fd.day_date = $2::date AND fd.status = 'Closed')`, storeID, date).Scan(&closed)
	return closed, err
}

// ledgerPools: database cabang lebih dulu, lalu pusat (id baris sama).
func ledgerPools(branchPool, central *pgxpool.Pool) []*pgxpool.Pool {
	if branchPool == central {
		return []*pgxpool.Pool{central}
	}
	return []*pgxpool.Pool{branchPool, central}
}

type payment struct {
	requester, source         branchStore
	requesterPool, sourcePool *pgxpool.Pool
}

func (h *Handler) paymentSides(ctx context.Context, central *pgxpool.Pool, t transfer) (payment, error) {
	var p payment
	stores, err := branchStores(ctx, central)
	if err != nil {
		return p, err
	}
	var okR, okS bool
	p.requester, okR = findStore(stores, t.RequesterStoreID)
	p.source, okS = findStore(stores, t.SourceStoreID)
	if !okR || !okS {
		return p, refuse(http.StatusConflict, "Salah satu cabang sudah tidak aktif.")
	}
	if p.requesterPool, err = h.storePool(ctx, p.requester.ID); err != nil {
		return p, err
	}
	p.sourcePool, err = h.storePool(ctx, p.source.ID)
	return p, err
}

func checkOpen(ctx context.Context, pool *pgxpool.Pool, store branchStore, date string) error {
	closed, err := dayClosed(ctx, pool, store.ID, date)
	if err != nil {
		return err
	}
	if closed {
		return refuse(http.StatusConflict, "Finance Store %s tanggal %s sudah ditutup. Pilih tanggal lain.", store.Name, date)
	}
	return nil
}

// paymentKey: id tetap per pembayaran supaya pengulangan tidak mencatat dua kali.
func paymentKey(kind, transferID, paymentID string) string {
	if paymentID == "" {
		return transferKey(kind, transferID)
	}
	return transferKey(kind, transferID+"|"+paymentID)
}

func saveInstallments(ctx context.Context, central *pgxpool.Pool, t transfer, list []installment) error {
	paidDate, pending := "", false
	for _, p := range list {
		if p.Done {
			paidDate = p.Date
		} else {
			pending = true
		}
	}
	paid := !pending && len(list) > 0 && paidAmount(list) >= t.Total-0.005
	_, err := central.Exec(ctx, `UPDATE branch_transfers SET payments = $2::jsonb, paid = $3,
		paid_date = NULLIF($4,'')::date, updated_at = now() WHERE id = $1::uuid`, t.ID, jsonValue(list), paid, paidDate)
	return err
}

func (h *Handler) payTransfer(ctx context.Context, central *pgxpool.Pool, t transfer, body map[string]any) error {
	if t.Status != transferApproved {
		return refuse(http.StatusConflict, "Hanya movement yang sudah di-ACC yang bisa dibayar.")
	}
	if t.Paid {
		return refuse(http.StatusConflict, "Movement ini sudah lunas.")
	}
	p, err := h.paymentSides(ctx, central, t)
	if err != nil {
		return err
	}
	unlock := lockPools(p.requesterPool, p.sourcePool)
	defer unlock()

	// Pembayaran yang terputus di tengah jalan diselesaikan dulu, dengan nominal
	// dan tanggal yang sama.
	list := t.Payments
	index := -1
	for i := range list {
		if !list[i].Done {
			index = i
		}
	}
	if index < 0 {
		outstanding := t.Total - paidAmount(list)
		amount := outstanding
		if hasAny(body, "amount") {
			amount = asFloat(body["amount"])
		}
		if amount <= 0 || amount > outstanding+0.005 {
			return refuse(http.StatusBadRequest, "Nominal harus lebih dari 0 dan tidak melebihi sisa tagihan.")
		}
		date, err := validDate(asString(body["paid_date"]), today())
		if err != nil {
			return err
		}
		if err := checkOpen(ctx, p.sourcePool, p.source, date); err != nil {
			return err
		}
		list = append(list, installment{ID: uuid.NewString(), Amount: amount, Date: date})
		index = len(list) - 1
		if err := saveInstallments(ctx, central, t, list); err != nil {
			return err
		}
	} else if err := checkOpen(ctx, p.sourcePool, p.source, list[index].Date); err != nil {
		return err
	}
	pay := list[index]

	label := ""
	if pay.ID != "" {
		label = fmt.Sprintf(" (pembayaran ke-%d)", index+1)
	}
	key := func(kind string) string { return paymentKey(kind, t.ID, pay.ID) }

	entry := key("income")
	incomeDay, incomeSection := key("income-day"), key("income-day-section")
	for _, pool := range ledgerPools(p.sourcePool, central) {
		if err := inTx(ctx, pool, func(tx pgx.Tx) error {
			var exists bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM finance_ledger_entries WHERE id = $1::uuid)`, entry).Scan(&exists); err != nil || exists {
				return err
			}
			dayID, err := financeDay(ctx, tx, p.source, pay.Date, incomeDay, incomeSection)
			if err != nil {
				return err
			}
			// Bila keduanya satu database, hari pusat bisa sudah punya id lain.
			incomeDay = dayID
			note := "Terima pembayaran movement " + t.Number + " dari " + p.requester.Name + label
			if _, err := tx.Exec(ctx, `UPDATE finance_store_days SET payments = payments + $2, remainder = remainder + $2,
				details = concat_ws('; ', NULLIF(details, ''), $3::text), updated_at = now() WHERE id = $1::uuid`, dayID, pay.Amount, note); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `INSERT INTO finance_ledger_entries (id, tenant_id, finance_day_id, store_id, type, ref, description, amount, source)
				VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4::uuid, 'payment', $5, $6, $7, 'Movement')`,
				entry, p.source.TenantID, dayID, p.source.ID, t.Number, note, pay.Amount)
			return err
		}); err != nil {
			return err
		}
	}

	// Daily Spend peminta menunggu konfirmasi (kecuali sudah tercatat oleh versi lama).
	var spent bool
	if err := central.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM daily_spends WHERE id = $1::uuid)`, key("spend")).Scan(&spent); err != nil {
		return err
	}
	list[index].Done = true
	list[index].SpendPending = !spent
	if err := saveInstallments(ctx, central, t, list); err != nil {
		return err
	}
	h.syncStores(p.requester.ID, p.source.ID)
	return nil
}

// postTransferSpend: cabang peminta memasukkan satu pembayaran (yang paling lama
// belum dikonfirmasi) ke Daily Spend-nya.
func (h *Handler) postTransferSpend(ctx context.Context, central *pgxpool.Pool, t transfer, body map[string]any) error {
	list := t.Payments
	index := -1
	for i := range list {
		if list[i].Done && list[i].SpendPending {
			index = i
			break
		}
	}
	if index < 0 {
		return refuse(http.StatusConflict, "Tidak ada pembayaran yang menunggu konfirmasi Daily Spend.")
	}
	pay := list[index]
	// Tombol yang tertekan dua kali tidak boleh ikut mengonfirmasi pembayaran berikutnya.
	if id := asString(body["payment_id"]); id != "" && id != pay.ID {
		return refuse(http.StatusConflict, "Pembayaran ini sudah dikonfirmasi. Muat ulang halaman.")
	}
	date, err := validDate(asString(body["spend_date"]), pay.Date)
	if err != nil {
		return err
	}
	p, err := h.paymentSides(ctx, central, t)
	if err != nil {
		return err
	}
	unlock := lockPools(p.requesterPool, central)
	defer unlock()

	key := func(kind string) string { return paymentKey(kind, t.ID, pay.ID) }
	// Percobaan sebelumnya yang terputus: pakai tanggal yang sudah tercatat.
	var recorded string
	err = p.requesterPool.QueryRow(ctx, `SELECT spend_date::text FROM daily_spends WHERE id = $1::uuid`, key("spend")).Scan(&recorded)
	switch {
	case err == nil:
		date = recorded
	case !errors.Is(err, pgx.ErrNoRows):
		return err
	default:
		if err := checkOpen(ctx, p.requesterPool, p.requester, date); err != nil {
			return err
		}
	}

	suffix, label := "", ""
	if pay.ID != "" {
		suffix = fmt.Sprintf("-%d", index+1)
		label = fmt.Sprintf(" (pembayaran ke-%d)", index+1)
	}
	// Satu baris Daily Spend per pos barang yang dibayar.
	posList, err := itemSpendPos(ctx, p.sourcePool, t.Items)
	if err != nil {
		return err
	}
	before := 0.0
	for _, earlier := range list[:index] {
		before += earlier.Amount
	}
	var spends []spendRow
	var spendPos []string
	for i, part := range splitByPos(t.Items, posList, before, pay.Amount) {
		spend := spendRow{
			ID: key("spend"), SectionID: key("spend-section"),
			StoreID: p.requester.ID, TenantID: p.requester.TenantID, Date: date, Total: part.Amount,
			Number: "DS-" + t.Number + suffix, Description: "Bayar movement " + t.Number + " ke " + p.source.Name + label,
		}
		// Baris pertama memakai id utama (penanda "sudah tercatat"), baris pos lain id sendiri.
		if i > 0 {
			spend.ID, spend.SectionID = key("spend-"+part.Pos), key("spend-section-"+part.Pos)
			spend.Number += "-" + part.Pos
		}
		spends, spendPos = append(spends, spend), append(spendPos, part.Pos)
	}
	if len(spends) == 0 {
		return refuse(http.StatusConflict, "Movement ini tidak punya barang untuk dicatat.")
	}
	spendDay, spendDaySection := key("spend-day"), key("spend-day-section")
	for _, pool := range ledgerPools(p.requesterPool, central) {
		// Database cabang lama belum punya kolom pos.
		if _, err := pool.Exec(ctx, `ALTER TABLE daily_spends ADD COLUMN IF NOT EXISTS pos text`); err != nil {
			return err
		}
		if err := inTx(ctx, pool, func(tx pgx.Tx) error {
			var exists bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM daily_spends WHERE id = $1::uuid)`, spends[0].ID).Scan(&exists); err != nil || exists {
				return err
			}
			for i, spend := range spends {
				if _, err := tx.Exec(ctx, `INSERT INTO daily_spend_sections (id, store_id) VALUES ($1::uuid, $2::uuid)`, spend.SectionID, spend.StoreID); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO daily_spends (id, tenant_id, section_id, number, spend_date, description, amount, total, status, category, pos, finance_posted)
					VALUES ($1::uuid, NULLIF($2,'')::uuid, $3::uuid, $4, $5::date, $6, $7, $7, 'Approved', $8, $9, true)`,
					spend.ID, spend.TenantID, spend.SectionID, spend.Number, spend.Date, spend.Description, spend.Total, movementSpendCategory, spendPos[i]); err != nil {
					return err
				}
				if err := applySpendFinance(ctx, tx, spend, spend.Total, &spendDay, &spendDaySection); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return err
		}
	}

	list[index].SpendPending = false
	if err := saveInstallments(ctx, central, t, list); err != nil {
		return err
	}
	h.syncStores(p.requester.ID)
	return nil
}

func (h *Handler) unpayTransfer(ctx context.Context, central *pgxpool.Pool, t transfer) error {
	if len(t.Payments) == 0 {
		return refuse(http.StatusConflict, "Movement ini belum ada pembayaran.")
	}
	last := t.Payments[len(t.Payments)-1]
	p, err := h.paymentSides(ctx, central, t)
	if err != nil {
		return err
	}
	unlock := lockPools(p.requesterPool, p.sourcePool)
	defer unlock()
	if err := checkOpen(ctx, p.sourcePool, p.source, last.Date); err != nil {
		return err
	}

	spendID := paymentKey("spend", t.ID, last.ID)
	// Sisi peminta hanya diperiksa bila pembayarannya sudah masuk Daily Spend.
	var spendDate string
	err = p.requesterPool.QueryRow(ctx, `SELECT spend_date::text FROM daily_spends WHERE id = $1::uuid`, spendID).Scan(&spendDate)
	switch {
	case err == nil:
		if err := checkOpen(ctx, p.requesterPool, p.requester, spendDate); err != nil {
			return err
		}
	case !errors.Is(err, pgx.ErrNoRows):
		return err
	}
	spendIDs := []string{spendID}
	for _, pos := range spendPosKeys {
		spendIDs = append(spendIDs, paymentKey("spend-"+pos, t.ID, last.ID))
	}
	for _, pool := range ledgerPools(p.requesterPool, central) {
		if err := inTx(ctx, pool, func(tx pgx.Tx) error {
			for _, id := range spendIDs {
				old, err := loadSpend(ctx, tx, id)
				if errors.Is(err, pgx.ErrNoRows) {
					continue
				}
				if err != nil {
					return err
				}
				day, section := "", ""
				if err := applySpendFinance(ctx, tx, old, -old.Total, &day, &section); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, `DELETE FROM daily_spend_sections WHERE id = $1::uuid`, old.SectionID); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return err
		}
	}

	entry := paymentKey("income", t.ID, last.ID)
	for _, pool := range ledgerPools(p.sourcePool, central) {
		if err := inTx(ctx, pool, func(tx pgx.Tx) error {
			var dayID, note string
			var amount float64
			err := tx.QueryRow(ctx, `DELETE FROM finance_ledger_entries WHERE id = $1::uuid
				RETURNING finance_day_id::text, amount::float8, COALESCE(description, '')`, entry).Scan(&dayID, &amount, &note)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `UPDATE finance_store_days SET payments = payments - $2, remainder = remainder - $2,
				details = NULLIF(btrim(replace(COALESCE(details, ''), $3::text, ''), '; '), ''), updated_at = now() WHERE id = $1::uuid`,
				dayID, amount, note)
			return err
		}); err != nil {
			return err
		}
	}

	if err := saveInstallments(ctx, central, t, t.Payments[:len(t.Payments)-1]); err != nil {
		return err
	}
	h.syncStores(p.requester.ID, p.source.ID)
	return nil
}
