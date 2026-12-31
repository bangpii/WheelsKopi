package api

func (h *Handler) registerResources() {
	add := func(resource Resource) { h.resources[resource.Name] = resource }

	add(Resource{
		Name: "tenants", Table: "tenants",
		Fields: []Field{req("slug", "slug", "text"), req("name", "name", "text"), f("status", "status", "text")},
		Search: []string{"slug", "name"}, Order: "created_at DESC", UpdatedAt: true,
	})
	add(Resource{
		Name: "suppliers", Table: "suppliers",
		Fields: []Field{
			f("type", "type", "text"), req("name", "name", "text"), f("contact_person", "contact_person", "text"),
			f("email", "email", "text"), f("primary_phone", "primary_phone", "text"), f("phone", "phone", "text"),
			f("document_file", "document_file", "text"), f("status", "status", "text"),
			f("meta", "meta", "jsonb"),
		},
		Search: []string{"name", "contact_person", "email", "primary_phone"}, Order: "created_at DESC",
		TenantColumn: "tenant_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "payments", Table: "payments",
		Fields: []Field{req("name", "name", "text"), f("status", "status", "text")},
		Search: []string{"name"}, Order: "created_at DESC", TenantColumn: "tenant_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "services", Table: "services",
		Fields: []Field{req("name", "name", "text"), f("service_value", "service_value", "numeric"), f("mechanic_bonus", "mechanic_bonus", "numeric"), f("status", "status", "text")},
		Search: []string{"name"}, Order: "created_at DESC", TenantColumn: "tenant_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "communities", Table: "communities",
		Fields: []Field{req("name", "name", "text"), f("leader", "leader", "text"), f("status", "status", "text")},
		Search: []string{"name", "leader"}, Order: "created_at DESC", TenantColumn: "tenant_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "customer-types", Table: "customer_types",
		Fields: []Field{req("name", "name", "text")},
		Search: []string{"name"}, Order: "created_at DESC", TenantColumn: "tenant_id",
	})
	add(Resource{
		Name: "customers", Table: "customers",
		Fields: []Field{
			f("customer_type_id", "customer_type_id", "uuid"), f("community_id", "community_id", "uuid"),
			req("name", "name", "text"), f("phone", "phone", "text"), f("email", "email", "text"),
			f("address", "address", "text"), f("city", "city", "text"), f("status", "status", "text"),
		},
		Search: []string{"name", "phone", "email", "city"}, Order: "created_at DESC", TenantColumn: "tenant_id", UpdatedAt: true,
		// Tabel customers tidak punya kolom cabang. Cabang = toko di sellout terbaru customer itu.
		ExtraSelect: `, (SELECT st.store_name FROM sellout_sections sec
			JOIN stores st ON st.id = sec.store_id
			WHERE sec.customer_id = customers.id AND sec.store_id IS NOT NULL
			ORDER BY sec.created_at DESC LIMIT 1) AS store_name`,
	})
	add(Resource{
		Name: "discounts", Table: "discounts",
		Fields: []Field{
			f("store_id", "store_id", "uuid"), req("code", "code", "text"), f("discount_type", "discount_type", "text"),
			f("discount_percent", "discount_percent", "numeric"), f("max_cut", "max_cut", "numeric"),
			f("usage_limit", "usage_limit", "integer"), f("used_count", "used_count", "integer"),
			f("from_date", "from_date", "date"), f("to_date", "to_date", "date"), f("status", "status", "text"),
		},
		Search: []string{"code"}, Order: "created_at DESC", TenantColumn: "tenant_id", StoreColumn: "store_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "sales-orders", Table: "sales_orders",
		Fields: []Field{
			f("store_id", "store_id", "uuid"), req("number", "number", "text"), req("order_date", "order_date", "date"),
			req("customer_name", "customer_name", "text"), f("contact_person", "contact_person", "text"),
			f("address", "address", "text"), f("received_by", "received_by", "text"),
			f("items", "items", "jsonb"), f("total", "total", "numeric"),
			f("payment_system", "payment_system", "text"), f("approval", "approval", "text"),
			f("delivery", "delivery", "text"), f("delivery_date", "delivery_date", "date"),
			f("delivery_note_no", "delivery_note_no", "text"), f("invoice_no", "invoice_no", "text"),
			f("supplier_id", "supplier_id", "uuid"), f("supplier_name", "supplier_name", "text"),
		},
		Search: []string{"number", "customer_name"}, Order: "order_date DESC, created_at DESC",
		StoreColumn: "store_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "spend-categories", Table: "spend_categories",
		Fields: []Field{req("name", "name", "text")},
		Search: []string{"name"}, Order: "created_at DESC", TenantColumn: "tenant_id",
	})
	add(Resource{
		Name: "product-categories", Table: "product_categories",
		Fields: []Field{
			f("parent_id", "parent_id", "uuid"), req("name", "name", "text"), req("slug", "slug", "text"),
			f("kind", "kind", "text"), f("sort_order", "sort_order", "integer"),
		},
		Search: []string{"name", "slug"}, Order: "sort_order ASC, created_at DESC", UpdatedAt: true,
	})
	add(Resource{
		Name: "product-brands", Table: "product_brands",
		Fields: []Field{
			f("kind", "kind", "text"), req("name", "name", "text"), f("sort_order", "sort_order", "integer"),
		},
		Search: []string{"name"}, Order: "sort_order ASC, created_at DESC", UpdatedAt: true,
	})
	add(Resource{
		Name: "product-brand-types", Table: "product_brand_types",
		Fields: []Field{req("brand_id", "brand_id", "uuid"), req("name", "name", "text"), f("sort_order", "sort_order", "integer")},
		Search: []string{"name"}, Order: "sort_order ASC, created_at DESC", UpdatedAt: true,
	})
	add(Resource{
		Name: "product-rings", Table: "product_rings",
		Fields: []Field{
			req("size", "size", "text"), f("sort_order", "sort_order", "integer"),
		},
		Search: []string{"size"}, Order: "sort_order ASC, created_at DESC", UpdatedAt: true,
	})
	add(Resource{
		Name: "inventory-stocks", Table: "inventory_stocks",
		Fields: []Field{
			f("store_id", "store_id", "uuid"), f("product_id", "product_id", "uuid"),
			f("qty", "qty", "integer"), f("min_stock", "min_stock", "integer"), f("sold", "sold", "integer"),
		},
		Order: "updated_at DESC", TenantColumn: "tenant_id", StoreColumn: "store_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "stock-movements", Table: "stock_movements",
		Fields: []Field{
			f("store_id", "store_id", "uuid"), f("product_id", "product_id", "uuid"), req("type", "type", "text"),
			f("qty", "qty", "integer"), f("qty_before", "qty_before", "integer"), f("qty_after", "qty_after", "integer"),
			f("reference", "reference", "text"), f("user_id", "user_id", "uuid"), f("notes", "notes", "text"),
		},
		Search: []string{"reference", "notes"}, Order: "created_at DESC", TenantColumn: "tenant_id", StoreColumn: "store_id",
	})
	add(Resource{
		Name: "roles", Table: "roles",
		Fields: []Field{req("name", "name", "text"), f("is_system", "is_system", "boolean")},
		Search: []string{"name"}, Order: "created_at ASC", UpdatedAt: true,
	})
	add(Resource{
		Name: "permissions", Table: "permissions",
		Fields: []Field{req("key", "key", "text"), req("module", "module", "text"), req("action", "action", "text"), f("label", "label", "text")},
		Search: []string{"key", "module", "action", "label"}, Order: "module ASC, action ASC",
	})
	add(Resource{
		Name: "audit-logs", Table: "audit_logs",
		Fields: []Field{f("action", "action", "text"), f("entity", "entity", "text"), f("message", "message", "text")},
		Search: []string{"action", "entity", "message"}, Order: "created_at DESC", TenantColumn: "tenant_id", ReadOnly: true,
	})
	add(Resource{
		Name: "document-sequences", Table: "document_sequences",
		Fields: []Field{req("doc_type", "doc_type", "text"), req("period", "period", "text"), f("last_number", "last_number", "integer")},
		Order:  "created_at DESC", TenantColumn: "tenant_id", UpdatedAt: true,
	})
	add(Resource{
		Name: "branch-databases", Table: "branch_databases",
		Fields: []Field{f("database_name", "database_name", "text"), f("database_mode", "database_mode", "text"), f("status", "status", "text")},
		Order:  "created_at DESC", TenantColumn: "tenant_id", UpdatedAt: true, ReadOnly: true,
	})
}
