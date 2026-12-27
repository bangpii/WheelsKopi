package api

import (
	"net/http"
	"testing"
)

func TestSortedForbidden(t *testing.T) {
	cases := []struct {
		division, resource, method, category, previous string
		want                                           bool
	}{
		{"backoffice", "/products", http.MethodPost, "Sorted", "", true},
		{"backoffice", "/products", http.MethodPost, "Ban", "", false},
		{"backoffice", poPath, http.MethodPost, "Sorted", "", true},
		{"backoffice", poPath, http.MethodPut, "Sorted", "Sorted", false},
		{"backoffice", poPath, http.MethodPut, "Sorted", "Ban", true},
		{"penjualan", "/products", http.MethodPost, "Ban", "", false},
		{"penjualan", poPath, http.MethodPost, "Sorted", "", false},
		{"penjualan", poPath, http.MethodPut, "Sorted", "Sorted", false},
		{"penjualan", poPath, http.MethodPost, "Ban", "", true},
		{"penjualan", receiptPath, http.MethodDelete, "", "Others", true},
		{"penjualan", receiptPath, http.MethodPut, "Sorted", "Sorted", false},
	}
	for _, c := range cases {
		if got := sortedForbidden(c.division, c.resource, c.method, c.category, c.previous); got != c.want {
			t.Errorf("%+v: got %v", c, got)
		}
	}
}
