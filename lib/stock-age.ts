// Umur stok berdasarkan tanggal pemesanan di Purchase Order.
//
// Hanya untuk tampilan: tidak mengubah stok, harga, atau perhitungan apa pun.
// Sistem tidak menyimpan "unit ini berasal dari PO mana", jadi dipakai aturan
// FIFO (barang yang dipesan lebih dulu dianggap terjual lebih dulu):
//   stok sekarang = PO paling baru, penjualan = PO sebelum itu.

import { findBanProduct } from "@/lib/ban-match";
import type { Product } from "@/lib/context/data-context";
import { parseDisplayDate } from "@/lib/display-date";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";
import type { SelloutRecord } from "@/lib/transaction-data";

export interface StockLayer {
  /** Tanggal PO (YYYY-MM-DD). Kosong = tidak ada PO yang cocok. */
  date: string;
  qty: number;
  poNumber: string;
}

interface Lot {
  date: string;
  qty: number;
  poNumber: string;
}

const norm = (value: string | undefined) => (value ?? "").trim().toLowerCase();

/** "Stok lama" = dipesan sebelum tahun berjalan. Tidak ada batas tahun ke belakang. */
export function isOldStock(date: string, today = new Date()): boolean {
  return date !== "" && Number(date.slice(0, 4)) < today.getFullYear();
}

export const yearOf = (date: string) => (date ? date.slice(0, 4) : "");

/** Ringkasan per tahun, mis. "2025: 4 · 2026: 2". */
export function summarizeByYear(layers: StockLayer[]): string {
  const totals = new Map<string, number>();

  for (const layer of layers) {
    const year = yearOf(layer.date) || "Tanpa PO";
    totals.set(year, (totals.get(year) ?? 0) + layer.qty);
  }

  return Array.from(totals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, qty]) => `${year}: ${qty}`)
    .join(" · ");
}

export function oldestDate(layers: StockLayer[]): string {
  return layers.reduce(
    (oldest, layer) => (layer.date && (!oldest || layer.date < oldest) ? layer.date : oldest),
    "",
  );
}

/** PO yang barangnya sudah diterima untuk satu produk, terbaru dulu. */
function lotsOf(
  product: Product,
  orders: PurchaseOrderDetail[],
  banOwners: Map<string, string | undefined>,
): Lot[] {
  // Barang hasil Movement hanya memakai PO cabang pemberi (origins), tidak pernah
  // PO toko sendiri walaupun nama atau kodenya sama.
  if (product.asalCabang) return [];

  const code = norm(product.kodeBarang);
  const name = norm(product.namaBarang);

  const matches = orders.filter((po) => {
    if (!po.received) return false;
    if (po.category === "Ban") return banOwners.get(po.id) === product.id;
    if (product.poNumber && po.number === product.poNumber) return true;
    if (po.productId) return po.productId === product.id;

    const orderCode = norm(po.kodeBarang);

    if (code && orderCode) return code === orderCode;

    return po.category === product.kategoriUtama && norm(po.item) === name;
  });

  // Utamakan PO toko pemilik stok; bila tidak ada (mis. stok pindahan), pakai semua.
  const owner = product.branchScope || product.stockOwner;
  const own = owner ? matches.filter((po) => po.deliverTo === owner) : matches;

  return (own.length > 0 ? own : matches)
    .map((po) => ({
      date: parseDisplayDate(po.date),
      qty: Math.max(0, Number(po.qty) || 0),
      poNumber: po.number,
    }))
    .filter((lot) => lot.date && lot.qty > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Mengambil `qty` unit dari daftar lot (dimulai dari `cursor`), mengurangi sisa lot. */
function take(lots: Lot[], qty: number, maxDate: string): StockLayer[] {
  const layers: StockLayer[] = [];
  let need = qty;

  for (const lot of lots) {
    if (need <= 0) break;
    // PO yang dipesan setelah tanggal jual tidak mungkin terjual hari itu.
    if (lot.qty <= 0 || (maxDate && lot.date > maxDate)) continue;

    const used = Math.min(lot.qty, need);
    lot.qty -= used;
    need -= used;
    layers.push({ date: lot.date, qty: used, poNumber: lot.poNumber });
  }

  // Sisa tanpa PO: stok awal / registrasi manual.
  if (need > 0) layers.push({ date: "", qty: need, poNumber: "" });

  return layers;
}

export const saleKey = (selloutId: string, productId: string) => `${selloutId}|${productId}`;

export interface StockAges {
  /** Asal PO dari stok yang masih ada, per id produk. */
  remaining: Map<string, StockLayer[]>;
  /** Asal PO dari barang yang terjual, per saleKey(selloutId, productId). */
  sold: Map<string, StockLayer[]>;
}

export function computeStockAges(
  products: Product[],
  orders: PurchaseOrderDetail[],
  sellouts: SelloutRecord[],
  origins: Record<string, StockLayer[]> = {},
): StockAges {
  const remaining = new Map<string, StockLayer[]>();
  const sold = new Map<string, StockLayer[]>();

  // Penjualan per produk.
  const sales = new Map<string, { id: string; date: string; order: string; qty: number }[]>();

  for (const sellout of sellouts) {
    for (const item of sellout.items) {
      if (item.kind === "jasa" || !item.productId) continue;

      const list = sales.get(item.productId) ?? [];
      list.push({
        id: sellout.id,
        date: sellout.dateISO ?? parseDisplayDate(sellout.date),
        order: `${sellout.time ?? ""}|${sellout.number}`,
        qty: item.qty,
      });
      sales.set(item.productId, list);
    }
  }

  // Pemilik tiap PO Ban dicari sekali saja.
  const banOwners = new Map(
    orders.filter((po) => po.category === "Ban").map((po) => [po.id, findBanProduct(products, po)?.id]),
  );

  for (const product of products) {
    // Ditambah PO cabang pemberi untuk stok hasil movement (salinan, karena take() mengurangi qty).
    const lots = [...lotsOf(product, orders, banOwners), ...(origins[product.id] ?? []).map((lot) => ({ ...lot }))].sort(
      (a, b) => b.date.localeCompare(a.date),
    );

    remaining.set(product.id, take(lots, Math.max(0, product.stok), ""));

    // Mundur dari penjualan paling baru: mengambil PO tepat sebelum sisa stok.
    const list = (sales.get(product.id) ?? []).sort(
      (a, b) => b.date.localeCompare(a.date) || b.order.localeCompare(a.order),
    );

    for (const sale of list) {
      const key = saleKey(sale.id, product.id);
      sold.set(key, [...(sold.get(key) ?? []), ...take(lots, sale.qty, sale.date)]);
    }
  }

  return { remaining, sold };
}
