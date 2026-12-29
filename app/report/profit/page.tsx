"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  CircleDollarSign,
  Percent,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AccountSummary } from "@/components/report/account-summary";
import { useReportData } from "@/lib/use-report-data";
import { useBranchOptions, useFormStores, useShowBranchFilter } from "@/lib/use-branch-options";
import { rupiah } from "@/lib/dashboard-data";
import { buildReportData, unitCostOf } from "@/lib/report-data";
import { accountGroups, usePosSettings } from "@/lib/pos";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { movementProfitRows, useTransfers } from "@/lib/movement";

const thClass =
  "whitespace-nowrap px-4 py-3.5 text-left text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase";

const tdClass = "whitespace-nowrap px-4 py-3.5 text-sm";

const PAGE_SIZE = 8;
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

export default function ReportProfitPage() {
  const { sellouts, products, dailySpends, loadError } = useReportData();
  const [year, setYear] = useState("Semua");
  const [month, setMonth] = useState("Semua");
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const { transfers } = useTransfers();
  const [selectedStore, setSelectedStore] = useState("Semua Toko");
  const [search, setSearch] = useState("");
  const [account, setAccount] = useState("Semua");
  usePosSettings();
  // Website cabang tidak punya filter toko, jadi nama rekening mengikuti toko itu sendiri.
  const { storeNames, pickStore } = useFormStores();
  const labelStore = selectedStore !== "Semua Toko" ? selectedStore : !pickStore || storeNames.length === 1 ? (storeNames[0] ?? "") : "";
  const groups = accountGroups(labelStore);
  const activeGroup = groups.find((group) => group.label === account);
  const [page, setPage] = useState(1);

  const filteredSellouts = useMemo(
    () =>
      selectedStore === "Semua Toko"
        ? sellouts
        : sellouts.filter((row) => row.store === selectedStore),
    [sellouts, selectedStore],
  );

  const inPeriod = (date: string) =>
    (year === "Semua" || date.slice(0, 4) === year) && (month === "Semua" || date.slice(5, 7) === month);
  const years = Array.from(new Set(sellouts.map((s) => (s.dateISO ?? s.date).slice(0, 4)))).sort().reverse();
  const periodSellouts = filteredSellouts.filter((s) => inPeriod(s.dateISO ?? s.date));
  const report = buildReportData(periodSellouts, products);

  // Pembayaran Movement adalah pembelian stok: modalnya sudah dihitung di HPP
  // saat barang terjual, jadi tidak dihitung lagi sebagai biaya.
  const totalSpend = dailySpends
    .filter((row) => row.category !== "Movement" && (selectedStore === "Semua Toko" || row.store === selectedStore) && inPeriod(row.dateISO || row.date))
    .reduce((sum, row) => sum + (row.total || row.amount || 0), 0);

  const movementRows = movementProfitRows(transfers, selectedStore === "Semua Toko" ? "" : selectedStore)
    .filter((row) => inPeriod(row.date));
  const movementRevenue = movementRows.reduce((sum, row) => sum + row.revenue, 0);
  const movementProfit = movementRows.reduce((sum, row) => sum + row.profit, 0);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const noCost = Array.from(new Set(periodSellouts.flatMap((s) => s.items)
    .filter((i) => i.kind !== "jasa" && !unitCostOf(i, productMap.get(i.productId)))
    .map((i) => i.name)));

  const keyword = search.trim().toLowerCase();

  const filtered = report.products.filter(
    (row) =>
      (!activeGroup || activeGroup.accounts.includes(row.account)) &&
      (keyword.length === 0 ||
        row.product.toLowerCase().includes(keyword) ||
        row.category.toLowerCase().includes(keyword) ||
        row.store.toLowerCase().includes(keyword)),
  );

  const { page: currentPage, rows: pagedProducts } = paginateRows(filtered, page, PAGE_SIZE);

  const { revenue, cogs, profit } = report;
  const netProfit = profit + movementProfit - totalSpend;
  const margin = revenue === 0 ? 0 : (profit / revenue) * 100;
  const netRevenue = revenue + movementRevenue;
  const netMargin = netRevenue === 0 ? 0 : (netProfit / netRevenue) * 100;
  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">
              Report
            </p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Report Profit
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Omzet - HPP/Modal = Laba Kotor. Laba Bersih = Laba Kotor + Profit Movement - Biaya (Daily Spend).
            </p>
          </div>
        </header>

        <div className="surface flex flex-wrap gap-2 p-4">
          <select value={year} onChange={(e) => { setYear(e.target.value); setPage(1); }} className="field-select w-full sm:w-40" aria-label="Tahun">
            <option value="Semua">Semua Tahun</option>
            {years.map((y) => (<option key={y} value={y}>{y}</option>))}
          </select>
          <select value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} className="field-select w-full sm:w-40" aria-label="Bulan">
            <option value="Semua">Semua Bulan</option>
            {MONTHS.map((label, i) => (<option key={label} value={String(i + 1).padStart(2, "0")}>{label}</option>))}
          </select>
          {showBranchFilter && (
            <select value={selectedStore} onChange={(e) => { setSelectedStore(e.target.value); setPage(1); }} className="field-select w-full sm:w-56" aria-label="Toko">
              <option value="Semua Toko">Semua Cabang</option>
              {branchOptions.map((s) => (<option key={s} value={s}>{s}</option>))}
            </select>
          )}
        </div>

        {loadError && (
          <p role="alert" className="surface p-4 text-sm text-danger">Gagal memuat semua data. Angka di bawah mungkin belum lengkap.</p>
        )}
        {noCost.length > 0 && (
          <p role="alert" className="surface p-4 text-sm text-warning">
            Harga modal masih kosong, jadi untung terlihat terlalu besar: {noCost.slice(0, 8).join(", ")}
            {noCost.length > 8 ? ` dan ${noCost.length - 8} lainnya` : ""}. Isi Harga Modal di data produk.
          </p>
        )}

        <AccountSummary sellouts={periodSellouts} allSellouts={filteredSellouts} products={products} store={selectedStore} labelStore={labelStore} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <CircleDollarSign className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Omzet</p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">{rupiah.format(revenue)}</p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-danger-soft text-danger">
              <TrendingDown className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">HPP / Modal</p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">{rupiah.format(cogs)}</p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
              <TrendingUp className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Laba Kotor</p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">{rupiah.format(profit)}</p>
              <p className="text-[11px] text-muted-foreground">Margin {margin.toFixed(1)}%</p>
            </div>
          </div>
          {movementRows.length > 0 && (
            <div className="surface flex items-center gap-4 p-5">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
                <TrendingUp className="size-5" />
              </span>
              <div>
                <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Profit Movement</p>
                <p className="font-display mt-1 text-xl font-semibold tabular-nums">{rupiah.format(movementProfit)}</p>
                <p className="text-[11px] text-muted-foreground">Kiriman ke cabang lain {rupiah.format(movementRevenue)}</p>
              </div>
            </div>
          )}
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-warning-soft text-warning">
              <Wallet className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Biaya (Daily Spend)</p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">{rupiah.format(totalSpend)}</p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Building2 className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Laba Bersih</p>
              <p className={`font-display mt-1 text-xl font-semibold tabular-nums ${netProfit < 0 ? "text-danger" : ""}`}>{rupiah.format(netProfit)}</p>
              <p className="text-[11px] text-muted-foreground">Margin bersih {netMargin.toFixed(1)}%</p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Percent className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">% Laba Kotor / Bersih</p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">{margin.toFixed(1)}% / {netMargin.toFixed(1)}%</p>
            </div>
          </div>
        </div>

        <div className="surface overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight">
                Profit per Produk
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Diurutkan dari laba terbesar.
              </p>
            </div>
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Cari produk, kategori, toko..."
                className="w-full rounded-xl border border-border bg-background/70 py-2.5 pr-3 pl-9 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2 border-b border-border px-5 py-3" role="group" aria-label="Filter akun">
            {["Semua", ...groups.map((group) => group.label)].map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={account === name}
                onClick={() => { setAccount(name); setPage(1); }}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${account === name ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60"}`}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="border-b border-border px-5 py-3">
            <p className="w-full text-sm text-muted-foreground">
              Omzet {rupiah.format(filtered.reduce((s, r) => s + r.revenue, 0))}, HPP {rupiah.format(filtered.reduce((s, r) => s + r.cogs, 0))}, Laba Kotor {rupiah.format(filtered.reduce((s, r) => s + r.profit, 0))}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead className="border-b border-border bg-muted/60">
                <tr>
                  <th className={thClass}>Produk</th>
                  <th className={thClass}>Kategori</th>
                  <th className={thClass}>Toko</th>
                  <th className={`${thClass} text-center`}>Qty</th>
                  <th className={`${thClass} text-right`}>Omzet</th>
                  <th className={`${thClass} text-right`}>HPP</th>
                  <th className={`${thClass} text-right`}>Laba</th>
                  <th className={`${thClass} text-right`}>Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-6 py-16 text-center text-sm text-muted-foreground"
                    >
                      Tidak ada produk yang cocok dengan filter atau pencarian.
                    </td>
                  </tr>
                ) : (
                  pagedProducts.map((row) => {
                    const rowMargin =
                      row.revenue === 0 ? 0 : (row.profit / row.revenue) * 100;

                    return (
                      <tr
                        key={row.id}
                        className="transition-colors hover:bg-muted/40"
                      >
                        <td className={`${tdClass} font-medium`}>
                          {row.product}
                          {productMap.get(row.id.split("::")[0])?.asalCabang && (
                            <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning">
                              Barang {productMap.get(row.id.split("::")[0])?.asalCabang}
                            </span>
                          )}
                        </td>
                        <td className={tdClass}>
                          <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-[10px] font-medium">
                            {row.category}
                          </span>
                        </td>
                        <td className={`${tdClass} text-muted-foreground`}>
                          {row.store}
                        </td>
                        <td
                          className={`${tdClass} text-center font-mono tabular-nums`}
                        >
                          {row.qty}
                        </td>
                        <td
                          className={`${tdClass} text-right font-mono tabular-nums`}
                        >
                          {rupiah.format(row.revenue)}
                        </td>
                        <td
                          className={`${tdClass} text-right font-mono text-muted-foreground tabular-nums`}
                        >
                          {rupiah.format(row.cogs)}
                        </td>
                        <td
                          className={`${tdClass} text-right font-mono font-semibold text-success tabular-nums`}
                        >
                          {rupiah.format(row.profit)}
                        </td>
                        <td className={`${tdClass} text-right`}>
                          <span className="rounded-full bg-success-soft px-2.5 py-1 font-mono text-xs font-semibold text-success tabular-nums">
                            {rowMargin.toFixed(1)}%
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>
    </AppShell>
  );
}
