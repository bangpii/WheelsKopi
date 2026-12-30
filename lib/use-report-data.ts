"use client";

import { useEffect, useMemo, useState } from "react";
import { useData } from "@/lib/context/data-context";
import { fetchAll } from "@/lib/report-fetch";
import { isApiMode } from "@/lib/api";
import { usePusatStores } from "@/lib/use-branch-options";
import { mapDailySpendFromApi, mapProductFromApi, mapSelloutFromApi } from "@/lib/api-sync";

/** Data laporan: ambil SEMUA baris, bukan hanya 500 pertama. */
export function useReportData() {
  const data = useData();
  const [full, setFull] = useState<Pick<typeof data, "sellouts" | "products" | "dailySpends"> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [visit, setVisit] = useState(0);

  // Cadangan bila realtime terputus: ambil ulang saat tab dibuka lagi.
  useEffect(() => {
    const onVisible = () => { if (!document.hidden) setVisit((value) => value + 1); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (!isApiMode()) return;
    let active = true;
    Promise.all([
      fetchAll("/api/v1/transactions/sellouts"),
      fetchAll("/api/v1/products"),
      fetchAll("/api/v1/daily-spends"),
    ])
      .then(([s, p, d]) => {
        if (!active) return;
        setFull({
          sellouts: s.map(mapSelloutFromApi),
          products: p.map((row) => mapProductFromApi(row, new Map(), new Map())),
          dailySpends: d.map(mapDailySpendFromApi),
        });
        setLoadError(false);
        setUpdatedAt(new Date());
      })
      .catch(() => active && setLoadError(true));
    return () => { active = false; };
  }, [data.sellouts, data.products, data.dailySpends, visit]);

  const { sellouts: allSellouts, products, dailySpends: allSpends } = full ?? data;
  // Toko Pusat tidak ikut hitungan laporan.
  const pusat = usePusatStores();
  const sellouts = useMemo(() => allSellouts.filter((row) => !pusat.has(row.store)), [allSellouts, pusat]);
  const dailySpends = useMemo(() => allSpends.filter((row) => !pusat.has(row.store)), [allSpends, pusat]);
  return { sellouts, products, dailySpends, loadError, updatedAt };
}
