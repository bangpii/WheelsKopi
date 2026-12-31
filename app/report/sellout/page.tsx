"use client";

import { useState, useSyncExternalStore } from "react";
import { AppShell } from "@/components/app-shell";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { useReportData } from "@/lib/use-report-data";
import { useCanSeeHargaAsli } from "@/lib/use-division";
import { rupiah } from "@/lib/dashboard-data";
import { displayDate, todayInputDate } from "@/lib/transaction-data";
import { useData } from "@/lib/context/data-context";
import { buildTradeLines } from "@/lib/trade-lines";
import { buildSelloutLines, type SelloutGroup, type SelloutLine } from "@/lib/sellout-lines";
import { accountGroups, accountLabel, usePosSettings } from "@/lib/pos";
import { TablePagination, paginateRows } from "@/components/table-pagination";

const thClass =
  "whitespace-nowrap px-4 py-3.5 text-left text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase";

const tdClass = "whitespace-nowrap px-4 py-3.5 text-sm";

const PAGE_SIZE = 20;
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const MODES = [["hari", "Per Hari"], ["bulan", "Per Bulan"], ["rentang", "Rentang Bulan"], ["tahun", "Per Tahun"]] as const;
const GROUPS = ["Semua", "Ban", "Other Velg", "Other Non Velg", "Sorted"] as const;

type Mode = (typeof MODES)[number][0];
type Group = "Semua" | SelloutGroup;

// Tanggal hari ini, ikut berganti sendiri saat lewat tengah malam.
const subscribeToday = (notify: () => void) => {
  const timer = setInterval(notify, 30_000);
  return () => clearInterval(timer);
};

const shiftDay = (iso: string, amount: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + amount));
  return date.toISOString().slice(0, 10);
};

const sumOf = (list: SelloutLine[]) =>
  list.reduce((acc, l) => ({ qty: acc.qty + l.qty, total: acc.total + l.total }), { qty: 0, total: 0 });

const priceCell = (line: SelloutLine, key: "hargaAsli" | "hargaJual") => {
  if (!line.distribusi) return line.id.startsWith("tt-") ? "-" : "Jasa Toko";
  return line.distribusi[key] ? rupiah.format(line.distribusi[key]) : "-";
};

const chipClass = (active: boolean) =>
  `rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${
    active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60"
  }`;

export default function ReportSelloutPage() {
  const { sellouts, products, loadError } = useReportData();
  const branchOptions = useBranchOptions();
  const { trades } = useData();
  const showBranchFilter = useShowBranchFilter();
  const showHargaAsli = useCanSeeHargaAsli();
  usePosSettings();
  const today = useSyncExternalStore(subscribeToday, todayInputDate, () => "");

  const [mode, setMode] = useState<Mode>("hari");
  // null = selalu ikut hari / bulan / tahun berjalan.
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [pickedYear, setPickedYear] = useState<string | null>(null);
  // Format "YYYY-MM"; null = Januari tahun ini sampai bulan ini.
  const [pickedFrom, setPickedFrom] = useState<string | null>(null);
  const [pickedTo, setPickedTo] = useState<string | null>(null);
  const [store, setStore] = useState("Semua Toko");
  const [group, setGroup] = useState<Group>("Semua");
  const [sub, setSub] = useState("Semua");
  const [page, setPage] = useState(1);

  const day = pickedDay ?? today;
  const year = pickedYear ?? today.slice(0, 4);
  const month = pickedMonth ?? today.slice(5, 7);
  const prefix = mode === "hari" ? day : mode === "bulan" ? `${year}-${month}` : year;
  const from = pickedFrom ?? (today ? `${today.slice(0, 4)}-01` : "");
  const to = pickedTo ?? today.slice(0, 7);
  // Urutan terbalik tetap dibaca sebagai rentang yang sama.
  const [start, end] = from <= to ? [from, to] : [to, from];
  const inPeriod = (date: string) =>
    mode === "rentang" ? date.slice(0, 7) >= start && date.slice(0, 7) <= end : date.startsWith(prefix);

  const inStore = <T extends { store: string }>(list: T[]) =>
    store === "Semua Toko" ? list : list.filter((row) => row.store === store);
  const allLines = [
    ...buildSelloutLines(inStore(sellouts), products),
    ...buildTradeLines(inStore(trades), products),
  ];
  const periodLines = today
    ? allLines.filter((l) => inPeriod(l.date)).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
    : [];
  const groupLines = group === "Semua" ? periodLines : periodLines.filter((l) => l.group === group);

  // Sub menu Non Velg: Per, Shock, dan kategori lain yang dibuat di data barang.
  const otherSubs = Array.from(new Set([
    ...products
      .filter((p) => p.kategori === "Others" && (p.subKategori ?? "").trim().toLowerCase() !== "velg")
      .map((p) => p.subKategori || "Lain-lain"),
    ...allLines.filter((l) => l.group === "Other Non Velg").map((l) => l.sub),
  ])).sort((a, b) => a.localeCompare(b));

  const lines = group === "Other Non Velg" && sub !== "Semua" ? groupLines.filter((l) => l.sub === sub) : groupLines;
  // Uang tiap kategori tersimpan di rekening mana, sesuai pengaturan toko transaksinya.
  const accounts = accountGroups(Array.from(new Set(lines.map((l) => l.store))))
    .map(({ label }) => {
      const own = lines.filter((l) => accountLabel(l.account, l.store) === label);
      return {
        label,
        count: own.length,
        total: sumOf(own).total,
        tf: sumOf(own.filter((l) => l.method === "TF")).total,
        cash: sumOf(own.filter((l) => l.method === "Cash")).total,
      };
    })
    .filter((row) => row.count > 0);
  const total = sumOf(lines);
  const showAdjustment = lines.some((l) => l.adjustment !== 0);
  const { page: currentPage, rows } = paginateRows(lines, page, PAGE_SIZE);

  const years = Array.from(new Set([...allLines.map((l) => l.date.slice(0, 4)), today.slice(0, 4)]))
    .filter(Boolean).sort().reverse();
  const lastSaleDate = allLines.reduce((last, l) => (l.date > last ? l.date : last), "");

  const monthLabel = (value: string) => `${MONTHS[Number(value.slice(5, 7)) - 1] ?? ""} ${value.slice(0, 4)}`;
  const periodLabel = mode === "hari"
    ? `${displayDate(day)}${day === today ? " (hari ini)" : ""}`
    : mode === "rentang" ? `${monthLabel(start)} - ${monthLabel(end)}`
    : mode === "bulan" ? `${MONTHS[Number(month) - 1] ?? ""} ${year}` : `Tahun ${year}`;
  const menuLabel = group === "Other Non Velg" && sub !== "Semua" ? `Other Non Velg · ${sub}` : group === "Semua" ? "Semua" : group;

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header>
          <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Report</p>
          <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Report Sellout</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Barang dan jasa yang berhasil terjual.</p>
        </header>

        <div className="surface flex flex-wrap items-center gap-2 p-4">
          {MODES.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setPage(1); }} className={chipClass(mode === value)}>
              {label}
            </button>
          ))}
          {mode === "hari" && (
            <>
              <input
                type="date"
                value={day}
                onChange={(e) => { setPickedDay(e.target.value && e.target.value !== today ? e.target.value : null); setPage(1); }}
                className="field-select w-full sm:w-44"
                aria-label="Tanggal"
              />
              <button type="button" onClick={() => { setPickedDay(shiftDay(today, -1)); setPage(1); }} className={chipClass(!!today && day === shiftDay(today, -1))}>Kemarin</button>
              <button type="button" onClick={() => { setPickedDay(null); setPage(1); }} className={chipClass(day === today)}>Hari Ini</button>
            </>
          )}
          {mode === "bulan" && (
            <select value={month} onChange={(e) => { setPickedMonth(e.target.value); setPage(1); }} className="field-select w-full sm:w-40" aria-label="Bulan">
              {MONTHS.map((label, i) => (<option key={label} value={String(i + 1).padStart(2, "0")}>{label}</option>))}
            </select>
          )}
          {mode === "rentang" && (
            [["Dari", from, setPickedFrom], ["Sampai", to, setPickedTo]] as const
          ).map(([label, value, setValue]) => (
            <div key={label} className="flex w-full items-center gap-2 sm:w-auto">
              <span className="w-14 text-sm text-muted-foreground sm:w-auto">{label}</span>
              <select value={value.slice(5, 7)} onChange={(e) => { setValue(`${value.slice(0, 4)}-${e.target.value}`); setPage(1); }} className="field-select w-full sm:w-36" aria-label={`${label} bulan`}>
                {MONTHS.map((name, i) => (<option key={name} value={String(i + 1).padStart(2, "0")}>{name}</option>))}
              </select>
              <select value={value.slice(0, 4)} onChange={(e) => { setValue(`${e.target.value}-${value.slice(5, 7)}`); setPage(1); }} className="field-select w-28" aria-label={`${label} tahun`}>
                {years.map((y) => (<option key={y} value={y}>{y}</option>))}
              </select>
            </div>
          ))}
          {(mode === "bulan" || mode === "tahun") && (
            <select value={year} onChange={(e) => { setPickedYear(e.target.value); setPage(1); }} className="field-select w-full sm:w-32" aria-label="Tahun">
              {years.map((y) => (<option key={y} value={y}>{y}</option>))}
            </select>
          )}
          {showBranchFilter && (
            <select value={store} onChange={(e) => { setStore(e.target.value); setPage(1); }} className="field-select w-full sm:ml-auto sm:w-56" aria-label="Toko">
              <option value="Semua Toko">Semua Cabang</option>
              {branchOptions.map((s) => (<option key={s} value={s}>{s}</option>))}
            </select>
          )}
        </div>

        {loadError && (
          <p role="alert" className="surface p-4 text-sm text-danger">Gagal memuat semua data. Angka di bawah mungkin belum lengkap.</p>
        )}

        <div className="surface space-y-3 p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase">Filter Kategori</p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {GROUPS.map((name) => {
              const summary = sumOf(name === "Semua" ? periodLines : periodLines.filter((l) => l.group === name));
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={group === name}
                  onClick={() => { setGroup(name); setSub("Semua"); setPage(1); }}
                  className={`${chipClass(group === name)} text-left`}
                >
                  <span className="block text-base">{name}</span>
                  <span className="block text-xs font-normal tabular-nums opacity-80">{rupiah.format(summary.total)} · {summary.qty} terjual</span>
                </button>
              );
            })}
          </div>
          {group === "Other Non Velg" && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3" aria-label="Sub menu Other">
              {["Semua", ...otherSubs].map((name) => (
                <button key={name} type="button" aria-pressed={sub === name} onClick={() => { setSub(name); setPage(1); }} className={chipClass(sub === name)}>
                  {name === "Semua" ? "Semua Other" : name}
                </button>
              ))}
            </div>
          )}
        </div>

        {accounts.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">Total per Rekening · {periodLabel}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {accounts.map((row) => (
                <div key={row.label} className="surface p-4">
                  <p className="text-xs text-muted-foreground">{row.label}</p>
                  <p className="mt-1 font-semibold tabular-nums">{rupiah.format(row.total)}</p>
                  <p className="mt-1 text-xs tabular-nums text-muted-foreground">TF {rupiah.format(row.tf)} · Cash {rupiah.format(row.cash)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <section className="surface overflow-hidden">
          <div className="border-b border-border p-5">
            <h2 className="font-display text-base font-semibold tracking-tight">Terjual: {menuLabel}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{periodLabel}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1200px] text-left">
              <thead className="border-b border-border bg-muted/60">
                <tr>
                  <th className={thClass}>Tanggal</th>
                  <th className={thClass}>No. Bon</th>
                  <th className={thClass}>Barang / Jasa</th>
                  <th className={thClass}>Kategori</th>
                  <th className={thClass}>Toko</th>
                  <th className={thClass}>Rekening</th>
                  <th className={`${thClass} text-right`}>Qty</th>
                  {showHargaAsli && <th className={`${thClass} text-right`}>Harga Asli Ban</th>}
                  <th className={`${thClass} text-right`}>Tagihan Toko</th>
                  <th className={`${thClass} text-right`}>Harga di Bon</th>
                  {showAdjustment && <th className={`${thClass} text-right`}>Diskon / Selisih</th>}
                  <th className={`${thClass} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={(showAdjustment ? 11 : 10) + (showHargaAsli ? 1 : 0)} className="px-6 py-16 text-center text-sm text-muted-foreground">
                      Belum ada penjualan {menuLabel === "Semua" ? "" : menuLabel} pada {periodLabel}.
                      {mode === "hari" && lastSaleDate && lastSaleDate !== day && (
                        <button type="button" onClick={() => { setPickedDay(lastSaleDate); setPage(1); }} className="ml-2 font-semibold text-primary underline">
                          Lihat penjualan terakhir ({displayDate(lastSaleDate)})
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  rows.map((line) => (
                    <tr key={line.id} className="transition-colors hover:bg-muted/40">
                      <td className={tdClass}>{displayDate(line.date)}</td>
                      <td className={`${tdClass} font-mono`}>{line.number}</td>
                      <td className={`${tdClass} font-medium`}>
                        {line.name}
                        {line.id.startsWith("tt-") && <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning">Tukar Tambah</span>}
                        {line.note && <span className="block text-xs font-normal text-muted-foreground">{line.note}{line.method ? ` · ${line.method}` : ""}</span>}
                      </td>
                      <td className={tdClass}>{line.sub}</td>
                      <td className={`${tdClass} text-muted-foreground`}>{line.store}</td>
                      <td className={`${tdClass} text-muted-foreground`}>{accountLabel(line.account, line.store)}</td>
                      <td className={`${tdClass} text-right font-mono tabular-nums`}>{line.qty}</td>
                      {showHargaAsli && <td className={`${tdClass} text-right font-mono tabular-nums`}>{priceCell(line, "hargaAsli")}</td>}
                      <td className={`${tdClass} text-right font-mono tabular-nums`}>{priceCell(line, "hargaJual")}</td>
                      <td className={`${tdClass} text-right font-mono tabular-nums`}>{rupiah.format(line.price)}</td>
                      {showAdjustment && <td className={`${tdClass} text-right font-mono tabular-nums`}>{rupiah.format(line.adjustment)}</td>}
                      <td className={`${tdClass} text-right font-mono font-semibold tabular-nums`}>{rupiah.format(line.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="border-t-2 border-border bg-muted/60 font-semibold">
                <tr>
                  <td className={tdClass} colSpan={6}>Total Keseluruhan {menuLabel === "Semua" ? "" : menuLabel}</td>
                  <td className={`${tdClass} text-right font-mono tabular-nums`}>{total.qty}</td>
                  <td colSpan={(showAdjustment ? 3 : 2) + (showHargaAsli ? 1 : 0)} />
                  <td className={`${tdClass} text-right font-mono tabular-nums`}>{rupiah.format(total.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={lines.length} onPageChange={setPage} />
        </section>
      </div>
    </AppShell>
  );
}
