"use client";

import { rupiah } from "@/lib/dashboard-data";
import type { DailySpendItemRecord, SelloutRecord } from "@/lib/transaction-data";

export type OtbcKey = "all" | "O" | "T" | "B" | "C";

export const otbcOptions: { value: OtbcKey; label: string }[] = [
  { value: "all", label: "Semua Data (tanpa filter OTBC)" },
  { value: "O", label: "O = Omset" },
  { value: "T", label: "T = Transfer" },
  { value: "B", label: "B = Biaya" },
  { value: "C", label: "C = Cash" },
];

export function debitOf(row: SelloutRecord): number {
  return row.debitAmount ?? (row.paymentKind === "debit" || row.paymentKind === "tf" ? row.total : 0);
}

export function kreditOf(row: SelloutRecord): number {
  return row.kreditAmount ?? (row.paymentKind === "kredit" || row.paymentKind === "cash" ? row.total : 0);
}

export function OtbcCards({
  sellouts,
  spends,
  active,
  onSelect,
}: {
  sellouts: SelloutRecord[];
  spends: DailySpendItemRecord[];
  active: OtbcKey;
  onSelect: (key: OtbcKey) => void;
}) {
  const transfers = sellouts.filter((row) => debitOf(row) > 0);
  const cash = sellouts.filter((row) => kreditOf(row) > 0);
  const cards = [
    { key: "O" as const, title: "O · Omset", value: sellouts.reduce((s, r) => s + r.total, 0), note: `${sellouts.length} sellout` },
    { key: "T" as const, title: "T · Transfer", value: transfers.reduce((s, r) => s + debitOf(r), 0), note: `${transfers.length} transaksi` },
    { key: "B" as const, title: "B · Biaya", value: spends.reduce((s, r) => s + r.total, 0), note: `${spends.length} pengeluaran` },
    { key: "C" as const, title: "C · Cash", value: cash.reduce((s, r) => s + kreditOf(r), 0), note: `${cash.length} transaksi` },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => (
        <button
          key={card.key}
          type="button"
          onClick={() => onSelect(active === card.key ? "all" : card.key)}
          aria-pressed={active === card.key}
          className={`surface p-5 text-left ${active === card.key ? "ring-2 ring-primary" : ""}`}
        >
          <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">{card.title}</p>
          <p className="font-display mt-1 text-xl font-semibold tabular-nums">{rupiah.format(card.value)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{card.note}</p>
        </button>
      ))}
    </div>
  );
}

/** Rincian Biaya, diambil dari Daily Spend. */
export function BiayaTable({ spends }: { spends: DailySpendItemRecord[] }) {
  const cell = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";
  const head = "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px]">
        <thead className="bg-muted/50">
          <tr>
            <th className={head}>Tanggal</th>
            <th className={head}>Cabang</th>
            <th className={head}>Keterangan</th>
            <th className={head}>Kategori</th>
            <th className={`${head} text-right`}>Total</th>
          </tr>
        </thead>
        <tbody>
          {spends.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-4 py-14 text-center text-sm text-muted-foreground">
                Belum ada biaya di Daily Spend untuk tanggal ini.
              </td>
            </tr>
          ) : (
            spends.map((row) => (
              <tr key={row.id}>
                <td className={cell}>{row.date}</td>
                <td className={cell}>{row.store || "-"}</td>
                <td className={`${cell} font-medium`}>{row.description}</td>
                <td className={cell}>{row.category || "-"}</td>
                <td className={`${cell} text-right font-mono font-semibold`}>{rupiah.format(row.total)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
