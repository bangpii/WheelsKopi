import { displayDate } from "@/lib/transaction-data";
import { isOldStock, oldestDate, summarizeByYear, type StockLayer } from "@/lib/stock-age";

/** Penanda asal tahun stok. Kuning = ada barang dari pemesanan tahun lalu atau lebih lama. */
export function StockAgeBadge({ layers }: { layers: StockLayer[] }) {
  if (layers.length === 0) return <span className="text-muted-foreground">-</span>;

  const oldest = oldestDate(layers);

  if (!oldest) return <span className="text-muted-foreground">Tanpa PO</span>;

  const old = isOldStock(oldest);
  const detail = layers
    .map((layer) =>
      layer.date ? `${layer.poNumber} · ${displayDate(layer.date)} · ${layer.qty} unit` : `Tanpa PO · ${layer.qty} unit`,
    )
    .join("\n");

  return (
    <span
      title={detail}
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${
        old ? "bg-warning-soft text-warning" : "bg-success-soft text-success"
      }`}
    >
      {old ? "Stok Lama · " : ""}
      {summarizeByYear(layers)}
    </span>
  );
}
