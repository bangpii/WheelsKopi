"use client";

// Satu sumber hitungan untuk Report Profit dan Analytics & Profit.
import { inProfitPeriod, useProfitFilter } from "@/lib/profit-filter";
import { movementProfitRows, useTransfers } from "@/lib/movement";
import { usePosSettings } from "@/lib/pos";
import { buildReportData, unitCostOf } from "@/lib/report-data";
import { useFormStores } from "@/lib/use-branch-options";
import { useReportData } from "@/lib/use-report-data";

export function useProfitSummary() {
  const { sellouts, products, dailySpends, loadError, updatedAt } = useReportData();
  const filter = useProfitFilter();
  const { transfers } = useTransfers();
  usePosSettings();
  // Website cabang tidak punya filter toko, jadi nama rekening mengikuti toko itu sendiri.
  const { storeNames, pickStore } = useFormStores();
  const selectedStore = pickStore ? filter.store : "Semua Toko";
  const labelStore = selectedStore !== "Semua Toko" ? selectedStore : !pickStore || storeNames.length === 1 ? (storeNames[0] ?? "") : "";
  const inPeriod = (date: string) => inProfitPeriod(filter, date);

  const filteredSellouts = selectedStore === "Semua Toko" ? sellouts : sellouts.filter((row) => row.store === selectedStore);
  const periodSellouts = filteredSellouts.filter((s) => inPeriod(s.dateISO ?? s.date));
  const report = buildReportData(periodSellouts, products);

  // Pembayaran Movement adalah pembelian stok: modalnya sudah dihitung di HPP
  // saat barang terjual, jadi tidak dihitung lagi sebagai biaya.
  const totalSpend = dailySpends
    .filter((row) => row.category !== "Movement" && (selectedStore === "Semua Toko" || row.store === selectedStore) && inPeriod(row.dateISO || row.date))
    .reduce((sum, row) => sum + (row.total || row.amount || 0), 0);

  const movementRows = movementProfitRows(transfers, selectedStore === "Semua Toko" ? "" : selectedStore)
    .filter((row) => inPeriod(row.date));
  const movementRevenue = movementRows.reduce((sum, row) => sum + row.revenue, 0);
  const movementProfit = movementRows.reduce((sum, row) => sum + row.profit, 0);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const noCost = Array.from(new Set(periodSellouts.flatMap((s) => s.items)
    .filter((i) => i.kind !== "jasa" && !unitCostOf(i, productMap.get(i.productId)))
    .map((i) => i.name)));

  const netProfit = report.profit + movementProfit - totalSpend;
  const margin = report.revenue === 0 ? 0 : (report.profit / report.revenue) * 100;
  const netRevenue = report.revenue + movementRevenue;
  const netMargin = netRevenue === 0 ? 0 : (netProfit / netRevenue) * 100;

  return {
    sellouts, products, loadError, updatedAt, selectedStore, labelStore, filteredSellouts, periodSellouts,
    report, totalSpend, movementRows, movementRevenue, movementProfit, noCost, netProfit, margin, netMargin,
  };
}
