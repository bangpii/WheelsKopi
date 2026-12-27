// Baris Tukar Tambah untuk Report Sellout. Terpisah agar rumus sellout tidak berubah.
import type { DistribusiItem } from "./distribusi-data";
import { buildSelloutLines, type SelloutLine } from "./sellout-lines";
import type { SelloutRecord, TradeRecord } from "./transaction-data";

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
      // Tanggal tukar: uang yang dibayar pelanggan.
      const first = { ...line, id: `tt-${t.id}`, adjustment: 0 };
      if (t.status !== "Sold" || !t.soldDate) return [first];
      // Tanggal laku: uang dari pembeli barang bekas (qty 0 agar tidak dihitung dua kali).
      return [first, {
        ...first, id: `tt-${t.id}-bekas`, date: t.soldDate, name: `Bekas: ${first.name}`,
        qty: 0, distribusi: null, price: t.salePrice ?? 0, total: t.salePrice ?? 0,
      }];
    });
}
