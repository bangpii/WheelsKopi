package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type masterChildRef struct {
	Table     string
	KeyColumn string
	Key       string
}

var centralMasterTables = map[string]bool{
	"suppliers":             true,
	"payments":              true,
	"product_categories":    true,
	"product_brands":        true,
	"product_brand_types":   true,
	"product_rings":         true,
	"products":              true,
	"product_tire_details":  true,
	"product_wheel_details": true,
	"services":              true,
	"library_cars":          true,
	"library_car_sizes":     true,
	"communities":           true,
	"customer_types":        true,
	"customers":             true,
	"spend_categories":      true,
}

type masterChildDef struct {
	Table        string
	KeyColumn    string
	ParentColumn string
}

var masterChildren = map[string][]masterChildDef{
	"product_brands": {
		{Table: "product_brand_types", KeyColumn: "id", ParentColumn: "brand_id"},
	},
	"products": {
		{Table: "product_tire_details", KeyColumn: "product_id", ParentColumn: "product_id"},
		{Table: "product_wheel_details", KeyColumn: "product_id", ParentColumn: "product_id"},
	},
	"library_cars": {
		{Table: "library_car_sizes", KeyColumn: "id", ParentColumn: "car_id"},
	},
}

func (h *Handler) masterWriteContext(r *http.Request) (central bool, storeID uuid.UUID) {
	claim, _ := claims(r)
	if claim == nil {
		return false, uuid.Nil
	}

	raw := strings.TrimSpace(r.Header.Get("X-Branch-Store"))
	if isCentralRole(claim.Role) && raw == "" {
		return true, uuid.Nil
	}
	if raw == "" {
		raw = claim.StoreID
	}
	if raw == "" {
		return false, uuid.Nil
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return false, uuid.Nil
	}
	return false, id
}

func collectMasterChildren(ctx context.Context, pool *pgxpool.Pool, table, id string) []masterChildRef {
	if pool == nil || strings.TrimSpace(id) == "" {
		return nil
	}
	defs := masterChildren[table]
	if len(defs) == 0 {
		return nil
	}

	out := make([]masterChildRef, 0)
	for _, def := range defs {
		rows, err := pool.Query(ctx, "SELECT "+pgxIdentifier(def.KeyColumn)+"::text FROM "+pgxIdentifier(def.Table)+" WHERE "+pgxIdentifier(def.ParentColumn)+" = $1::uuid", id)
		if err != nil {
			continue
		}
		for rows.Next() {
			var key string
			if err := rows.Scan(&key); err == nil && key != "" {
				out = append(out, masterChildRef{Table: def.Table, KeyColumn: def.KeyColumn, Key: key})
			}
		}
		rows.Close()
	}
	return out
}

func pgxIdentifier(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}

func idFromRow(raw []byte) string {
	var row map[string]any
	if err := json.Unmarshal(raw, &row); err != nil {
		return ""
	}
	return asString(row["id"])
}

func (h *Handler) syncMasterWrite(r *http.Request, table, id string, deleted bool, children []masterChildRef, targets ...uuid.UUID) {
	if h.deps.Branch == nil || h.deps.DB == nil || !centralMasterTables[table] {
		return
	}
	if strings.TrimSpace(id) == "" {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	writePool := h.db(r.Context())
	if !deleted {
		children = collectMasterChildren(ctx, writePool, table, id)
	}

	refs := append([]masterChildRef{{Table: table, KeyColumn: childKeyColumn(table), Key: id}}, children...)
	// Daftar bersama: disalin ke SEMUA cabang, siapa pun yang menginput.
	if sharedMasterTables[table] {
		for _, ref := range refs {
			if err := h.deps.Branch.PropagateCentralRow(ctx, ref.Table, ref.Key, deleted); err != nil {
				h.deps.Logger.Warn("propagasi master bersama gagal", "table", ref.Table, "id", ref.Key, "err", err)
			}
		}
		return
	}

	central, storeID := h.masterWriteContext(r)
	if !central && storeID != uuid.Nil && h.deps.Branch.Mode() != "database" {
		return
	}

	for _, ref := range refs {
		if central {
			// Pusat mode "Semua Cabang" (tanpa target spesifik) => sebarkan ke semua cabang aktif.
			// Ini memenuhi aturan: tambah/edit/hapus dari pusat semua-cabang berlaku ke semua cabang.
			scopeTargets := targets
			if len(scopeTargets) == 0 {
				scopeTargets = h.allActiveBranchStoreIDs(ctx)
			}
			if err := h.deps.Branch.PropagateCentralRowTo(ctx, ref.Table, ref.Key, deleted, scopeTargets); err != nil {
				h.deps.Logger.Warn("propagasi pusat gagal", "table", ref.Table, "id", ref.Key, "err", err)
			}
		} else if storeID != uuid.Nil {
			// Cabang tidak mengirim master write langsung ke pusat; pusat memantau lewat branchsync pull.
			_ = storeID
		}
	}
}

func (h *Handler) allActiveBranchStoreIDs(ctx context.Context) []uuid.UUID {
	if h == nil || h.deps.DB == nil {
		return nil
	}
	rows, err := h.deps.DB.Pool().Query(ctx, `
		SELECT s.id
		FROM stores s
		LEFT JOIN tenants t ON t.id = s.tenant_id
		WHERE COALESCE(t.slug, '') <> 'pusat' AND COALESCE(s.status, 'ACTIVE') = 'ACTIVE'
		ORDER BY s.created_at ASC`)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := make([]uuid.UUID, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			if parsed, pErr := uuid.Parse(id); pErr == nil {
				out = append(out, parsed)
			}
		}
	}
	return out
}

func (h *Handler) masterScopeTargets(ctx context.Context, pool *pgxpool.Pool, scope string) []uuid.UUID {
	scope = strings.TrimSpace(scope)
	if scope == "" || pool == nil {
		return nil
	}
	// "all"/"semua" dari pusat = propagate ke semua cabang aktif.
	lower := strings.ToLower(scope)
	if lower == "all" || lower == "semua" || lower == "semua cabang" || lower == "pusat" || lower == "all branches" {
		rows, err := pool.Query(ctx, `
			SELECT s.id
			FROM stores s
			LEFT JOIN tenants t ON t.id = s.tenant_id
			WHERE COALESCE(t.slug, '') <> 'pusat' AND COALESCE(s.status, 'ACTIVE') = 'ACTIVE'
			ORDER BY s.created_at ASC`)
		if err != nil {
			return nil
		}
		defer rows.Close()
		out := make([]uuid.UUID, 0)
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err == nil {
				if parsed, pErr := uuid.Parse(id); pErr == nil {
					out = append(out, parsed)
				}
			}
		}
		return out
	}
	if id, err := uuid.Parse(scope); err == nil {
		return []uuid.UUID{id}
	}
	var id string
	if err := pool.QueryRow(ctx, `SELECT id FROM stores WHERE lower(name) = lower($1) ORDER BY created_at ASC LIMIT 1`, scope).Scan(&id); err != nil {
		return nil
	}
	parsed, err := uuid.Parse(id)
	if err != nil {
		return nil
	}
	return []uuid.UUID{parsed}
}

func childKeyColumn(table string) string {
	switch table {
	case "product_tire_details", "product_wheel_details":
		return "product_id"
	default:
		return "id"
	}
}
