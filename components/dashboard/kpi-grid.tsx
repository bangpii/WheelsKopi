"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Boxes, PackageCheck, TriangleAlert, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";

interface KpiGridProps {
  startDate?: string;
  endDate?: string;
}

const ICONS = [Wallet, PackageCheck, Boxes, TriangleAlert];

function toPoints(values: number[]): string {
  if (values.length === 0) return "";
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;

  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100;
      const y = 30 - ((value - min) / range) * 26;

      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

// PERHATIKAN: Menggunakan "export function", BUKAN "export default function"
export function KpiGrid({ startDate, endDate }: KpiGridProps) {
  const { products, transactions } = useData();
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
      change: "+12.5%",
      trend: "up" as const,
      hint: startDate || endDate ? "dari filter tanggal" : "total keseluruhan",
      spark: [10, 15, 8, 22, 18, 30, 25],
      href: "/profit",
    },
    {
      label: "Unit Terjual",
      value: totalUnits.toString(),
      change: "+8.2%",
      trend: "up" as const,
      hint: "unit dari transaksi",
      spark: [5, 8, 12, 10, 15, 20, 18],
      href: "/profit",
    },
    {
      label: "Total Produk",
      value: products.length.toString(),
      change: "+2.1%",
      trend: "up" as const,
      hint: "produk aktif",
      spark: [20, 22, 24, 24, 26, 28, 30],
      href: "/products",
    },
    {
      label: "Perlu Restock",
      value: criticalStock.toString(),
      change: "-1.5%",
      trend: "down" as const,
      hint: "SKU di bawah batas",
      spark: [10, 8, 9, 5, 4, 3, 3],
      href: "/stock-list",
    },
  ];

  if (!mounted) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="surface p-5 h-[180px] animate-pulse bg-muted/40 rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {dynamicKpis.map((kpi, index) => {
        const Icon = ICONS[index] ?? Wallet;
        const positive = kpi.trend === "up";
        const TrendIcon = positive ? TrendingUp : TrendingDown;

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
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                    positive ? "bg-primary-foreground/18 text-primary-foreground" : "bg-black/15 text-primary-foreground/90"
                  }`}
                >
                  <TrendIcon className="size-3.5" />
                  {kpi.change}
                </span>
                <span className="text-primary-foreground/80">{kpi.hint}</span>
              </div>

              <svg
                viewBox="0 0 100 32"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="relative mt-4 h-9 w-full overflow-visible"
              >
                <polyline
                  points={toPoints(kpi.spark)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  className="text-primary-foreground/85"
                />
              </svg>
            </article>
          </Link>
        );
      })}
    </div>
  );
}