package api

import (
	"github.com/google/uuid"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Field struct {
	JSON     string
	DB       string
	Type     string
	Required bool
}

type Resource struct {
	Name         string
	Table        string
	Fields       []Field
	Search       []string
	Order        string
	TenantColumn string
	StoreColumn  string
	UpdatedAt    bool
	ReadOnly     bool
	// ExtraSelect: kolom tambahan (hasil hitungan) yang ikut dikirim saat list.
	ExtraSelect string
}

func f(jsonName, dbName, typ string) Field {
	return Field{JSON: jsonName, DB: dbName, Type: typ}
}

func req(jsonName, dbName, typ string) Field {
	return Field{JSON: jsonName, DB: dbName, Type: typ, Required: true}
}

type poolContextKey struct{}

// db mengembalikan pool database untuk request ini. Middleware branchPool
// menyisipkan pool cabang ke context; bila tidak ada (mis. role pusat, mode
// schema, atau cabang belum siap), dipakai pool database pusat.
func (h *Handler) db(ctx context.Context) *pgxpool.Pool {
	if ctx != nil {
		if pool, ok := ctx.Value(poolContextKey{}).(*pgxpool.Pool); ok && pool != nil {
			return pool
		}
	}
	if h.deps.DB == nil {
		return nil
	}
	return h.deps.DB.Pool()
}

func sqlIdent(value string) string { return pgx.Identifier{value}.Sanitize() }

func placeholder(index int, typ string) string {
	switch typ {
	case "uuid":
		return fmt.Sprintf("$%d::uuid", index)
	case "numeric":
		return fmt.Sprintf("$%d::numeric", index)
	case "integer":
		return fmt.Sprintf("$%d::integer", index)
	case "boolean":
		return fmt.Sprintf("$%d::boolean", index)
	case "date":
		return fmt.Sprintf("$%d::date", index)
	case "timestamptz":
		return fmt.Sprintf("$%d::timestamptz", index)
	case "jsonb":
		return fmt.Sprintf("$%d::jsonb", index)
	default:
		return fmt.Sprintf("$%d::text", index)
	}
}

func fieldValue(field Field, value any) any {
	if value == nil {
		return nil
	}
	switch field.Type {
	case "numeric":
		text := asString(value)
		if strings.TrimSpace(text) == "" {
			return nil
		}
		return text
	case "integer":
		return asInt(value)
	case "boolean":
		return asBool(value)
	case "jsonb":
		return jsonValue(value)
	case "uuid", "date", "timestamptz":
		text := asString(value)
		if strings.TrimSpace(text) == "" {
			return nil
		}
		return text
	default:
		text := asString(value)
		if text == "" {
			return nil
		}
		return text
	}
}

func (h *Handler) mountResource(r chi.Router, name string, resource Resource) {
	r.Route("/"+name, func(r chi.Router) {
		r.Get("/", h.handleResourceList(resource))
		r.Post("/", h.handleResourceCreate(resource))
		r.Get("/{id}", h.handleResourceGet(resource))
		r.Put("/{id}", h.handleResourceUpdate(resource))
		r.Delete("/{id}", h.handleResourceDelete(resource))
	})
}

func (h *Handler) handleResourceList(resource Resource) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pool := h.db(r.Context())
		if pool == nil {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
			return
		}

		args := []any{}
		where := []string{}
		add := func(condition string, value any) {
			args = append(args, value)
			where = append(where, fmt.Sprintf(condition, len(args)))
		}

		claim, _ := claims(r)
		if claim != nil && resource.TenantColumn != "" && claim.TenantID != "" && !isCentralRole(claim.Role) {
			cond := sqlIdent(resource.TenantColumn) + " = $%d::uuid"
			// Di database cabang, baris tanpa tenant adalah milik cabang ini juga
			// (data lama atau kiriman pusat).
			if r.Context().Value(poolContextKey{}) != nil {
				cond = "(" + cond + " OR " + sqlIdent(resource.TenantColumn) + " IS NULL)"
			}
			add(cond, claim.TenantID)
		}
		if claim != nil && resource.StoreColumn != "" && claim.StoreID != "" && !isCentralRole(claim.Role) {
			add(sqlIdent(resource.StoreColumn)+" = $%d::uuid", claim.StoreID)
		}
		// Pusat bisa memfilter eksplisit store_id (untuk mode "all"/monitoring).
		if claim != nil && isCentralRole(claim.Role) && resource.StoreColumn != "" {
			if storeID := strings.TrimSpace(r.URL.Query().Get("store_id")); storeID != "" {
				add(sqlIdent(resource.StoreColumn)+" = $%d::uuid", storeID)
			}
		}
		for _, field := range resource.Fields {
			if value := r.URL.Query().Get(field.JSON); value != "" {
				args = append(args, fieldValue(field, value))
				where = append(where, sqlIdent(field.DB)+" = "+placeholder(len(args), field.Type))
			}
		}
		if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" && len(resource.Search) > 0 {
			parts := make([]string, 0, len(resource.Search))
			for _, column := range resource.Search {
				parts = append(parts, sqlIdent(column)+" ILIKE '%' || $"+fmt.Sprint(len(args)+1)+" || '%'")
			}
			args = append(args, q)
			where = append(where, "("+strings.Join(parts, " OR ")+")")
		}

		limit := queryInt(r, "limit", 100)
		if limit <= 0 || limit > 500 {
			limit = 100
		}
		offset := queryInt(r, "offset", 0)
		if offset < 0 {
			offset = 0
		}

		whereSQL := ""
		if len(where) > 0 {
			whereSQL = " WHERE " + strings.Join(where, " AND ")
		}
		order := resource.Order
		if order == "" {
			order = "created_at DESC"
		}

		var total int
		if err := pool.QueryRow(r.Context(), "SELECT COUNT(*) FROM "+sqlIdent(resource.Table)+whereSQL, args...).Scan(&total); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}

		dataArgs := append(append([]any{}, args...), limit, offset)
		sql := fmt.Sprintf(`
			SELECT COALESCE(json_agg(t), '[]'::json)
			FROM (
				SELECT *%s FROM %s%s
				ORDER BY %s
				LIMIT $%d OFFSET $%d
			) t`, resource.ExtraSelect, sqlIdent(resource.Table), whereSQL, order, len(args)+1, len(args)+2)

		var raw []byte
		if err := pool.QueryRow(r.Context(), sql, dataArgs...).Scan(&raw); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"data":   json.RawMessage(raw),
			"total":  total,
			"limit":  limit,
			"offset": offset,
		})
	}
}

func (h *Handler) handleResourceGet(resource Resource) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pool := h.db(r.Context())
		if pool == nil {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
			return
		}
		id := chi.URLParam(r, "id")
		var raw []byte
		sql := fmt.Sprintf(`SELECT row_to_json(t) FROM (SELECT * FROM %s WHERE id = $1::uuid) t`, sqlIdent(resource.Table))
		if err := pool.QueryRow(r.Context(), sql, id).Scan(&raw); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				writeError(w, http.StatusNotFound, "not_found", "Data tidak ditemukan.")
				return
			}
			writeError(w, http.StatusInternalServerError, "query_failed", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
	}
}

func (h *Handler) handleResourceCreate(resource Resource) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if resource.ReadOnly {
			writeError(w, http.StatusMethodNotAllowed, "read_only", "Resource ini hanya bisa dibaca.")
			return
		}
		pool := h.db(r.Context())
		if pool == nil {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
			return
		}
		body, err := decodeMap(w, r)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
			return
		}
		claim, _ := claims(r)
		if claim != nil {
			if resource.TenantColumn != "" && claim.TenantID != "" {
				body[resource.TenantColumn] = claim.TenantID
			}
			if resource.StoreColumn != "" && claim.StoreID != "" {
				body[resource.StoreColumn] = claim.StoreID
			}
		}

		if sharedMasterTables[resource.Table] {
			if existing := existingSharedRow(r.Context(), pool, resource.Table, body); existing != nil {
				h.syncMasterWrite(r, resource.Table, idFromRow(existing), false, nil)
				writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(existing)})
				return
			}
		}

		columns := []string{}
		values := []any{}
		placeholders := []string{}
		for _, field := range resource.Fields {
			value, exists := body[field.JSON]
			if !exists {
				value, exists = body[field.DB]
			}
			if !exists {
				if field.Required {
					writeError(w, http.StatusBadRequest, "validation_error", "Field "+field.JSON+" wajib diisi.")
					return
				}
				continue
			}
			if field.Required && strings.TrimSpace(asString(value)) == "" {
				writeError(w, http.StatusBadRequest, "validation_error", "Field "+field.JSON+" wajib diisi.")
				return
			}
			values = append(values, fieldValue(field, value))
			columns = append(columns, sqlIdent(field.DB))
			placeholders = append(placeholders, placeholder(len(values), field.Type))
		}
		// Kolom pemilik (tenant/toko) tidak ada di Fields, jadi ditambahkan di sini.
		tenantID, storeID := h.ownerScope(r)
		for _, owner := range [][2]string{{resource.TenantColumn, tenantID}, {resource.StoreColumn, storeID}} {
			if owner[0] == "" || owner[1] == "" || slices.Contains(columns, sqlIdent(owner[0])) {
				continue
			}
			values = append(values, owner[1])
			columns = append(columns, sqlIdent(owner[0]))
			placeholders = append(placeholders, placeholder(len(values), "uuid"))
		}
		if len(columns) == 0 {
			writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang bisa disimpan.")
			return
		}

		sql := fmt.Sprintf(`
			WITH inserted AS (
				INSERT INTO %s (%s) VALUES (%s) RETURNING *
			)
			SELECT row_to_json(inserted) FROM inserted`,
			sqlIdent(resource.Table), strings.Join(columns, ", "), strings.Join(placeholders, ", "))

		var raw []byte
		if err := pool.QueryRow(r.Context(), sql, values...).Scan(&raw); err != nil {
			writeError(w, http.StatusInternalServerError, "query_failed", pgError(err))
			return
		}
		scope := firstNonEmpty(asString(body["branch_scope"]), asString(body["branchScope"]), r.URL.Query().Get("branch_scope"))
		targets := h.masterScopeTargets(r.Context(), pool, scope)
		h.syncMasterWrite(r, resource.Table, idFromRow(raw), false, nil, targets...)
		h.broadcast(resource.Name+".created", json.RawMessage(raw))
		if claim != nil {
			h.audit(r.Context(), claim.TenantID, claim.UserID, "create", resource.Name, "", "Membuat "+resource.Name, json.RawMessage(raw))
		}
		writeJSON(w, http.StatusCreated, map[string]any{"data": json.RawMessage(raw)})
	}
}

func (h *Handler) handleResourceUpdate(resource Resource) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if resource.ReadOnly {
			writeError(w, http.StatusMethodNotAllowed, "read_only", "Resource ini hanya bisa dibaca.")
			return
		}
		pool := h.db(r.Context())
		if pool == nil {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
			return
		}
		id := chi.URLParam(r, "id")
		body, err := decodeMap(w, r)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_body", "Body JSON tidak valid.")
			return
		}
		args := []any{id}
		set := []string{}
		for _, field := range resource.Fields {
			value, exists := body[field.JSON]
			if !exists {
				value, exists = body[field.DB]
			}
			if !exists {
				continue
			}
			args = append(args, fieldValue(field, value))
			set = append(set, sqlIdent(field.DB)+" = "+placeholder(len(args), field.Type))
		}
		if len(set) == 0 {
			writeError(w, http.StatusBadRequest, "validation_error", "Tidak ada field yang diubah.")
			return
		}
		if resource.UpdatedAt {
			set = append(set, "updated_at = now()")
		}
		sql := fmt.Sprintf(`
			WITH updated AS (
				UPDATE %s SET %s WHERE id = $1::uuid RETURNING *
			)
			SELECT row_to_json(updated) FROM updated`,
			sqlIdent(resource.Table), strings.Join(set, ", "))
		var raw []byte
		if err := pool.QueryRow(r.Context(), sql, args...).Scan(&raw); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				writeError(w, http.StatusNotFound, "not_found", "Data tidak ditemukan.")
				return
			}
			writeError(w, http.StatusInternalServerError, "query_failed", pgError(err))
			return
		}
		scope := firstNonEmpty(asString(body["branch_scope"]), asString(body["branchScope"]), r.URL.Query().Get("branch_scope"))
		targets := h.masterScopeTargets(r.Context(), pool, scope)
		h.syncMasterWrite(r, resource.Table, idFromRow(raw), false, nil, targets...)
		h.broadcast(resource.Name+".updated", json.RawMessage(raw))
		if claim, ok := claims(r); ok {
			h.audit(r.Context(), claim.TenantID, claim.UserID, "update", resource.Name, id, "Memperbarui "+resource.Name, json.RawMessage(raw))
		}
		writeJSON(w, http.StatusOK, map[string]any{"data": json.RawMessage(raw)})
	}
}

func (h *Handler) handleResourceDelete(resource Resource) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if resource.ReadOnly {
			writeError(w, http.StatusMethodNotAllowed, "read_only", "Resource ini hanya bisa dibaca.")
			return
		}
		pool := h.db(r.Context())
		if pool == nil {
			writeError(w, http.StatusServiceUnavailable, "database_unready", "Database belum siap.")
			return
		}
		id := chi.URLParam(r, "id")
		if guardedDeletes[resource.Name] && !h.allowDelete(w, r, id) {
			return
		}
		children := collectMasterChildren(r.Context(), pool, resource.Table, id)
		targets := h.masterScopeTargets(r.Context(), pool, r.URL.Query().Get("branch_scope"))
		var raw []byte
		sql := fmt.Sprintf(`WITH deleted AS (DELETE FROM %s WHERE id = $1::uuid RETURNING *) SELECT row_to_json(deleted) FROM deleted`, sqlIdent(resource.Table))
		if err := pool.QueryRow(r.Context(), sql, id).Scan(&raw); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				writeError(w, http.StatusNotFound, "not_found", "Data tidak ditemukan.")
				return
			}
			writeError(w, http.StatusInternalServerError, "query_failed", pgError(err))
			return
		}
		h.syncMasterWrite(r, resource.Table, id, true, children, targets...)
		h.broadcast(resource.Name+".deleted", map[string]string{"id": id})
		if claim, ok := claims(r); ok {
			h.audit(r.Context(), claim.TenantID, claim.UserID, "delete", resource.Name, id, "Menghapus "+resource.Name, json.RawMessage(raw))
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "data": json.RawMessage(raw)})
	}
}

func pgError(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// keep context imported for future transaction helpers
var _ = context.Background

// ownerScope menentukan pemilik data baru: cabang milik user yang login, atau
// cabang yang sedang dipilih pusat. Pusat mode "Semua Cabang" tidak diisi.
func (h *Handler) ownerScope(r *http.Request) (tenantID, storeID string) {
	claim, ok := claims(r)
	if !ok {
		return "", ""
	}
	if !isCentralRole(claim.Role) {
		return claim.TenantID, claim.StoreID
	}
	id, err := uuid.Parse(strings.TrimSpace(r.Header.Get("X-Branch-Store")))
	if err != nil || h.deps.DB == nil {
		return "", ""
	}
	_ = h.deps.DB.Pool().QueryRow(r.Context(),
		`SELECT COALESCE(tenant_id::text, '') FROM stores WHERE id = $1`, id).Scan(&tenantID)
	return tenantID, id.String()
}
