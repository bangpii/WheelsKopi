package api

import (
	"reflect"
	"testing"
)

func TestSplitByPos(t *testing.T) {
	items := []transferItem{{Qty: 2, Price: 100}, {Qty: 1, Price: 300}}
	pos := []string{"ban", "velg"}
	for _, c := range []struct {
		before, amount float64
		want           []posAmount
	}{
		{0, 150, []posAmount{{"ban", 150}}},
		{150, 200, []posAmount{{"ban", 50}, {"velg", 150}}},
		{350, 150, []posAmount{{"velg", 150}}},
	} {
		if got := splitByPos(items, pos, c.before, c.amount); !reflect.DeepEqual(got, c.want) {
			t.Errorf("before %v amount %v: got %v, want %v", c.before, c.amount, got, c.want)
		}
	}
}
