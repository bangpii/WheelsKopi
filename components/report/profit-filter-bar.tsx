"use client";

import { ALL_PERIOD, useProfitFilter } from "@/lib/profit-filter";
import { useData } from "@/lib/context/data-context";
import { todayInputDate } from "@/lib/transaction-data";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

const chip = (active: boolean) =>
  `rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors ${
    active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60"
  }`;

export function ProfitFilterBar({ updatedAt, onChange }: { updatedAt: Date | null; onChange?: () => void }) {
  const { year, month, from, to, store, set } = useProfitFilter();
  const { sellouts } = useData();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const today = todayInputDate();
  const years = Array.from(new Set([today.slice(0, 4), year, ...sellouts.map((s) => (s.dateISO ?? s.date).slice(0, 4))]))
    .filter((y) => y && y !== "Semua").sort().reverse();
  const apply = (patch: Parameters<typeof set>[0]) => { set(patch); onChange?.(); };

  const presets = [
    ["Hari Ini", { ...ALL_PERIOD, from: today, to: today }],
    ["Bulan Ini", { ...ALL_PERIOD, year: today.slice(0, 4), month: today.slice(5, 7) }],
    ["Tahun Ini", { ...ALL_PERIOD, year: today.slice(0, 4) }],
    ["Semua", ALL_PERIOD],
  ] as const;

  return (
    <div className="surface space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {presets.map(([label, value]) => {
          const active = year === value.year && month === value.month && from === value.from && to === value.to;
          return (
            <button key={label} type="button" aria-pressed={active} onClick={() => apply(value)} className={chip(active)}>{label}</button>
          );
        })}
        {showBranchFilter && (
          <select value={store} onChange={(e) => apply({ store: e.target.value })} className="field-select w-full sm:ml-auto sm:w-56" aria-label="Toko">
            <option value="Semua Toko">Semua Cabang</option>
            {branchOptions.map((s) => (<option key={s} value={s}>{s}</option>))}
          </select>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={year} onChange={(e) => apply({ year: e.target.value, from: "", to: "" })} className="field-select w-full sm:w-40" aria-label="Tahun">
          <option value="Semua">Semua Tahun</option>
          {years.map((y) => (<option key={y} value={y}>{y}</option>))}
        </select>
        <select value={month} onChange={(e) => apply({ month: e.target.value, from: "", to: "" })} className="field-select w-full sm:w-40" aria-label="Bulan">
          <option value="Semua">Semua Bulan</option>
          {MONTHS.map((label, i) => (<option key={label} value={String(i + 1).padStart(2, "0")}>{label}</option>))}
        </select>
        <span className="text-xs text-muted-foreground">atau tanggal</span>
        <input type="date" value={from} onChange={(e) => apply({ ...ALL_PERIOD, from: e.target.value, to })} className="field-select w-full sm:w-44" aria-label="Dari tanggal" />
        <input type="date" value={to} onChange={(e) => apply({ ...ALL_PERIOD, from, to: e.target.value })} className="field-select w-full sm:w-44" aria-label="Sampai tanggal" />
        {updatedAt && (
          <span className="text-xs text-muted-foreground sm:ml-auto" role="status">
            Data per {updatedAt.toLocaleTimeString("id-ID")}
          </span>
        )}
      </div>
    </div>
  );
}
