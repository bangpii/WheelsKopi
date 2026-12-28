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

func TestCategoryAllowed(t *testing.T) {
	keys := map[string]bool{"purchase-order-ban_kelola": true, "distribusi-others_kelola": true}
	cases := []struct {
		resource, method, category string
		want                       bool
	}{
		{poPath, http.MethodPost, "Ban", true},
		{receiptPath, http.MethodPost, "Ban", true},
		{poPath, http.MethodPost, "Sorted", false},
		{poPath, http.MethodPost, "Others", false},
		{poPath, http.MethodPut, "Others", true},
		{"/products", http.MethodPost, "Others", true},
		{"/products", http.MethodDelete, "Sorted", false},
		{poPath, http.MethodDelete, "", true},
	}
	for _, c := range cases {
		if got := categoryAllowed(keys, c.resource, c.method, c.category); got != c.want {
			t.Errorf("%+v: got %v", c, got)
		}
	}
}
