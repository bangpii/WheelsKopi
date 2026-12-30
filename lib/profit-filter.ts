// Filter yang dipakai bersama Report Profit dan Analytics & Profit,
// supaya kedua halaman selalu menampilkan periode dan toko yang sama.
import { create } from "zustand";

export interface ProfitFilter {
  year: string;
  month: string;
  /** Rentang tanggal; bila diisi, Tahun dan Bulan diabaikan. */
  from: string;
  to: string;
  store: string;
}

export const ALL_PERIOD = { year: "Semua", month: "Semua", from: "", to: "" };

export const useProfitFilter = create<ProfitFilter & { set: (patch: Partial<ProfitFilter>) => void }>((set) => ({
  ...ALL_PERIOD,
  store: "Semua Toko",
  set: (patch) => set(patch),
}));

export function inProfitPeriod(filter: ProfitFilter, value: string): boolean {
  const date = value.slice(0, 10);
  if (filter.from || filter.to) return (!filter.from || date >= filter.from) && (!filter.to || date <= filter.to);
  return (
    (filter.year === "Semua" || date.slice(0, 4) === filter.year) &&
    (filter.month === "Semua" || date.slice(5, 7) === filter.month)
  );
}
