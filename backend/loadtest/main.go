package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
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
	nameIdx int
	name    string
	durs    []time.Duration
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
	client := &http.Client{Timeout: 30 * time.Second}

	// Daftar endpoint yang mau diuji
	endpoints := []endpoint{
		{"GET", "/health", nil, ""},
		{"GET", "/api/v1/auth/setup-status", nil, ""},
		{"POST", "/api/v1/auth/login", map[string]string{
			"email":    "baihaqiearrafi6@gmail.com",
			"password": "Test123!",
		}, ""},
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

func (e endpoint) name() string {
	return e.method + " " + e.path
}
