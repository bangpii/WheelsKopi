"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Boxes, PackageCheck, TriangleAlert, Wallet } from "lucide-react";
import { useDashboardData } from "@/lib/dashboard-scope";
import { rupiah } from "@/lib/dashboard-data";

interface KpiGridProps {
  startDate?: string;
  endDate?: string;
}

const ICONS = [Wallet, PackageCheck, Boxes, TriangleAlert];

// PERHATIKAN: Menggunakan "export function", BUKAN "export default function"
export function KpiGrid({ startDate, endDate }: KpiGridProps) {
  const { products, transactions } = useDashboardData();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // 1. FILTER TRANSAKSI BERDASARKAN TANGGAL
  const filteredTransactions = transactions.filter((trx) => {
    if (!startDate && !endDate) return true;
    
    const trxDateStr = trx.tanggal || trx.date || trx.createdAt;

    if (!trxDateStr) return false;

    const trxDate = new Date(trxDateStr);
    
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

  // 2. HITUNG DATA DINAMIS
  const totalRevenue = filteredTransactions.reduce((acc, curr) => acc + (curr.total || 0), 0);

  const totalUnits = filteredTransactions.reduce(
    (acc, curr) =>
      acc +
      (curr.lines
        ? curr.lines.reduce((lineSum, line) => lineSum + line.qty, 0)
        : curr.items || 0),
    0,
  );

  const criticalStock = products.filter((p) => p.stok < 2).length;

  // 3. SUSUN DATA KPI
  const dynamicKpis = [
    {
      label: "Total Pendapatan",
      value: rupiah.format(totalRevenue),
      hint: startDate || endDate ? "dari filter tanggal" : "total keseluruhan",
      href: "/report/profit",
    },
    {
      label: "Unit Terjual",
      value: totalUnits.toString(),
      hint: "unit dari transaksi",
      href: "/report/sellout",
    },
    {
      label: "Total Produk",
      value: products.length.toString(),
      hint: "produk aktif",
      href: "/distribusi",
    },
    {
      label: "Perlu Restock",
      value: criticalStock.toString(),
      hint: "SKU di bawah batas",
      href: "/stock-list",
    },
  ];

  if (!mounted) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="surface p-5 h-[130px] animate-pulse bg-muted/40 rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {dynamicKpis.map((kpi, index) => {
        const Icon = ICONS[index] ?? Wallet;

        return (
          <Link 
            href={kpi.href} 
            key={kpi.label}
            className="block outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-2xl"
          >
            <article
              data-aos="fade-up"
              data-aos-delay={index * 70}
              className="glow-surface group relative h-full cursor-pointer overflow-hidden rounded-2xl border border-primary/30 bg-primary p-5 text-primary-foreground shadow-[0_10px_30px_-18px_color-mix(in_oklab,var(--primary)_55%,transparent)] transition-all duration-300 hover:-translate-y-1 hover:brightness-[0.98] hover:shadow-[0_18px_42px_-20px_color-mix(in_oklab,var(--primary)_65%,transparent)]"
            >
              <div className="pointer-events-none absolute -right-8 -top-8 size-28 rounded-full bg-primary-foreground/10 blur-2xl" />
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary-foreground/30 to-transparent" />
              <div className="relative flex items-start justify-between gap-3">
                <p className="text-[13px] font-medium text-primary-foreground/85">
                  {kpi.label}
                </p>
                <span className="flex size-10 items-center justify-center rounded-xl border border-primary-foreground/15 bg-primary-foreground/12 text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] transition-transform duration-300 group-hover:scale-105">
                  <Icon className="size-4.5" />
                </span>
              </div>

              <p className="font-display relative mt-3 text-[28px] leading-none font-semibold tracking-tight tabular-nums text-primary-foreground">
                {kpi.value}
              </p>

              <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="text-primary-foreground/80">{kpi.hint}</span>
              </div>

            </article>
          </Link>
        );
      })}
    </div>
  );
}