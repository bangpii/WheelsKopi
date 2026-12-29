"use client";

import { OtherSplitChips, matchSplit, type OtherSplit } from "@/components/other-split";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeDollarSign,
  Boxes,
  CalendarDays,
  CircleAlert,
  Disc3,
  Filter,
  Layers3,
  PackageCheck,
  RotateCcw,
  ShoppingBag,
  Store,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useBranchOptions, useShowBranchFilter, useFormStores } from "@/lib/use-branch-options";
import { movementProfitRows, useTransfers } from "@/lib/movement";
import { rupiah } from "@/lib/dashboard-data";

export default function ProfitPage() {
  const { products, sellouts } = useData();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const { storeNames: ownStoreNames, pickStore } = useFormStores();
  const { transfers } = useTransfers();
  const [split, setSplit] = useState<OtherSplit>("Semua");
  const [activeTab, setActiveTab] = useState<"Ban" | "Others" | "Sorted">("Ban");
  const [selectedStore, setSelectedStore] = useState("Semua Toko");

  // State untuk Filter Tanggal
  const [draftStartDate, setDraftStartDate] = useState("");
  const [draftEndDate, setDraftEndDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Fungsi Terapkan Filter
  const handleApplyFilter = () => {
    setStartDate(draftStartDate);
    setEndDate(draftEndDate);
  };

  // Fungsi Reset Filter
  const handleReset = () => {
    setDraftStartDate("");
    setDraftEndDate("");
    setStartDate("");
    setEndDate("");
  };

  // 1. FILTER SELLOUT BERDASARKAN TOKO + RENTANG TANGGAL
  const filteredSellouts = sellouts.filter((row) => {
    if (selectedStore !== "Semua Toko" && row.store !== selectedStore) return false;
    if (!startDate && !endDate) return true;

    const dateStr = row.dateISO || row.date || "";
    if (!dateStr) return false;
    const trxDate = new Date(dateStr);
    if (Number.isNaN(trxDate.getTime())) return false;

    if (startDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      if (trxDate < start) return false;
    }
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      if (trxDate > end) return false;
    }
    return true;
  });

  // 2. HITUNG PENJUALAN/PROFIT AKTUAL DARI SELLOUT (PER TOKO + PERIODE)
  const salesMap = new Map<string, { sold: number; revenue: number; cogs: number }>();

  filteredSellouts.forEach((trx) => {
    const itemBase = trx.items.reduce((sum, item) => sum + item.qty * item.price, 0);
    const factor = itemBase > 0 ? trx.total / itemBase : 1;
    trx.items.forEach((item) => {
      const prev = salesMap.get(item.productId) || { sold: 0, revenue: 0, cogs: 0 };
      const product = products.find((p) => p.id === item.productId);
      const modal = product?.hargaModalAsli ?? product?.modal1Set ?? product?.hargaModalToko ?? 0;
      prev.sold += item.qty || 0;
      prev.revenue += Math.round((item.qty || 0) * (item.price || 0) * factor);
      prev.cogs += Math.round((item.qty || 0) * modal);
      salesMap.set(item.productId, prev);
    });
  });

  const bestSellers = products
    .filter((p) => matchSplit(split, activeTab, p.subKategori) && p.kategoriUtama === activeTab)
    .map((p) => {
      const s = salesMap.get(p.id) || { sold: 0, revenue: 0, cogs: 0 };
      return { ...p, sold: s.sold, revenue: s.revenue, cogs: s.cogs, profit: s.revenue - s.cogs };
    })
    .filter((p) => p.sold > 0)
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 5);

  // 3. PRODUK YANG WAJIB RESTOCK (Stok < 2)
  const needRestock = products
    .filter((p) => matchSplit(split, activeTab, p.subKategori) && p.kategoriUtama === activeTab && p.stok < 2)
    .sort((a, b) => a.stok - b.stok);

  // 4. PROFIT AKTUAL (omzet - HPP/modal) dari sellout terfilter, sesuai kategori aktif
  const totalPotentialProfit = products
    .filter((p) => matchSplit(split, activeTab, p.subKategori) && p.kategoriUtama === activeTab)
    .reduce((acc, p) => {
      const s = salesMap.get(p.id);
      return acc + (s ? s.revenue - s.cogs : 0);
    }, 0);

  // 5. PROFIT MOVEMENT (cabang ini sebagai pemberi barang)
  const movementStore = pickStore ? (selectedStore === "Semua Toko" ? "" : selectedStore) : (ownStoreNames[0] ?? "");
  const movementRows = movementProfitRows(transfers, movementStore).filter(
    (row) => row.kind === activeTab && (!startDate || row.date >= startDate) && (!endDate || row.date <= endDate),
  );
  const movementProfit = movementRows.reduce((sum, row) => sum + row.profit, 0);
  const ownerOf = (asalCabang?: string, stockOwner?: string) =>
    asalCabang || stockOwner || (pickStore ? "" : (ownStoreNames[0] ?? ""));

  const totalSold = bestSellers.reduce((acc, p) => acc + p.sold, 0);
  const totalTransaksi = filteredSellouts.length;
  const storeLabel = selectedStore === "Semua Toko" ? "Semua Toko Cabang" : selectedStore;

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="rounded-2xl border border-border bg-card/80 p-5 sm:p-6 shadow-sm">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
            <div className="flex items-start gap-4">
              <Link
                href="/distribusi"
                className="mt-0.5 inline-flex size-10 items-center justify-center rounded-xl border border-border bg-background hover:bg-muted transition-colors"
              >
                <ArrowLeft className="size-4" />
              </Link>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-primary">Analytics</p>
                <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                  Profit & Analytics
                </h1>
                <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                  Pantau performa penjualan dan profit per toko cabang. Pilih toko untuk melihat analisa tiap cabang.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 xl:min-w-[520px]">
              <div className="rounded-xl border border-border bg-background/70 px-4 py-3">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Store className="size-4" />
                  <p className="text-[10px] uppercase tracking-wider">Toko Dipantau</p>
                </div>
                <p className="mt-2 text-sm font-semibold truncate" title={storeLabel}>{storeLabel}</p>
              </div>
              <div className="rounded-xl border border-border bg-background/70 px-4 py-3">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <ShoppingBag className="size-4" />
                  <p className="text-[10px] uppercase tracking-wider">Transaksi</p>
                </div>
                <p className="mt-2 font-mono text-lg font-semibold tabular-nums">{totalTransaksi}</p>
              </div>
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <BadgeDollarSign className="size-4" />
                  <p className="text-[10px] uppercase tracking-wider">Estimasi Profit</p>
                </div>
                <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {rupiah.format(totalPotentialProfit + movementProfit)}
                </p>
                {movementProfit !== 0 && (
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Sellout {rupiah.format(totalPotentialProfit)} + Movement {rupiah.format(movementProfit)}
                  </p>
                )}
              </div>
            </div>
          </div>
        </header>

        <div className="surface rounded-2xl border border-border p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div className="space-y-3">
              <p className="text-xs font-medium text-muted-foreground">Filter analisa</p>
              <div className="flex flex-wrap gap-2">
                {(["Ban", "Others", "Sorted"] as const).map((tab) => {
                  const Icon = tab === "Ban" ? Disc3 : tab === "Others" ? Boxes : Layers3;
                  return (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                        activeTab === tab
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <Icon className="size-4" />
                      Produk {tab}
                    </button>
                  );
                })}
              </div>
              <OtherSplitChips category={activeTab} value={split} onChange={(value) => { setSplit(value); }} />
            </div>

            <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
              {showBranchFilter && (
                <label className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Store / Cabang</span>
                  <div className="flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-3">
                    <Store className="size-4 text-muted-foreground" />
                    <select
                      value={selectedStore}
                      onChange={(e) => setSelectedStore(e.target.value)}
                      className="h-full w-full min-w-[190px] bg-transparent text-sm outline-none cursor-pointer"
                      title="Pilih toko cabang"
                    >
                      <option value="Semua Toko">Semua Cabang</option>
                      {branchOptions.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                </label>
              )}

              <label className="space-y-1.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Dari</span>
                <div className="flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-3">
                  <CalendarDays className="size-4 text-muted-foreground" />
                  <input
                    type="date"
                    value={draftStartDate}
                    onChange={(e) => setDraftStartDate(e.target.value)}
                    className="h-full bg-transparent text-sm outline-none [color-scheme:light] dark:[color-scheme:dark]"
                  />
                </div>
              </label>

              <label className="space-y-1.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Sampai</span>
                <div className="flex h-10 items-center rounded-xl border border-border bg-background px-3">
                  <input
                    type="date"
                    value={draftEndDate}
                    onChange={(e) => setDraftEndDate(e.target.value)}
                    className="h-full bg-transparent text-sm outline-none [color-scheme:light] dark:[color-scheme:dark]"
                  />
                </div>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyFilter}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <Filter className="size-4" />
                  Terapkan
                </button>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={handleReset}
                    title="Reset Filter"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    <RotateCcw className="size-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="surface rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <ArrowUpRight className="size-4" />
                  </span>
                  <h2 className="font-display text-lg font-semibold tracking-tight">Top 5 Produk {activeTab} Paling Laku</h2>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  Berdasarkan sellout {storeLabel.toLowerCase()}{(startDate || endDate) ? " pada periode dipilih" : ""}.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background px-3 py-2 text-right">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Terjual</p>
                <p className="font-mono text-sm font-semibold tabular-nums">{totalSold} item</p>
              </div>
            </div>

            {bestSellers.length === 0 ? (
              <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-6 text-center">
                <div className="mb-3 inline-flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                  <ShoppingBag className="size-5" />
                </div>
                <p className="text-sm font-medium">Belum ada penjualan pada periode ini.</p>
                <p className="mt-1 text-xs text-muted-foreground">Coba pilih toko/periode lain.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {bestSellers.map((p, index) => {
                  const maxSales = bestSellers[0]?.sold || 1;
                  const percentage = (p.sold / maxSales) * 100;
                  const profitItem = p.profit;
                  return (
                    <div key={p.id} className="rounded-xl border border-border/70 bg-background/50 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted font-mono text-[11px] font-semibold text-muted-foreground">
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{p.namaBarang}</p>
                            {ownerOf(p.asalCabang, p.stockOwner) && (
                              <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${p.asalCabang ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground"}`}>
                                Barang {ownerOf(p.asalCabang, p.stockOwner)}
                              </span>
                            )}
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Profit estimasi: <span className="font-mono text-emerald-600 dark:text-emerald-400">{rupiah.format(profitItem)}</span>
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-sm font-semibold tabular-nums">{p.sold}</p>
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">terjual</p>
                        </div>
                      </div>
                      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary/80 transition-all duration-500"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="surface rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm flex flex-col">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex size-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <CircleAlert className="size-4" />
                  </span>
                  <h2 className="font-display text-lg font-semibold tracking-tight">Wajib Restock</h2>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">Produk {activeTab.toLowerCase()} dengan stok menipis/habis.</p>
              </div>
              <div className="rounded-xl border border-border bg-background px-3 py-2 text-right">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Item</p>
                <p className="font-mono text-sm font-semibold tabular-nums">{needRestock.length}</p>
              </div>
            </div>

            {needRestock.length === 0 ? (
              <div className="flex min-h-[220px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-6 text-center">
                <div className="mb-3 inline-flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                  <PackageCheck className="size-5" />
                </div>
                <p className="text-sm font-medium">Semua stok dalam kondisi aman.</p>
                <p className="mt-1 text-xs text-muted-foreground">Tidak ada item yang perlu dipesan saat ini.</p>
              </div>
            ) : (
              <div className="space-y-2 flex-1">
                {needRestock.map((p) => {
                  const isHabis = p.stok <= 0;
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/50 px-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{p.namaBarang}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">Sisa stok: <span className="font-mono">{p.stok}</span> jumlah</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${isHabis ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"}`}>
                          {isHabis ? "Habis" : "Menipis"}
                        </span>
                        <Link
                          href="/distribusi"
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                        >
                          <ShoppingBag className="size-3.5" />
                          Pesan
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {movementRows.length > 0 && (
          <div className="surface overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="p-5">
              <h2 className="font-display text-lg font-semibold tracking-tight">Profit Movement antar Cabang</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Barang {activeTab} yang dikirim ke cabang lain: harga ke cabang dikurangi modal.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-left text-sm">
                <thead className="border-y border-border bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    {["Tanggal ACC", "Nomor", "Barang", "Pemberi → Peminta", "Qty", "Harga ke Cabang", "Modal", "Profit"].map((label) => (
                      <th key={label} className="whitespace-nowrap px-4 py-3 font-semibold">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {movementRows.map((row) => (
                    <tr key={row.key}>
                      <td className="whitespace-nowrap px-4 py-3">{row.date}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono">{row.number}</td>
                      <td className="whitespace-nowrap px-4 py-3">{row.name}</td>
                      <td className="whitespace-nowrap px-4 py-3">{row.seller} → {row.buyer}</td>
                      <td className="px-4 py-3 font-mono">{row.qty}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono">{rupiah.format(row.revenue)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono">{rupiah.format(row.cogs)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-success">{rupiah.format(row.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}