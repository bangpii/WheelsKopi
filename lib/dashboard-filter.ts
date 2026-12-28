import type { Transaction } from "@/lib/dashboard-data";
import { parseDisplayDate } from "@/lib/display-date";

export function filterTransactions(
  transactions: Transaction[],
  startDate?: string,
  endDate?: string,
): Transaction[] {
  if (!startDate && !endDate) return transactions;

  // Dibandingkan sebagai teks YYYY-MM-DD agar tidak bergeser karena zona waktu.
  return transactions.filter((trx) => {
    const date = parseDisplayDate(trx.tanggal || trx.date || trx.createdAt);

    if (!date) return false;
    if (startDate && date < startDate) return false;
    if (endDate && date > endDate) return false;

    return true;
  });
}

export function customerNameOf(trx: Transaction): string {
  return trx.customer || "Pelanggan Umum";
}

export function countUniqueCustomers(transactions: Transaction[]): number {
  return new Set(transactions.map(customerNameOf)).size;
}

export function unitsOf(trx: Transaction): number {
  if (trx.lines) {
    return trx.lines.reduce((sum, line) => sum + line.qty, 0);
  }

  return trx.items || 0;
}
