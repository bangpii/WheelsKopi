"use client";

import Link from "next/link";
import { ArrowUpRight, IdCard, Megaphone, Users } from "lucide-react";
import { useClientReady } from "@/lib/context/data-context";
import { useDashboardData } from "@/lib/dashboard-scope";
import { usePayroll } from "@/lib/payroll";
import {
  countUniqueCustomers,
  filterTransactions,
} from "@/lib/dashboard-filter";
import { news } from "@/lib/warehouse-data";

interface OverviewHighlightsProps {
  startDate?: string;
  endDate?: string;
}

export function OverviewHighlights({
  startDate,
  endDate,
}: OverviewHighlightsProps) {
  const { transactions, store } = useDashboardData();
  const { employees } = usePayroll();
  const hydrated = useClientReady();

  const staff = hydrated ? employees.filter((row) => store === "All" || row.store === store) : [];
  const sourceTransactions = hydrated ? transactions : [];

  const filteredTransactions = filterTransactions(
    sourceTransactions,
    startDate,
    endDate,
  );

  const filtered = Boolean(startDate || endDate);

  const totalCustomers = countUniqueCustomers(
    filtered ? filteredTransactions : sourceTransactions,
  );

  return (
    <section
      className="grid gap-4 lg:grid-cols-12"
      aria-label="Ringkasan overview"
    >
      <Link
        href="/users"
        className="glow-surface surface group flex items-center gap-4 p-5 transition-transform hover:-translate-y-0.5 lg:col-span-3"
      >
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <IdCard className="size-5" />
        </span>
        <div>
          <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
            Pegawai
          </p>
          <p className="font-display mt-1 text-2xl font-semibold tabular-nums">
            {staff.length}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {store === "All" ? "pegawai aktif di semua toko" : `pegawai aktif di ${store}`}
          </p>
        </div>
        <ArrowUpRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </Link>

      <Link
        href="/customers"
        className="glow-surface surface group flex items-center gap-4 p-5 transition-transform hover:-translate-y-0.5 lg:col-span-3"
      >
        <span className="flex size-12 items-center justify-center rounded-2xl bg-success-soft text-success">
          <Users className="size-5" />
        </span>
        <div>
          <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
            Total Customer
          </p>
          <p className="font-display mt-1 text-2xl font-semibold tabular-nums">
            {totalCustomers}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {filtered ? "purchase pada periode ini" : "pernah purchase"}
          </p>
        </div>
        <ArrowUpRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </Link>

      <section className="glow-surface surface p-5 lg:col-span-6" aria-label="News">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <Megaphone className="size-4" />
            </span>
            <h2 className="font-display text-sm font-semibold tracking-tight">
              News &amp; Notes
            </h2>
          </div>
          <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
            Fixed info
          </span>
        </div>
        <ul className="mt-3 space-y-2">
          {news.slice(0, 2).map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-3 rounded-xl bg-muted/40 px-3 py-2"
            >
              <div>
                <p className="text-xs font-medium">{item.title}</p>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                  {item.body}
                </p>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                {item.date}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
