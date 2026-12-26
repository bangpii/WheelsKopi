"use client";

import { createContext, useContext, useMemo } from "react";
import { useData } from "@/lib/context/data-context";
import { useReportData } from "@/lib/use-report-data";
import { selloutToTransaction } from "@/lib/synced-data";
import { useFormStores } from "@/lib/use-branch-options";

/**
 * Data dashboard untuk satu cakupan toko. Website cabang: hanya tokonya sendiri.
 * Website pusat: "All" atau cabang yang dipilih di filter.
 */
export function useScopedDashboard(selected: string) {
  const { products, suppliers } = useData();
  // Semua baris sellout, sama dengan yang dipakai halaman Report.
  const { sellouts } = useReportData();
  const { storeNames, pickStore } = useFormStores();
  const store = pickStore ? selected : (storeNames[0] ?? "All");

  return useMemo(() => {
    const scopedSellouts = store === "All" ? sellouts : sellouts.filter((row) => row.store === store);

    return {
      store,
      suppliers,
      // Website cabang: daftar produk sudah dibatasi server untuk cabang itu.
      products: !pickStore || store === "All" ? products : products.filter((row) => row.stockOwner === store),
      sellouts: scopedSellouts,
      transactions: scopedSellouts
        .map(selloutToTransaction)
        .sort((a, b) => `${b.tanggal} ${b.time}`.localeCompare(`${a.tanggal} ${a.time}`)),
    };
  }, [store, pickStore, products, suppliers, sellouts]);
}

export type DashboardScope = ReturnType<typeof useScopedDashboard>;

export const DashboardContext = createContext<DashboardScope | null>(null);

export function useDashboardData(): DashboardScope {
  const scope = useContext(DashboardContext);

  if (!scope) throw new Error("useDashboardData harus dipakai di dalam Dashboard.");

  return scope;
}
