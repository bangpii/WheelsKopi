package api

// Aturan jasa:
//   - Spooring dan Spooring Balancing: ada mekanik dan bonus (rekap bulanan).
//   - Jasa lain ("jasa random"): tanpa nama karyawan. 30% untuk Kepala Toko,
//     70% omset toko (rekap mingguan, dibayar hari Sabtu).

import (
	"regexp"
	"strings"
)

const kepalaTokoCategory = "Jasa Kepala Toko"

var spooringName = regexp.MustCompile(`(?i)spoo?ring`)

func isSpooring(name string) bool { return spooringName.MatchString(name) }

// defaultMechanicBonus dipakai bila bonus di master Service masih kosong.
func defaultMechanicBonus(name string) float64 {
	switch {
	case !isSpooring(name):
		return 0
	case strings.Contains(strings.ToLower(name), "balanc"):
		return 15000
	default:
		return 7000
	}
}
