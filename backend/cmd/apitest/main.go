package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/joho/godotenv"

	"wheelskopi-backend/internal/auth"
	"wheelskopi-backend/internal/config"
)

const testPassword = "Test123!"

type result struct {
	No       int
	Name     string
	Method   string
	Path     string
	Status   int
	Duration time.Duration
	Body     []byte
	Err      string
	Expected []int
	Skipped  bool
	Note     string
}

type runner struct {
	client *http.Client
	base   string
	token  string
	unlock string
	seq    int
	items  []result
}

type jsonRecord struct {
	No       int             `json:"no"`
	Name     string          `json:"name"`
	Method   string          `json:"method"`
	Path     string          `json:"path"`
	Status   int             `json:"status"`
	Ms       float64         `json:"ms"`
	Expected []int           `json:"expected,omitempty"`
	Skipped  bool            `json:"skipped,omitempty"`
	Note     string          `json:"note,omitempty"`
	Error    string          `json:"error,omitempty"`
	Response json.RawMessage `json:"response,omitempty"`
}

type ctxKey string

func main() {
	_ = godotenv.Load()

	root, err := backendRoot()
	must(err)

	cfg := config.Load()
	baseURL := os.Getenv("DATABASE_URL")
	if baseURL == "" {
		baseURL = cfg.DatabaseURL
	}
	port := os.Getenv("TEST_PORT")
	if port == "" {
		port = "18088"
	}
	schema := "wheelskopi_apitest_" + time.Now().Format("20060102_150405")
	migDir := filepath.Join(root, "migrations")

	cleanup, err := prepareSchema(baseURL, schema, migDir)
	must(err)
	defer cleanup()

	serverCmd, logFile, err := startServer(root, baseURL, schema, port, migDir)
	must(err)
	defer func() {
		if serverCmd.Process != nil {
			_ = serverCmd.Process.Kill()
			_, _ = serverCmd.Process.Wait()
		}
		_ = logFile.Close()
	}()

	base := "http://127.0.0.1:" + port
	waitHealthy(base)

	r := &runner{
		client: &http.Client{Timeout: 90 * time.Second},
		base:   base,
	}

	ts := time.Now().Unix()
	r.runAll(cfg, schema, ts)
	r.writeReports(root, schema, port)
}

func backendRoot() (string, error) {
	dir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			if _, err := os.Stat(filepath.Join(dir, "cmd", "api")); err == nil {
				return dir, nil
			}
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("tidak menemukan root backend (go.mod + cmd/api)")
		}
		dir = parent
	}
}

func prepareSchema(baseURL, schema, migrationsDir string) (func(), error) {
	ctx := context.Background()
	cfg, err := pgx.ParseConfig(baseURL)
	if err != nil {
		return nil, err
	}
	cfg.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	ident := pgx.Identifier{schema}.Sanitize()
	if _, err := conn.Exec(ctx, "DROP SCHEMA IF EXISTS "+ident+" CASCADE"); err != nil {
		_ = conn.Close(ctx)
		return nil, err
	}
	if _, err := conn.Exec(ctx, "CREATE SCHEMA "+ident); err != nil {
		_ = conn.Close(ctx)
		return nil, err
	}
	files, err := filepath.Glob(filepath.Join(migrationsDir, "*.up.sql"))
	if err != nil {
		_ = conn.Close(ctx)
		return nil, err
	}
	sort.Strings(files)
	if len(files) == 0 {
		_ = conn.Close(ctx)
		return nil, errors.New("file migrasi .up.sql tidak ditemukan")
	}
	if _, err := conn.Exec(ctx, "SET search_path TO "+ident+", public"); err != nil {
		_ = conn.Close(ctx)
		return nil, err
	}
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			_ = conn.Close(ctx)
			return nil, err
		}
		if _, err := conn.Exec(ctx, string(raw)); err != nil {
			_ = conn.Close(ctx)
			return nil, fmt.Errorf("migrasi %s: %w", filepath.Base(file), err)
		}
	}
	cleanup := func() {
		c, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		_, _ = conn.Exec(c, "DROP SCHEMA IF EXISTS "+ident+" CASCADE")
		_ = conn.Close(c)
	}
	return cleanup, nil
}

func startServer(root, databaseURL, schema, port, migrationsDir string) (*exec.Cmd, *os.File, error) {
	bin := filepath.Join(os.TempDir(), "wheelskopi-apitest-server")
	build := exec.Command("go", "build", "-o", bin, "./cmd/api")
	build.Dir = root
	if out, err := build.CombinedOutput(); err != nil {
		return nil, nil, fmt.Errorf("build server: %w: %s", err, strings.TrimSpace(string(out)))
	}
	logPath := filepath.Join(root, "api-test-server.log")
	logFile, err := os.Create(logPath)
	if err != nil {
		return nil, nil, err
	}
	cmd := exec.Command(bin)
	cmd.Dir = root
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	cmd.Env = envWith(map[string]string{
		"PORT":                   port,
		"DATABASE_URL":           databaseURL,
		"DB_SCHEMA":              schema,
		"MIGRATIONS_PATH":        migrationsDir,
		"APP_ENV":                "test",
		"LOG_LEVEL":              "error",
		"BRANCH_DB_MODE":         "database",
		"PROVISION_DATABASE_URL": "",
		"BRANCH_DB_PREFIX":       "wheelskopi_apitest_branch_",
		"CLOUDINARY_CLOUD_NAME":  "",
		"CLOUDINARY_API_KEY":     "",
		"CLOUDINARY_API_SECRET":  "",
	})
	if err := cmd.Start(); err != nil {
		_ = logFile.Close()
		return nil, nil, err
	}
	return cmd, logFile, nil
}

func envWith(overrides map[string]string) []string {
	values := map[string]string{}
	order := []string{}
	for _, item := range os.Environ() {
		key, value, ok := strings.Cut(item, "=")
		if !ok {
			continue
		}
		if _, exists := values[key]; !exists {
			order = append(order, key)
		}
		values[key] = value
	}
	for key, value := range overrides {
		if _, exists := values[key]; !exists {
			order = append(order, key)
		}
		values[key] = value
	}
	out := make([]string, 0, len(values))
	for _, key := range order {
		out = append(out, key+"="+values[key])
	}
	return out
}

func waitHealthy(base string) {
	client := &http.Client{Timeout: 2 * time.Second}
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		resp, err := client.Get(base + "/health")
		if err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return
			}
		}
		time.Sleep(300 * time.Millisecond)
	}
	panic("server test tidak siap di " + base + "; lihat api-test-server.log")
}

func (r *runner) do(name, method, path, token string, body any, expected ...int) int {
	r.seq++
	item := result{No: r.seq, Name: name, Method: method, Path: path, Expected: expected}
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			item.Err = err.Error()
			r.items = append(r.items, item)
			return len(r.items) - 1
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, r.base+path, reader)
	if err != nil {
		item.Err = err.Error()
		r.items = append(r.items, item)
		return len(r.items) - 1
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	start := time.Now()
	resp, err := r.client.Do(req)
	item.Duration = time.Since(start)
	if err != nil {
		item.Err = err.Error()
		r.items = append(r.items, item)
		return len(r.items) - 1
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	item.Status = resp.StatusCode
	item.Body = raw
	r.items = append(r.items, item)
	return len(r.items) - 1
}

func (r *runner) skip(name, method, path, note string) int {
	r.seq++
	r.items = append(r.items, result{
		No: r.seq, Name: name, Method: method, Path: path, Skipped: true, Note: note,
	})
	return len(r.items) - 1
}

func (r *runner) get(idx int) result { return r.items[idx] }

func (r *runner) runAll(cfg config.Config, schema string, ts int64) {
	r.do("index", "GET", "/", "", nil)
	r.do("health", "GET", "/health", "", nil)
	r.do("ping", "GET", "/api/v1/ping", "", nil)
	r.skip("websocket", "GET", "/ws", "WebSocket upgrade tidak diuji lewat HTTP runner")

	r.do("setup-status", "GET", "/api/v1/auth/setup-status", "", nil)
	adminBody := map[string]any{
		"name": "API Test Administrator", "email": fmt.Sprintf("apitest+%d@example.com", ts),
		"username": fmt.Sprintf("apitest%d", ts), "phone": "081200000001", "password": testPassword,
	}
	reg := r.do("register-admin", "POST", "/api/v1/auth/register-admin", "", adminBody, 201)
	if r.get(reg).Status != 201 {
		r.writeReports(filepath.Dir(filepath.Dir(filepath.Dir("."))), schema, "")
		panic("register admin gagal: " + string(r.get(reg).Body))
	}
	login := r.do("login", "POST", "/api/v1/auth/login", "", map[string]any{
		"email": adminBody["email"], "password": testPassword,
	})
	r.token = jsonString(r.get(login).Body, "accessToken")
	refreshToken := jsonString(r.get(login).Body, "refreshToken")
	adminID := jsonString(r.get(login).Body, "user", "id")
	if r.token == "" || refreshToken == "" || adminID == "" {
		panic("login gagal: " + string(r.get(login).Body))
	}
	r.do("me", "GET", "/api/v1/auth/me", r.token, nil)
	r.do("refresh", "POST", "/api/v1/auth/refresh", "", map[string]any{"refreshToken": refreshToken})
	r.do("logout", "POST", "/api/v1/auth/logout", "", map[string]any{"refreshToken": refreshToken})

	r.do("users-list-awal", "GET", "/api/v1/users?limit=20", r.token, nil)
	r.do("roles-list-awal", "GET", "/api/v1/roles", r.token, nil)
	r.do("permissions-list", "GET", "/api/v1/permissions", r.token, nil)

	tenantBody := map[string]any{"slug": fmt.Sprintf("apitest-%d", ts), "name": "API Test Tenant", "status": "live"}
	tenant := r.do("tenant-create", "POST", "/api/v1/tenants", r.token, tenantBody, 201)
	tenantID := jsonString(r.get(tenant).Body, "data", "id")
	must(errors.New(""), tenantID != "")
	r.resourceTail("tenants", tenantID, map[string]any{"name": "API Test Tenant Updated"}, false)

	storeBody := map[string]any{
		"tenant_id": tenantID, "code": fmt.Sprintf("APT%d", ts), "store_name": "API Test Store",
		"city": "Bandung", "province": "Jawa Barat", "address": "Jl. Test 1",
		"website_status": "live", "status": "ACTIVE",
	}
	store := r.do("store-create", "POST", "/api/v1/stores", r.token, storeBody, 201)
	storeID := jsonString(r.get(store).Body, "store", "id")
	must(errors.New(""), storeID != "")
	r.do("stores-list", "GET", "/api/v1/stores?limit=20", r.token, nil)
	r.do("store-get", "GET", "/api/v1/stores/"+storeID, r.token, nil)
	r.do("store-update", "PUT", "/api/v1/stores/"+storeID, r.token, map[string]any{"store_name": "API Test Store Updated"})
	r.do("store-provision", "POST", "/api/v1/stores/"+storeID+"/provision", r.token, map[string]any{}, 500)

	role := r.do("role-create", "POST", "/api/v1/roles", r.token, map[string]any{"name": fmt.Sprintf("API Test Role %d", ts)}, 201)
	roleID := jsonString(r.get(role).Body, "data", "id")
	r.do("role-update", "PUT", "/api/v1/roles/"+roleID, r.token, map[string]any{"name": fmt.Sprintf("API Test Role %d Updated", ts)})
	r.do("role-permissions-update", "PUT", "/api/v1/roles/"+roleID+"/permissions", r.token, map[string]any{"permissions": []string{}})

	user := r.do("user-create", "POST", "/api/v1/users", r.token, map[string]any{
		"name": "API Test User", "email": fmt.Sprintf("apitest-user+%d@example.com", ts),
		"username": fmt.Sprintf("apitestuser%d", ts), "password": testPassword,
		"role_id": roleID, "store_id": storeID, "tenant_id": tenantID, "status": "Aktif",
		"phone": "081200000002",
	}, 201)
	userID := jsonString(r.get(user).Body, "data", "id")
	r.do("user-get", "GET", "/api/v1/users/"+userID, r.token, nil)
	r.do("user-update", "PUT", "/api/v1/users/"+userID, r.token, map[string]any{"name": "API Test User Updated"})
	r.do("user-status", "PATCH", "/api/v1/users/"+userID+"/status", r.token, map[string]any{"status": "Aktif"})
	r.do("user-reveal-password", "POST", "/api/v1/users/"+userID+"/password/reveal", r.token, map[string]any{"password": testPassword})

	supplier := r.resourceFull("suppliers", map[string]any{"name": fmt.Sprintf("API Test Supplier %d", ts), "type": "Badan Usaha", "status": "Aktif"}, map[string]any{"contact_person": "Tester"}, false)
	supplierID := supplier
	r.resourceFull("payments", map[string]any{"name": fmt.Sprintf("API Test Payment %d", ts), "status": "Aktif"}, map[string]any{"status": "Aktif"}, false)
	serviceID := r.resourceFull("services", map[string]any{"name": fmt.Sprintf("API Test Service %d", ts), "service_value": 50000, "status": "Aktif"}, map[string]any{"service_value": 60000}, false)
	communityID := r.resourceFull("communities", map[string]any{"name": fmt.Sprintf("API Test Community %d", ts), "leader": "Tester", "status": "Aktif"}, map[string]any{"leader": "Tester Updated"}, false)
	customerTypeID := r.resourceFull("customer-types", map[string]any{"name": fmt.Sprintf("API Test Customer Type %d", ts)}, map[string]any{"name": fmt.Sprintf("API Test Customer Type %d Updated", ts)}, false)
	customerID := r.resourceFull("customers", map[string]any{"customer_type_id": customerTypeID, "community_id": communityID, "name": fmt.Sprintf("API Test Customer %d", ts), "phone": "081233344444", "status": "Aktif"}, map[string]any{"phone": "081255566666"}, false)
	r.resourceFull("discounts", map[string]any{"store_id": storeID, "code": fmt.Sprintf("APT%d", ts), "discount_type": "Discount", "discount_percent": 10, "status": "Aktif"}, map[string]any{"discount_percent": 15}, false)
	spendCategoryID := r.resourceFull("spend-categories", map[string]any{"name": fmt.Sprintf("API Test Spend Category %d", ts)}, map[string]any{"name": fmt.Sprintf("API Test Spend Category %d Updated", ts)}, false)
	categoryID := r.resourceFull("product-categories", map[string]any{"name": fmt.Sprintf("API Test Category %d", ts), "slug": fmt.Sprintf("api-test-category-%d", ts), "kind": "Ban", "sort_order": 1}, map[string]any{"sort_order": 2}, false)
	brandID := r.resourceFull("product-brands", map[string]any{"kind": "Ban", "name": fmt.Sprintf("API Test Brand %d", ts), "sort_order": 1}, map[string]any{"sort_order": 2}, false)
	r.resourceFull("product-brand-types", map[string]any{"brand_id": brandID, "name": fmt.Sprintf("API Test Brand Type %d", ts), "sort_order": 1}, map[string]any{"sort_order": 2}, false)
	r.resourceFull("product-rings", map[string]any{"size": fmt.Sprintf("%d", 10+ts%20), "sort_order": 1}, map[string]any{"sort_order": 2}, false)

	productBody := map[string]any{
		"namaBarang": fmt.Sprintf("Ban API Test %d", ts), "kategori": "Ban", "tenant_id": tenantID,
		"store_id": storeID, "supplier_id": supplierID, "category_id": categoryID,
		"merekBan": fmt.Sprintf("API Test Brand %d", ts), "typeBan": "Tubeless",
		"ukuranTapak": "195", "ukuranTinggi": "65", "ring": "15", "stok": 10,
		"hargaModalAsli": 500000, "hargaModalToko": 550000, "standarPrice": 700000,
		"hargaTagihanToko": 650000, "status": "Aktif",
	}
	product := r.do("product-create", "POST", "/api/v1/products", r.token, productBody, 201)
	productID := jsonString(r.get(product).Body, "data", "id")
	r.do("products-list", "GET", "/api/v1/products?limit=20", r.token, nil)
	r.do("product-get", "GET", "/api/v1/products/"+productID, r.token, nil)
	r.do("product-update", "PUT", "/api/v1/products/"+productID, r.token, map[string]any{"name": fmt.Sprintf("Ban API Test %d Updated", ts), "stok": 10})

	product2 := r.do("product-create-2", "POST", "/api/v1/products", r.token, map[string]any{
		"namaBarang": fmt.Sprintf("Velg API Test %d", ts), "kategori": "Others", "tenant_id": tenantID,
		"store_id": storeID, "supplier_id": supplierID, "category_id": categoryID,
		"merekProduk": fmt.Sprintf("API Test Brand %d", ts), "stok": 0, "hargaModalAsli": 300000,
		"hargaModalToko": 350000, "standarPrice": 450000, "hargaTagihanToko": 400000, "status": "Aktif",
	}, 201)
	product2ID := jsonString(r.get(product2).Body, "data", "id")
	r.resourceFull("inventory-stocks", map[string]any{"store_id": storeID, "product_id": product2ID, "qty": 3, "min_stock": 1, "sold": 0}, map[string]any{"qty": 4}, false)
	r.resourceFull("stock-movements", map[string]any{"store_id": storeID, "product_id": productID, "type": "Penyesuaian", "qty": 1, "qty_before": 10, "qty_after": 11, "reference": "APITEST"}, map[string]any{"notes": "API test movement"}, false)
	r.resourceFull("document-sequences", map[string]any{"doc_type": "apitest", "period": fmt.Sprintf("2026%02d", ts%12+1), "last_number": 1}, map[string]any{"last_number": 2}, false)

	car := r.do("library-car-create", "POST", "/api/v1/library-cars", r.token, map[string]any{"merk": "Toyota", "type": fmt.Sprintf("Avanza %d", ts), "sizeBan": "185/65 R15", "sizeVelg": "15"}, 201)
	carID := jsonString(r.get(car).Body, "id")
	r.do("library-cars-list", "GET", "/api/v1/library-cars", r.token, nil)
	r.do("library-car-get", "GET", "/api/v1/library-cars/"+carID, r.token, nil)
	r.do("library-car-update", "PUT", "/api/v1/library-cars/"+carID, r.token, map[string]any{"model": fmt.Sprintf("Avanza %d Updated", ts)})

	po := r.do("po-create", "POST", "/api/v1/transactions/purchase-orders", r.token, map[string]any{
		"tenant_id": tenantID, "store_id": storeID, "supplier_id": supplierID,
		"category": "Ban", "status": "Draft", "items": []map[string]any{{
			"product_id": productID, "product_name": "Ban API Test", "qty": 5, "price": 500000, "total_price": 2500000,
		}},
	}, 201)
	poID := jsonString(r.get(po).Body, "id")
	poNumber := jsonString(r.get(po).Body, "number")
	r.do("po-list", "GET", "/api/v1/transactions/purchase-orders?limit=20", r.token, nil)
	r.do("po-get", "GET", "/api/v1/transactions/purchase-orders/"+poID, r.token, nil)

	receipt := r.do("receipt-create", "POST", "/api/v1/transactions/receipts", r.token, map[string]any{
		"tenant_id": tenantID, "store_id": storeID, "purchase_order_id": poID, "po_number": poNumber,
		"supplier_id": supplierID, "status": "Completed", "items": []map[string]any{{
			"product_id": productID, "name": "Ban API Test", "qty": 5, "price": 500000,
		}},
	}, 201)
	receiptID := jsonString(r.get(receipt).Body, "id")
	r.do("receipt-list", "GET", "/api/v1/transactions/receipts?limit=20", r.token, nil)
	r.do("receipt-get", "GET", "/api/v1/transactions/receipts/"+receiptID, r.token, nil)

	sellout := r.do("sellout-create", "POST", "/api/v1/transactions/sellouts", r.token, map[string]any{
		"tenant_id": tenantID, "store_id": storeID, "customer_id": customerID, "customer_name": fmt.Sprintf("API Test Customer %d", ts),
		"community_id": communityID, "payment_id": "", "status": "Siap Invoice",
		"items":    []map[string]any{{"product_id": productID, "name": "Ban API Test", "qty": 1, "price": 700000}},
		"services": []map[string]any{{"service_id": serviceID, "name": "Jasa API Test", "qty": 1, "price": 50000}},
	}, 201)
	selloutID := jsonString(r.get(sellout).Body, "id")
	r.do("sellout-list", "GET", "/api/v1/transactions/sellouts?limit=20", r.token, nil)
	r.do("sellout-get", "GET", "/api/v1/transactions/sellouts/"+selloutID, r.token, nil)

	movement := r.do("movement-create", "POST", "/api/v1/transactions/movements", r.token, map[string]any{
		"tenant_id": tenantID, "source_store_id": storeID, "destination_store_id": storeID,
		"notes": "API test movement", "items": []map[string]any{{"product_id": productID, "name": "Ban API Test", "qty": 1}},
	}, 201)
	movementID := jsonString(r.get(movement).Body, "id")
	r.do("movement-list", "GET", "/api/v1/transactions/movements?limit=20", r.token, nil)

	trade := r.do("trade-create", "POST", "/api/v1/transactions/trades", r.token, map[string]any{
		"tenant_id": tenantID, "store_id": storeID, "customer_name": fmt.Sprintf("API Test Customer %d", ts),
		"product": "Trade In API Test", "price": 1000000, "status": "Available",
	}, 201)
	tradeID := jsonString(r.get(trade).Body, "id")
	r.do("trade-list", "GET", "/api/v1/transactions/trades?limit=20", r.token, nil)
	r.do("transactions-list", "GET", "/api/v1/transactions?limit=20", r.token, nil)

	spend := r.do("daily-spend-create", "POST", "/api/v1/daily-spends", r.token, map[string]any{
		"tenant_id": tenantID, "store_id": storeID, "category_id": spendCategoryID,
		"description": "API Test Spend", "amount": 15000, "category": "Operasional", "status": "Pending",
	}, 201)
	spendID := jsonString(r.get(spend).Body, "id")
	r.do("daily-spend-list", "GET", "/api/v1/daily-spends", r.token, nil)
	r.do("daily-spend-update", "PUT", "/api/v1/daily-spends/"+spendID, r.token, map[string]any{"amount": 20000, "total": 20000})

	finance := r.do("finance-day-create", "POST", "/api/v1/finance-store-days", r.token, map[string]any{
		"tenant_id": tenantID, "store_id": storeID, "payments": 1000, "sales": 750000,
		"purchases": 2000000, "spends": 20000,
	}, 201)
	financeID := jsonString(r.get(finance).Body, "id")
	r.do("finance-day-list", "GET", "/api/v1/finance-store-days", r.token, nil)
	r.do("finance-day-get", "GET", "/api/v1/finance-store-days/"+financeID, r.token, nil)
	r.do("finance-day-update", "PUT", "/api/v1/finance-store-days/"+financeID, r.token, map[string]any{"adjustments": 50000, "remainder": -1199000})
	r.do("finance-day-close", "POST", "/api/v1/finance-store-days/"+financeID+"/close", r.token, map[string]any{"closed_by_name": "API Test Admin"})

	invoice := r.do("invoice-create", "POST", "/api/v1/invoices", r.token, map[string]any{
		"tenant_id": tenantID, "sellout_id": selloutID,
		"lines": []map[string]any{{"product_id": productID, "description": "Ban API Test", "qty": 1, "price": 700000}},
	}, 201)
	invoiceID := jsonString(r.get(invoice).Body, "id")
	r.do("invoice-list", "GET", "/api/v1/invoices", r.token, nil)
	r.do("invoice-get", "GET", "/api/v1/invoices/"+invoiceID, r.token, nil)
	r.do("invoice-update", "PUT", "/api/v1/invoices/"+invoiceID, r.token, map[string]any{"status": "Lunas", "paid_amount": 700000})

	if cfg.JWT.Secret != "" {
		manager := auth.NewManager(cfg.JWT.Secret, cfg.JWT.Issuer, cfg.JWT.AccessTokenTTL, cfg.JWT.RefreshTokenTTL)
		unlockTTL := cfg.OTP.UnlockTTL
		if unlockTTL <= 0 {
			unlockTTL = 30 * time.Minute
		}
		token, err := manager.GenerateDailyOpsUnlock(auth.Identity{
			UserID: adminID, Email: fmt.Sprint(adminBody["email"]), Name: "API Test Administrator", Role: auth.RoleAdministrator,
		}, unlockTTL)
		if err == nil {
			r.unlock = token
		}
	}
	r.skip("daily-ops-unlock-request", "POST", "/api/v1/daily-ops/unlock/request", "butuh SMTP/Redis; unlock token dibuat langsung untuk menguji CRUD")
	r.skip("daily-ops-unlock-verify", "POST", "/api/v1/daily-ops/unlock/verify", "butuh OTP email/Redis")
	if r.unlock != "" {
		r.do("daily-ops-list", "GET", "/api/v1/daily-ops/activities", r.unlock, nil)
		daily := r.do("daily-ops-create", "POST", "/api/v1/daily-ops/activities", r.unlock, map[string]any{
			"tenant_id": tenantID, "store_id": storeID, "title": "API Test Daily Ops", "subtitle": "Test", "status": "Pending",
		}, 201)
		dailyID := jsonString(r.get(daily).Body, "data", "id")
		r.do("daily-ops-update", "PUT", "/api/v1/daily-ops/activities/"+dailyID, r.unlock, map[string]any{"status": "Selesai"})
		r.do("daily-ops-delete", "DELETE", "/api/v1/daily-ops/activities/"+dailyID, r.unlock, nil)
	} else {
		r.skip("daily-ops-list", "GET", "/api/v1/daily-ops/activities", "JWT_SECRET kosong")
		r.skip("daily-ops-create", "POST", "/api/v1/daily-ops/activities", "JWT_SECRET kosong")
		r.skip("daily-ops-update", "PUT", "/api/v1/daily-ops/activities/{id}", "JWT_SECRET kosong")
		r.skip("daily-ops-delete", "DELETE", "/api/v1/daily-ops/activities/{id}", "JWT_SECRET kosong")
	}

	for _, name := range []string{"summary", "sellout", "profit", "trade-sellout", "daily-spend", "stock", "finance"} {
		r.do("report-"+name, "GET", "/api/v1/reports/"+name, r.token, nil)
	}

	r.resourceReadOnly("audit-logs")
	r.resourceReadOnly("branch-databases")
	r.skip("media-upload", "POST", "/api/v1/media/upload", "butuh file multipart dan Cloudinary eksternal")

	r.deleteTail("stock-movements")
	r.deleteTail("inventory-stocks")
	r.deleteTail("document-sequences")
	r.deleteTail("discounts")
	r.deleteTail("customers")
	r.deleteTail("customer-types")
	r.deleteTail("communities")
	r.deleteTail("suppliers")
	r.deleteTail("payments")
	r.deleteTail("services")
	r.deleteTail("spend-categories")
	r.deleteTail("product-brand-types")
	r.deleteTail("product-brands")
	r.deleteTail("product-categories")
	r.deleteTail("product-rings")
	r.deleteTail("tenants")

	r.do("product-delete", "DELETE", "/api/v1/products/"+product2ID, r.token, nil)
	r.do("product-delete-2", "DELETE", "/api/v1/products/"+productID, r.token, nil)
	r.do("library-car-delete", "DELETE", "/api/v1/library-cars/"+carID, r.token, nil)
	r.do("daily-spend-delete", "DELETE", "/api/v1/daily-spends/"+spendID, r.token, nil)
	r.do("user-delete", "DELETE", "/api/v1/users/"+userID, r.token, nil)
	r.do("role-delete", "DELETE", "/api/v1/roles/"+roleID, r.token, nil)
	r.do("store-delete", "DELETE", "/api/v1/stores/"+storeID, r.token, nil)
	r.do("movement-get-tidak-ada-route", "GET", "/api/v1/transactions/movements/"+movementID, r.token, nil, 404)
	r.do("trade-get-tidak-ada-route", "GET", "/api/v1/transactions/trades/"+tradeID, r.token, nil, 404)
	r.do("invoice-delete-tidak-ada-route", "DELETE", "/api/v1/invoices/"+invoiceID, r.token, nil, 405)
}

func (r *runner) resourceFull(name string, create, update map[string]any, readOnly bool) string {
	r.do(name+"-list", "GET", "/api/v1/"+name+"?limit=20", r.token, nil)
	created := r.do(name+"-create", "POST", "/api/v1/"+name, r.token, create, 201)
	id := jsonString(r.get(created).Body, "data", "id")
	if id == "" {
		return ""
	}
	r.do(name+"-get", "GET", "/api/v1/"+name+"/"+id, r.token, nil)
	r.do(name+"-update", "PUT", "/api/v1/"+name+"/"+id, r.token, update)
	r.resourceTail(name, id, nil, readOnly)
	return id
}

func (r *runner) resourceTail(name, id string, update map[string]any, readOnly bool) {
	if name == "tenants" {
		r.do(name+"-list", "GET", "/api/v1/"+name+"?limit=20", r.token, nil)
		r.do(name+"-get", "GET", "/api/v1/"+name+"/"+id, r.token, nil)
		if update != nil {
			r.do(name+"-update", "PUT", "/api/v1/"+name+"/"+id, r.token, update)
		}
		return
	}
	if update != nil {
		r.do(name+"-list", "GET", "/api/v1/"+name+"?limit=20", r.token, nil)
		r.do(name+"-get", "GET", "/api/v1/"+name+"/"+id, r.token, nil)
		r.do(name+"-update", "PUT", "/api/v1/"+name+"/"+id, r.token, update)
	}
}

func (r *runner) resourceReadOnly(name string) {
	list := r.do(name+"-list", "GET", "/api/v1/"+name+"?limit=20", r.token, nil)
	id := firstArrayID(r.get(list).Body)
	r.do(name+"-create", "POST", "/api/v1/"+name, r.token, map[string]any{}, 405)
	if id != "" {
		r.do(name+"-get", "GET", "/api/v1/"+name+"/"+id, r.token, nil)
		r.do(name+"-update", "PUT", "/api/v1/"+name+"/"+id, r.token, map[string]any{}, 405)
		r.do(name+"-delete", "DELETE", "/api/v1/"+name+"/"+id, r.token, nil, 405)
	}
}

func (r *runner) deleteTail(name string) {
	idx := -1
	for i := len(r.items) - 1; i >= 0; i-- {
		if r.items[i].Name == name+"-create" && r.items[i].Status >= 200 && r.items[i].Status < 300 {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	id := jsonString(r.items[idx].Body, "data", "id")
	if id == "" {
		return
	}
	r.do(name+"-delete", "DELETE", "/api/v1/"+name+"/"+id, r.token, nil)
}

func jsonString(raw []byte, path ...string) string {
	if len(raw) == 0 {
		return ""
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return ""
	}
	for _, key := range path {
		obj, ok := value.(map[string]any)
		if !ok {
			return ""
		}
		value = obj[key]
	}
	if text, ok := value.(string); ok {
		return text
	}
	return ""
}

func firstArrayID(raw []byte) string {
	var payload struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return ""
	}
	if len(payload.Data) == 0 {
		return ""
	}
	return payload.Data[0].ID
}

func (r *runner) writeReports(root, schema, port string) {
	passed, failed, skipped := 0, 0, 0
	var total time.Duration
	for _, item := range r.items {
		if item.Skipped {
			skipped++
			continue
		}
		if item.Err != "" {
			failed++
			continue
		}
		ok := false
		if len(item.Expected) > 0 {
			for _, want := range item.Expected {
				if item.Status == want {
					ok = true
					break
				}
			}
		} else {
			ok = item.Status >= 200 && item.Status < 300
		}
		if ok {
			passed++
		} else {
			failed++
		}
		total += item.Duration
	}
	avg := time.Duration(0)
	measured := passed + failed
	if measured > 0 {
		avg = total / time.Duration(measured)
	}
	now := time.Now().Format("2006-01-02 15:04:05")

	var md strings.Builder
	md.WriteString("# API Endpoint Test Report\n\n")
	fmt.Fprintf(&md, "- Waktu: %s\n- Base URL: `http://127.0.0.1:%s`\n- Schema sementara: `%s`\n", now, port, schema)
	fmt.Fprintf(&md, "- Total request: %d\n- Lulus: %d\n- Gagal: %d\n- Dilewati: %d\n- Rata-rata respons: %s\n\n", len(r.items), passed, failed, skipped, avg.Round(time.Millisecond))
	md.WriteString("Semua request berjalan di schema sementara. Schema dihapus otomatis setelah test, sehingga data aplikasi utama tidak berubah.\n\n")
	md.WriteString("| No | Method | Endpoint | Status | Waktu | Hasil | Respons (ringkas) |\n")
	md.WriteString("|---:|---|---|---:|---:|---|---|\n")
	for _, item := range r.items {
		status := "-"
		if item.Skipped {
			status = "SKIP"
		} else if item.Status > 0 {
			status = fmt.Sprint(item.Status)
		}
		elapsed := "-"
		if item.Duration > 0 {
			elapsed = item.Duration.Round(time.Millisecond).String()
		}
		outcome := "PASS"
		if item.Skipped {
			outcome = "SKIP"
		} else if item.Err != "" {
			outcome = "ERROR"
		} else {
			ok := false
			if len(item.Expected) > 0 {
				for _, want := range item.Expected {
					if item.Status == want {
						ok = true
					}
				}
			} else {
				ok = item.Status >= 200 && item.Status < 300
			}
			if !ok {
				outcome = "FAIL"
			}
		}
		preview := item.Note
		if preview == "" {
			preview = responsePreview(item.Body)
		}
		fmt.Fprintf(&md, "| %d | %s | `%s` | %s | %s | %s | %s |\n", item.No, item.Method, item.Path, status, elapsed, outcome, preview)
	}
	if failed > 0 {
		md.WriteString("\n## Endpoint Gagal\n\n")
		for _, item := range r.items {
			if item.Skipped {
				continue
			}
			ok := false
			if item.Err != "" {
				ok = false
			} else if len(item.Expected) > 0 {
				for _, want := range item.Expected {
					if item.Status == want {
						ok = true
					}
				}
			} else {
				ok = item.Status >= 200 && item.Status < 300
			}
			if !ok {
				fmt.Fprintf(&md, "- `%s %s` -> %d: %s\n", item.Method, item.Path, item.Status, responsePreview(item.Body))
			}
		}
	}

	reportPath := filepath.Join(root, "api-test-report.md")
	if err := os.WriteFile(reportPath, []byte(md.String()), 0o644); err != nil {
		fmt.Println("gagal menulis report:", err)
	}

	var details strings.Builder
	details.WriteString("# Detail Respons API Test\n\n")
	for _, item := range r.items {
		fmt.Fprintf(&details, "## %d. %s %s\n\n", item.No, item.Method, item.Path)
		if item.Skipped {
			fmt.Fprintf(&details, "SKIP: %s\n\n", item.Note)
			continue
		}
		fmt.Fprintf(&details, "- Status: %d\n- Waktu: %s\n- Name: %s\n\n", item.Status, item.Duration.Round(time.Millisecond), item.Name)
		if item.Err != "" {
			fmt.Fprintf(&details, "Error: %s\n\n", item.Err)
			continue
		}
		pretty := item.Body
		var buf bytes.Buffer
		if json.Indent(&buf, item.Body, "", "  ") == nil {
			pretty = buf.Bytes()
		}
		details.WriteString("```json\n")
		details.Write(pretty)
		details.WriteString("\n```\n\n")
	}
	_ = os.WriteFile(filepath.Join(root, "api-test-details.md"), []byte(details.String()), 0o644)

	records := make([]jsonRecord, 0, len(r.items))
	for _, item := range r.items {
		record := jsonRecord{
			No: item.No, Name: item.Name, Method: item.Method, Path: item.Path,
			Status: item.Status, Ms: float64(item.Duration.Microseconds()) / 1000,
			Expected: item.Expected, Skipped: item.Skipped, Note: item.Note, Error: item.Err,
		}
		if json.Valid(item.Body) && len(item.Body) > 0 {
			record.Response = json.RawMessage(item.Body)
		}
		records = append(records, record)
	}
	raw, _ := json.MarshalIndent(records, "", "  ")
	_ = os.WriteFile(filepath.Join(root, "api-test-responses.json"), raw, 0o644)
	fmt.Printf("Report: %s\nDetail: %s\nJSON: %s\nSchema: %s\n", reportPath, filepath.Join(root, "api-test-details.md"), filepath.Join(root, "api-test-responses.json"), schema)
}

func responsePreview(raw []byte) string {
	if len(raw) == 0 {
		return "-"
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, raw); err != nil {
		compact.Write(raw)
	}
	text := strings.ReplaceAll(compact.String(), "|", "\\|")
	text = strings.ReplaceAll(text, "\n", " ")
	text = strings.ReplaceAll(text, "`", "'")
	runes := []rune(text)
	if len(runes) > 280 {
		text = string(runes[:277]) + "..."
	}
	return "`" + text + "`"
}

func must(err error, extra ...bool) {
	if err != nil && err.Error() != "" {
		panic(err)
	}
	for _, ok := range extra {
		if !ok {
			panic("kondisi wajib tidak terpenuhi")
		}
	}
}

func init() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	_ = ctx
	_ = ctxKey("")
}
