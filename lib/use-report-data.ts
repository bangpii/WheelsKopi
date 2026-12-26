"use client";

import { useEffect, useState } from "react";
import { useData } from "@/lib/context/data-context";
import { fetchAll } from "@/lib/report-fetch";
import { isApiMode } from "@/lib/api";
import { mapDailySpendFromApi, mapProductFromApi, mapSelloutFromApi } from "@/lib/api-sync";

/** Data laporan: ambil SEMUA baris, bukan hanya 500 pertama. */
export function useReportData() {
  const data = useData();
  const [full, setFull] = useState<Pick<typeof data, "sellouts" | "products" | "dailySpends"> | null>(null);
  const [loadError, setLoadError] = useState(false);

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
      })
      .catch(() => active && setLoadError(true));
    return () => { active = false; };
  }, [data.sellouts, data.products, data.dailySpends]);

  const { sellouts, products, dailySpends } = full ?? data;
  return { sellouts, products, dailySpends, loadError };
}
