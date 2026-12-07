package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"strconv"
	"sync"
	"time"
)

type endpoint struct {
	method string
	path   string
	body   any
	token  string // kalau butuh Bearer token
}

type result struct {
	nameIdx  int
	name     string
	durs     []time.Duration
	statuses map[int]int
	errCount int
	statusMu sync.Mutex
}

func bench(nameIdx int, name string, client *http.Client, baseURL string, ep endpoint, n int) result {
	r := result{nameIdx: nameIdx, name: name, statuses: make(map[int]int)}
	durs := make([]time.Duration, n)

	var wg sync.WaitGroup

	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()

			var bodyReader io.Reader
			if ep.body != nil {
				b, _ := json.Marshal(ep.body)
				bodyReader = bytes.NewReader(b)
			}

			req, _ := http.NewRequest(ep.method, baseURL+ep.path, bodyReader)
			if ep.token != "" {
				req.Header.Set("Authorization", "Bearer "+ep.token)
			}
			req.Header.Set("Content-Type", "application/json")

			start := time.Now()
			resp, err := client.Do(req)
			dur := time.Since(start)

			if err != nil {
				r.statusMu.Lock()
				r.errCount++
				r.statusMu.Unlock()
				durs[idx] = dur
				return
			}
			defer resp.Body.Close()
			io.Copy(io.Discard, resp.Body)

			r.statusMu.Lock()
			r.statuses[resp.StatusCode]++
			r.statusMu.Unlock()
			durs[idx] = dur
		}(i)
	}
	wg.Wait()

	r.durs = durs
	return r
}

func stats(durs []time.Duration) (min, avg, p95, max time.Duration) {
	sorted := make([]time.Duration, len(durs))
	copy(sorted, durs)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })

	var sum time.Duration
	for _, d := range sorted {
		sum += d
	}
	avg = sum / time.Duration(len(sorted))

	min = sorted[0]
	max = sorted[len(sorted)-1]
	p95 = sorted[int(float64(len(sorted))*0.95)]

	return
}

func main() {
	baseURL := "http://localhost:8088"
	n := 100 // jumlah request per endpoint
	if raw := os.Getenv("LOADTEST_N"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			n = parsed
		}
	}
	client := &http.Client{Timeout: 30 * time.Second}

	loginBody := map[string]string{
		"email":    "baihaqiearrafi6@gmail.com",
		"password": "Test123!",
	}
	accessToken := login(client, baseURL, loginBody)
	if accessToken == "" {
		fmt.Println("login gagal: periksa email/password atau apakah server berjalan")
	}

	// Daftar endpoint yang mau diuji. Semua endpoint GET di bawah memakai
	// access token yang sama supaya load test mencakup seluruh modul read API.
	protectedGets := []string{
		"/api/v1/auth/me",
		"/api/v1/stores",
		"/api/v1/users?limit=20",
		"/api/v1/roles",
		"/api/v1/permissions",
		"/api/v1/products",
		"/api/v1/library-cars",
		"/api/v1/transactions?limit=20",
		"/api/v1/transactions/purchase-orders?limit=20",
		"/api/v1/transactions/receipts?limit=20",
		"/api/v1/transactions/sellouts?limit=20",
		"/api/v1/transactions/movements?limit=20",
		"/api/v1/transactions/trades?limit=20",
		"/api/v1/daily-spends",
		"/api/v1/finance-store-days",
		"/api/v1/invoices",
		"/api/v1/tenants",
		"/api/v1/suppliers",
		"/api/v1/payments",
		"/api/v1/services",
		"/api/v1/communities",
		"/api/v1/customer-types",
		"/api/v1/customers",
		"/api/v1/discounts",
		"/api/v1/spend-categories",
		"/api/v1/product-categories",
		"/api/v1/product-brands",
		"/api/v1/product-brand-types",
		"/api/v1/product-rings",
		"/api/v1/inventory-stocks",
		"/api/v1/stock-movements",
		"/api/v1/audit-logs",
		"/api/v1/document-sequences",
		"/api/v1/branch-databases",
		"/api/v1/reports/summary",
		"/api/v1/reports/sellout",
		"/api/v1/reports/profit",
		"/api/v1/reports/trade-sellout",
		"/api/v1/reports/daily-spend",
		"/api/v1/reports/stock",
		"/api/v1/reports/finance",
	}

	endpoints := []endpoint{
		{"GET", "/health", nil, ""},
		{"GET", "/api/v1/auth/setup-status", nil, ""},
		{"POST", "/api/v1/auth/login", loginBody, ""},
	}
	for _, path := range protectedGets {
		endpoints = append(endpoints, endpoint{"GET", path, nil, accessToken})
	}

	results := make([]result, len(endpoints))
	resultCh := make(chan result, len(endpoints))

	var wg sync.WaitGroup
	for i, ep := range endpoints {
		wg.Add(1)
		go func(idx int, e endpoint) {
			defer wg.Done()
			resultCh <- bench(i, e.name(), client, baseURL, e, n)
		}(i, ep)
	}
	wg.Wait()
	close(resultCh)

	for r := range resultCh {
		results[r.nameIdx] = r
	}

	sort.Slice(results, func(i, j int) bool { return results[i].nameIdx < results[j].nameIdx })

	// Tampilkan tabel
	fmt.Println("==================================================================================")
	fmt.Printf("  LOAD TEST BACKEND — %d request per endpoint\n", n)
	fmt.Println("==================================================================================")
	fmt.Printf("  %-45s | %-8s | %-10s | %-10s | %-10s | %-10s\n",
		"Endpoint", "Status", "Min", "Avg", "P95", "Max")
	fmt.Println("----------------------------------------------------------------------------------")

	for i, r := range results {
		ep := endpoints[i]
		min, avg, p95, max := stats(r.durs)

		// Status paling sering muncul
		topStatus := 0
		topCount := 0
		for status, count := range r.statuses {
			if count > topCount {
				topStatus = status
				topCount = count
			}
		}

		statusOK := "❌"
		if topStatus == 200 {
			statusOK = "✅"
		}

		errStr := ""
		if r.errCount > 0 {
			errStr = fmt.Sprintf(" (%d error)", r.errCount)
		}

		fmt.Printf("  %-45s | %-8s%s | %-10s | %-10s | %-10s | %-10s\n",
			ep.method+" "+ep.path,
			fmt.Sprintf("%s %d", statusOK, topStatus),
			errStr,
			min.Truncate(time.Millisecond),
			avg.Truncate(time.Millisecond),
			p95.Truncate(time.Millisecond),
			max.Truncate(time.Millisecond),
		)
	}

	fmt.Println("==================================================================================")
}

func login(client *http.Client, baseURL string, body map[string]string) string {
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequest(http.MethodPost, baseURL+"/api/v1/auth/login", bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var payload struct {
		AccessToken string `json:"accessToken"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&payload)
	return payload.AccessToken
}

func (e endpoint) name() string {
	return e.method + " " + e.path
}
