"use client";

import { isApiMode } from "@/lib/api";
import { useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react"; // Tambahkan Trash2
import { AppShell } from "@/components/app-shell";
import { CategoryCard } from "@/components/dashboard/category-card";
import { InsightGrid } from "@/components/dashboard/insight-grid";
import { KpiGrid } from "@/components/dashboard/kpi-grid";
import { OverviewHighlights } from "@/components/dashboard/overview-highlights";
import { RecentTransactions } from "@/components/dashboard/recent-transactions";
import { RevenueCard } from "@/components/dashboard/revenue-card";
import { StockTable } from "@/components/dashboard/stock-table";
import { LiveClock } from "@/components/dashboard/live-clock";
import { useToday } from "@/lib/use-today";
import { ADMIN_ROLE, displayRole } from "@/lib/auth";
import { useCan } from "@/lib/permissions";
import { DashboardContext, useScopedDashboard } from "@/lib/dashboard-scope";
import { useCurrentUser } from "@/lib/use-current-user";
import { useTenant } from "@/lib/use-tenant";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";

export default function DashboardPage() {
  const can = useCan();
  const currentUser = useCurrentUser();
  const tenant = useTenant();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();

  // Tombol ini hanya menghapus isi browser. Pada mode API data ada di database,
  // jadi tombolnya disembunyikan.
  const canResetData =
    !isApiMode() && currentUser.role === ADMIN_ROLE && tenant.kind === "pusat";

  // Dashboard hanya memantau data hari ini (WIB).
  const today = useToday();
  const startDate = today;
  const endDate = today;
  const [branch, setBranch] = useState("All");
  const scope = useScopedDashboard(branch);

  // FUNGSI UNTUK MENGHAPUS SEMUA DATA (RESET)
  const handleResetData = () => {
    const confirmed = window.confirm(
      "Apakah Anda yakin ingin mereset SEMUA data aplikasi? Semua data yang sudah diinput akan dihapus."
    );

    if (confirmed) {
      // Hapus semua data yang berawalan wheelskopi_ di Local Storage
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("wheelskopi_")) {
          localStorage.removeItem(key);
        }
      });
      // Refresh halaman agar DataProvider mengisi kembali data awal.
      window.location.reload();
    }
  };

  return (
    <AppShell>
      <div className="space-y-6 lg:space-y-8">
        <section
          id="overview"
          data-aos="fade-up"
          className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between"
        >
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">
              {tenant.name} {displayRole(currentUser.role) || "Admin"}
            </p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl">
              Dashboard {displayRole(currentUser.role) || "Pengguna"}
            </h1>
            <p className="mt-2 max-w-2xl text-[15px] text-muted-foreground">
              {currentUser.name ? `Selamat datang, ${currentUser.name}. ` : ""}
              Pantau stok ban, penjualan, transaksi, pelanggan, dan supplier
              dalam satu tampilan terpusat.
            </p>
          </div>
          
          {/* Jam realtime + Tombol Reset Data */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <LiveClock />

            {/* TOMBOL RESET DATA BARU (hanya untuk Administrator di Pusat) */}
            {canResetData && (
              <button
                type="button"
                onClick={handleResetData}
                title="Hapus Semua Data"
                className="inline-flex items-center gap-1.5 h-10 rounded-xl bg-red-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-700"
              >
                <Trash2 className="size-3.5" />
                Reset Data
              </button>
            )}

            {showBranchFilter && (
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="field-select h-10 text-xs sm:w-64"
              >
                <option value="All">Semua Cabang</option>
                {branchOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}
          </div>
        </section>

        <DashboardContext.Provider value={scope}>
        <OverviewHighlights startDate={startDate} endDate={endDate} />
        <KpiGrid startDate={startDate} endDate={endDate} />

        <section id="penjualan" className="grid gap-4 lg:grid-cols-12">
          <RevenueCard startDate={startDate} endDate={endDate} />
          <CategoryCard startDate={startDate} endDate={endDate} />
        </section>

        <section id="stok" className="grid gap-4 lg:grid-cols-12">
          <StockTable startDate={startDate} endDate={endDate} branch="All" />
          <RecentTransactions startDate={startDate} endDate={endDate} />
        </section>

        <section id="pelanggan" className="grid gap-4">
          <InsightGrid startDate={startDate} endDate={endDate} />
        </section>
        </DashboardContext.Provider>

        <section id="supplier" className="grid gap-4">
          <section
            data-aos="fade-up"
            className="glow-surface surface flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6"
            aria-label="Aksi cepat"
          >
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight">
                Aksi Cepat
              </h2>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Buat penjualan, buat PO, input penerimaan barang, atau buka
                laporan.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { show: can("sellout", "input"), href: "/transaction/sellout", label: "Buat Penjualan Baru" },
                { show: can("purchase-order", "input"), href: "/purchase-orders", label: "Purchase Order" },
                { show: can("receipt", "input"), href: "/transaction/receipt", label: "Penerimaan Barang" },
                { show: can("report", "view"), href: "/report/sellout", label: "Laporan Penjualan" },
              ].filter((action) => action.show).map((action, index) => (
                <Link
                  key={action.href}
                  href={action.href}
                  className={index === 0
                    ? "rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
                    : "rounded-xl border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted/60"}
                >
                  {action.label}
                </Link>
              ))}
            </div>
          </section>
        </section>

        <section
          id="laporan"
          className="py-4 text-center text-xs text-muted-foreground"
        >
          © 2026 {tenant.name}. Sistem ERP Ban, Velg &amp; Aksesoris.
        </section>
      </div>
    </AppShell>
  );
}