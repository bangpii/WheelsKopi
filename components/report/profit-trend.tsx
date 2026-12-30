"use client";

import { useState } from "react";
import { rupiah } from "@/lib/dashboard-data";
import { dayLabel, type ReportDay } from "@/lib/report-data";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Ags", "Sep", "Okt", "Nov", "Des"];
const SERIES = [
  { key: "revenue", label: "Omzet", color: "bg-[#d51f2b] dark:bg-[#e5484d]" },
  { key: "profit", label: "Laba Kotor", color: "bg-[#2a78d6] dark:bg-[#3987e5]" },
] as const;

/** Omzet vs Laba Kotor per hari; lebih dari 45 hari digabung per bulan. */
export function ProfitTrend({ days }: { days: ReportDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const monthly = days.length > 45;
  const points = new Map<string, { label: string; revenue: number; profit: number }>();
  for (const day of days) {
    const key = monthly ? day.key.slice(0, 7) : day.key;
    const point = points.get(key) ?? {
      label: monthly ? `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}` : dayLabel(key),
      revenue: 0,
      profit: 0,
    };
    point.revenue += day.revenue;
    point.profit += day.profit;
    points.set(key, point);
  }
  const rows = Array.from(points.values());
  const max = Math.max(0, ...rows.flatMap((r) => [r.revenue, r.profit]));
  const min = Math.min(0, ...rows.flatMap((r) => [r.revenue, r.profit]));
  const span = max - min || 1;
  const zero = (-min / span) * 100;
  const active = hover === null ? rows[rows.length - 1] : rows[hover];

  return (
    <section className="surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">Tren {monthly ? "Bulanan" : "Harian"}</h2>
          <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
            {SERIES.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-sm ${s.color}`} />{s.label}</span>
            ))}
          </div>
        </div>
        {active && (
          <p className="text-right text-xs text-muted-foreground" aria-live="polite">
            <span className="block font-semibold text-foreground">{active.label}</span>
            Omzet <span className="font-mono text-foreground">{rupiah.format(active.revenue)}</span> · Laba Kotor{" "}
            <span className="font-mono text-foreground">{rupiah.format(active.profit)}</span>
          </p>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Belum ada penjualan pada periode ini.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <p className="mb-1 font-mono text-[10px] text-muted-foreground">{rupiah.format(max)}</p>
          <div className="flex h-56 items-stretch gap-1 border-t border-border/60" onMouseLeave={() => setHover(null)}>
            {rows.map((row, index) => (
              <button
                key={row.label}
                type="button"
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                aria-label={`${row.label}: Omzet ${rupiah.format(row.revenue)}, Laba Kotor ${rupiah.format(row.profit)}`}
                className={`relative min-w-7 flex-1 rounded-sm ${hover === index ? "bg-muted/60" : ""}`}
              >
                <span className="absolute inset-x-0 border-t border-border" style={{ bottom: `${zero}%` }} />
                <span className="absolute inset-0 flex justify-center gap-0.5">
                  {SERIES.map((s) => {
                    const value = row[s.key];
                    const height = (Math.abs(value) / span) * 100;
                    return (
                      <span key={s.key} className="relative w-full max-w-4">
                        <span
                          className={`absolute inset-x-0 ${value < 0 ? "rounded-b" : "rounded-t"} ${s.color}`}
                          style={{ height: `${height}%`, bottom: `${value < 0 ? zero - height : zero}%` }}
                        />
                      </span>
                    );
                  })}
                </span>
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>{rows[0].label}</span>
            {rows.length > 1 && <span>{rows[rows.length - 1].label}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
