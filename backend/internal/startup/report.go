package startup

import (
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Status adalah kondisi sebuah layanan/tool saat start.
type Status int

const (
	OK Status = iota
	Warn
	Off
)

// Item adalah satu baris pada tabel status.
type Item struct {
	Tool   string
	Status Status
	Detail string
}

func (s Status) label() string {
	switch s {
	case OK:
		return "✓ OK"
	case Warn:
		return "! WARN"
	default:
		return "✗ OFF"
	}
}

func (s Status) paint(text string) string {
	switch s {
	case OK:
		return "\x1b[32m" + text + "\x1b[0m"
	case Warn:
		return "\x1b[33m" + text + "\x1b[0m"
	default:
		return "\x1b[31m" + text + "\x1b[0m"
	}
}

// Print mencetak banner "backend ready" berbentuk tabel ke stdout.
func Print(title string, items []Item) {
	fmt.Print(Render(title, items))
}

// Render menghasilkan string banner tabel dengan border Unicode.
func Render(title string, items []Item) string {
	headers := []string{"No", "Tool", "Status", "Keterangan"}

	rows := make([][]string, 0, len(items)+1)
	rows = append(rows, headers)

	for index, item := range items {
		rows = append(rows, []string{
			strconv.Itoa(index + 1),
			item.Tool,
			item.Status.label(),
			item.Detail,
		})
	}

	widths := make([]int, len(headers))

	for _, row := range rows {
		for col, cell := range row {
			if w := utf8.RuneCountInString(cell); w > widths[col] {
				widths[col] = w
			}
		}
	}

	if widths[0] < 2 {
		widths[0] = 2
	}

	var b strings.Builder
	b.WriteString("\n")
	b.WriteString("  \x1b[1m\x1b[32m" + title + "\x1b[0m\n")
	b.WriteString(border("┌", "┬", "┐", "─", widths) + "\n")
	b.WriteString(rowLine(headers, widths, -1, OK) + "\n")
	b.WriteString(border("├", "┼", "┤", "─", widths) + "\n")

	for index, item := range items {
		cells := []string{
			strconv.Itoa(index + 1),
			item.Tool,
			item.Status.label(),
			item.Detail,
		}

		b.WriteString(rowLine(cells, widths, 2, item.Status) + "\n")
	}

	b.WriteString(border("└", "┴", "┘", "─", widths) + "\n")

	return b.String()
}

func border(left, middle, right, fill string, widths []int) string {
	segments := make([]string, len(widths))

	for index, width := range widths {
		segments[index] = strings.Repeat(fill, width+2)
	}

	return left + strings.Join(segments, middle) + right
}

func rowLine(cells []string, widths []int, statusColumn int, status Status) string {
	parts := make([]string, len(cells))

	for index, cell := range cells {
		padding := widths[index] - utf8.RuneCountInString(cell)

		if padding < 0 {
			padding = 0
		}

		padded := cell + strings.Repeat(" ", padding)

		if index == statusColumn {
			padded = status.paint(padded)
		}

		parts[index] = " " + padded + " "
	}

	return "│" + strings.Join(parts, "│") + "│"
}
