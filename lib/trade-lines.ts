// Baris Tukar Tambah untuk Report Sellout. Terpisah agar rumus sellout tidak berubah.
import { rupiah } from "./dashboard-data";
import type { DistribusiItem } from "./distribusi-data";
import { buildSelloutLines, type SelloutLine } from "./sellout-lines";
import { extrasTotal, tradeNet, type SelloutRecord, type TradeRecord } from "./transaction-data";

export function buildTradeLines(trades: TradeRecord[], products: DistribusiItem[]): SelloutLine[] {
  return trades
    .filter((t) => (t.fullPrice ?? 0) > 0)
    .flatMap((t) => {
      const full = t.fullPrice ?? 0;
      const qty = t.qty || 1;
      const [line] = buildSelloutLines(
        [{
          id: t.id, number: t.bonNumber, date: t.date, dateISO: t.date, store: t.store,
          total: Math.max(tradeNet(t), 0) - extrasTotal(t.extras),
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
      const method = t.paymentMethod === "tf" ? "TF" as const : t.paymentMethod === "cash" ? "Cash" as const : undefined;
      const first = { ...line, id: `tt-${t.id}`, adjustment: 0, method, note: `Potong barang bekas ${rupiah.format(t.price)}` };
      // Hasil jual barang bekas hanya dicatat di Trade Sellout dan Finance Store.
      const lines = [first, ...added.map((extra) => ({ ...extra, method }))];
      // Barang bekas lebih mahal: tidak ada uang masuk, selisihnya sudah tercatat di Daily Spend.
      return tradeNet(t) < 0 ? lines.map((l) => ({ ...l, adjustment: 0, total: 0 })) : lines;
    });
}
