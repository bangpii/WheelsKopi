// Baris Tukar Tambah untuk Report Sellout. Terpisah agar rumus sellout tidak berubah.
import type { DistribusiItem } from "./distribusi-data";
import { buildSelloutLines, type SelloutLine } from "./sellout-lines";
import { extrasTotal, type SelloutRecord, type TradeRecord } from "./transaction-data";

export function buildTradeLines(trades: TradeRecord[], products: DistribusiItem[]): SelloutLine[] {
  return trades
    .filter((t) => (t.fullPrice ?? 0) > 0)
    .flatMap((t) => {
      const full = t.fullPrice ?? 0;
      const qty = t.qty || 1;
      const [line] = buildSelloutLines(
        [{
          id: t.id, number: t.bonNumber, date: t.date, dateISO: t.date, store: t.store,
          total: full - t.price,
          items: [{ productId: t.productId ?? "", name: t.product, qty, price: full / qty }],
        } as SelloutRecord],
        products,
      );
      // Barang & jasa tambahan, masing-masing satu baris.
      const added = (t.extras?.length
        ? buildSelloutLines(
            [{
              id: t.id, number: t.bonNumber, date: t.date, dateISO: t.date, store: t.store,
              total: extrasTotal(t.extras), items: t.extras,
            } as SelloutRecord],
            products,
          )
        : []
      ).map((extra, i) => ({ ...extra, id: `tt-${t.id}-x${i}`, adjustment: 0 }));
      // Tanggal tukar: uang yang dibayar pelanggan.
      const first = { ...line, id: `tt-${t.id}`, adjustment: 0 };
      if (t.status !== "Sold" || !t.soldDate) return [first, ...added];
      // Tanggal laku: uang dari pembeli barang bekas (qty 0 agar tidak dihitung dua kali).
      return [first, ...added, {
        ...first, id: `tt-${t.id}-bekas`, date: t.soldDate, name: `Bekas: ${first.name}`,
        qty: 0, distribusi: null, price: t.salePrice ?? 0, total: t.salePrice ?? 0,
      }];
    });
}
