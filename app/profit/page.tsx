"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CircleAlert, PackageCheck, Store } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AccountSummary } from "@/components/report/account-summary";
import { ProfitFilterBar } from "@/components/report/profit-filter-bar";
import { ProfitTrend } from "@/components/report/profit-trend";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";
import { useCan } from "@/lib/permissions";
import { accountOf, ACCOUNT_CATEGORY, SALES_ACCOUNTS, type SalesAccount } from "@/lib/sales-account";
import { useProfitSummary } from "@/lib/use-profit-summary";

type Kind = "semua" | SalesAccount;

export default function ProfitPage() {
  // Stok restock memakai data stok aplikasi (realtime), bukan data laporan.
  const { products: stockProducts } = useData();
  const can = useCan();
  const {
    loadError, updatedAt, selectedStore, labelStore, filteredSellouts, periodSellouts, products,
    report, totalSpend, movementRows, movementProfit, noCost, netProfit, margin, netMargin,
  } = useProfitSummary();
  const [kind, setKind] = useState<Kind>("semua");
  const [sortBy, setSortBy] = useState<"qty" | "profit">("profit");

  // Gabungkan baris per produk antar toko.
  const merged = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
  for (const row of report.products) {
    if (kind !== "semua" && row.account !== kind) continue;
    const key = row.id.split("::")[0];
    const current = merged.get(key) ?? { name: row.product, qty: 0, revenue: 0, profit: 0 };
    current.qty += row.qty;
    current.revenue += row.revenue;
    current.profit += row.profit;
    merged.set(key, current);
  }
  const top = Array.from(merged, ([id, row]) => ({ id, ...row })).sort((a, b) => b[sortBy] - a[sortBy]).slice(0, 5);
  const topMax = Math.max(1, ...top.map((row) => row[sortBy]));

  const stores = new Map<string, { revenue: number; profit: number }>();
  for (const row of report.products) {
    const current = stores.get(row.store) ?? { revenue: 0, profit: 0 };
    current.revenue += row.revenue;
    current.profit += row.profit;
    stores.set(row.store, current);
  }
  const storeRows = Array.from(stores, ([name, row]) => ({ name, ...row })).sort((a, b) => b.profit - a.profit);
  const storeMax = Math.max(1, ...storeRows.map((row) => row.profit));

  const needRestock = stockProducts
    .filter((p) => (kind === "semua" || accountOf(p) === kind) && p.stok < 2)
    .sort((a, b) => a.stok - b.stok);

  const stats = [
    ["Omzet", report.revenue, `${report.orders} transaksi · ${report.qty} item`],
    ["HPP / Modal", report.cogs, ""],
    ["Laba Kotor", report.profit, `Margin ${margin.toFixed(1)}%`],
    ["Biaya (Daily Spend)", totalSpend, ""],
    ...(movementRows.length > 0 ? [["Profit Movement", movementProfit, "Kiriman ke cabang lain"] as const] : []),
  ] as const;

  return (
    <AppShell>
      <div className="w-full space-y-5">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Analytics</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Analytics & Profit</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Data dan rumus sama dengan Report Profit. Filter di sini ikut dipakai di sana.
            </p>
          </div>
          {can("report", "view") && (
            <Link href="/report/profit" className="inline-flex items-center gap-2 self-start rounded-xl border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted/60 sm:self-auto">
              Buka Report Profit <ArrowUpRight className="size-4" />
            </Link>
          )}
        </header>

        <ProfitFilterBar updatedAt={updatedAt} />

        {loadError && (
          <p role="alert" className="surface p-4 text-sm text-danger">Gagal memuat semua data. Angka di bawah mungkin belum lengkap.</p>
        )}
        {noCost.length > 0 && (
          <p role="alert" className="surface p-4 text-sm text-warning">
            Harga modal masih kosong, jadi untung terlihat terlalu besar: {noCost.slice(0, 8).join(", ")}
            {noCost.length > 8 ? ` dan ${noCost.length - 8} lainnya` : ""}.
          </p>
        )}

        <section className="surface grid gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(260px,1fr)_2fr]">
          <div className="border-b border-border pb-5 lg:border-r lg:border-b-0 lg:pr-5 lg:pb-0">
            <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Laba Bersih</p>
            <p className={`font-display mt-2 text-3xl font-semibold break-words sm:text-4xl ${netProfit < 0 ? "text-danger" : "text-success"}`}>
              {rupiah.format(netProfit)}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Margin bersih {netMargin.toFixed(1)}% · Laba Kotor + Movement - Biaya
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-4 xl:grid-cols-3">
            {stats.map(([label, value, note]) => (
              <div key={label}>
                <dt className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">{label}</dt>
                <dd className="font-display mt-1 text-lg font-semibold tabular-nums">{rupiah.format(value)}</dd>
                {note && <dd className="text-[11px] text-muted-foreground">{note}</dd>}
              </div>
            ))}
          </dl>
        </section>

        <ProfitTrend days={report.days} />

        <div className="flex flex-wrap gap-2" role="group" aria-label="Kategori produk">
          {(["semua", ...SALES_ACCOUNTS] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={kind === name}
              onClick={() => setKind(name)}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold ${kind === name ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted/60"}`}
            >
              {name === "semua" ? "Semua Kategori" : ACCOUNT_CATEGORY[name]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <section className="surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold tracking-tight">Top 5 Produk & Jasa</h2>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value === "qty" ? "qty" : "profit")} className="field-select w-44" aria-label="Urutkan">
                <option value="profit">Laba terbesar</option>
                <option value="qty">Paling laku</option>
              </select>
            </div>
            {top.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">Belum ada penjualan pada periode ini.</p>
            ) : (
              <ol className="mt-4 space-y-4">
                {top.map((row) => (
                  <li key={row.id}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate font-medium">{row.name}</span>
                      <span className="shrink-0 font-mono tabular-nums">{rupiah.format(row.profit)}</span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, (row[sortBy] / topMax) * 100)}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">{row.qty} terjual · omzet {rupiah.format(row.revenue)}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="surface p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display flex items-center gap-2 text-base font-semibold tracking-tight">
                <CircleAlert className="size-4 text-warning" /> Wajib Restock
              </h2>
              <span className="text-xs text-muted-foreground">{needRestock.length} item · stok saat ini</span>
            </div>
            {needRestock.length === 0 ? (
              <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <PackageCheck className="size-4" /> Semua stok aman.
              </p>
            ) : (
              <ul className="mt-4 max-h-80 divide-y divide-border/70 overflow-y-auto">
                {needRestock.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0 truncate">{p.namaBarang}</span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${p.stok <= 0 ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning"}`}>
                        {p.stok <= 0 ? "Habis" : `Sisa ${p.stok}`}
                      </span>
                      {can("distribusi", "view") && <Link href="/distribusi" className="text-xs font-semibold text-primary hover:underline">Pesan</Link>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {storeRows.length > 1 && (
          <section className="surface p-5">
            <h2 className="font-display flex items-center gap-2 text-base font-semibold tracking-tight">
              <Store className="size-4 text-primary" /> Laba Kotor per Toko
            </h2>
            <ul className="mt-4 space-y-3">
              {storeRows.map((row) => (
                <li key={row.name}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{row.name}</span>
                    <span className="font-mono tabular-nums">
                      {rupiah.format(row.profit)} <span className="text-xs text-muted-foreground">dari omzet {rupiah.format(row.revenue)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, (row.profit / storeMax) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <AccountSummary moduleId="profit" sellouts={periodSellouts} allSellouts={filteredSellouts} products={products} store={selectedStore} labelStore={labelStore} />

        {movementRows.length > 0 && (
          <section className="surface overflow-hidden">
            <h2 className="font-display p-5 text-base font-semibold tracking-tight">Profit Movement antar Cabang</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-left text-sm">
                <thead className="border-y border-border bg-muted/50 text-[10px] tracking-wider text-muted-foreground uppercase">
                  <tr>
                    {["Tanggal ACC", "Nomor", "Barang", "Pemberi → Peminta", "Qty", "Harga ke Cabang", "Modal", "Profit"].map((label) => (
                      <th key={label} className="px-4 py-3 font-semibold whitespace-nowrap">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {movementRows.map((row) => (
                    <tr key={row.key}>
                      {[row.date, row.number, row.name, `${row.seller} → ${row.buyer}`, row.qty, rupiah.format(row.revenue), rupiah.format(row.cogs), rupiah.format(row.profit)].map((value, i) => (
                        <td key={i} className="px-4 py-3 whitespace-nowrap">{value}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
