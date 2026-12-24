"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { mapPurchaseOrderFromApi } from "@/lib/api-sync";
import { useData } from "@/lib/context/data-context";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";
import { computeStockAges } from "@/lib/stock-age";

const PAGE = 500;

/** Umur stok dari Purchase Order untuk semua produk yang sedang dimuat. */
export function useStockAges() {
  const { products, purchaseOrders, sellouts } = useData();
  const [older, setOlder] = useState<PurchaseOrderDetail[]>([]);
  // Daftar PO utama berisi 500 terbaru; PO lama di luar itu diambil di sini.
  const truncated = isApiMode() && purchaseOrders.length >= PAGE;

  useEffect(() => {
    if (!truncated) return;
    let cancelled = false;

    void (async () => {
      const rows: PurchaseOrderDetail[] = [];
      try {
        for (let offset = PAGE; ; offset += PAGE) {
          const res = await fetchJson<{ data?: Record<string, unknown>[] }>(
            `/api/v1/transactions/purchase-orders?limit=${PAGE}&offset=${offset}`,
          );
          const page = res?.data ?? [];
          rows.push(...page.map(mapPurchaseOrderFromApi));
          if (page.length < PAGE) break;
        }
      } catch {
        // Gagal mengambil PO lama: tampilkan yang sudah ada.
      }
      if (!cancelled) setOlder(rows);
    })();

    return () => {
      cancelled = true;
    };
  }, [truncated]);

  return useMemo(() => {
    const known = new Set(purchaseOrders.map((po) => po.id));
    const orders = truncated
      ? [...purchaseOrders, ...older.filter((po) => !known.has(po.id))]
      : purchaseOrders;

    return computeStockAges(products, orders, sellouts);
  }, [products, purchaseOrders, sellouts, older, truncated]);
}
