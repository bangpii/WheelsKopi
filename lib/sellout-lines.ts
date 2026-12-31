// Baris barang & jasa yang terjual, untuk Report Sellout.
// Pembagian menu ini khusus laporan penjualan, berbeda dengan menu Distribusi.
import type { DistribusiItem } from "./distribusi-data";
import type { SelloutRecord } from "./transaction-data";
import { itemPayKind } from "./sellout-payment";
import { accountOf, isVelgProduct, type SalesAccount } from "./sales-account";

export type SelloutGroup = "Ban" | "Other Velg" | "Other Non Velg" | "Sorted";

export interface SelloutLine {
  id: string;
  date: string;
  number: string;
  store: string;
  name: string;
  group: SelloutGroup;
  /** Sub menu: Ban, Per, Parfum, Jasa, dan seterusnya. */
  sub: string;
  account: SalesAccount;
  method?: "TF" | "Cash";
  /** Keterangan tambahan di bawah nama barang (mis. potongan Tukar Tambah). */
  note?: string;
  qty: number;
  /** Harga per unit dari menu Distribusi; null untuk jasa. */
  distribusi: DistribusiPrices | null;
  /** Harga jual per unit seperti di bon sellout. */
  price: number;
  /** Selisih total bon terhadap harga x qty (diskon, dll). */
  adjustment: number;
  total: number;
}

export interface DistribusiPrices {
  hargaAsli: number;
  hargaJual: number;
}

/** Sama dengan kolom Harga Asli dan Harga Jual di menu Distribusi (0 = belum diisi). */
export function distribusiPrices(product: DistribusiItem | undefined): DistribusiPrices {
  return {
    hargaAsli: product?.standarPrice || product?.hargaModalAsli || 0,
    hargaJual: product?.hargaModalToko || 0,
  };
}

function classify(product: DistribusiItem | undefined, kind?: string): { group: SelloutGroup; sub: string } {
  if (kind === "jasa") return { group: "Sorted", sub: "Jasa" };
  if (isVelgProduct(product)) return { group: "Other Velg", sub: "Velg" };
  if (product?.kategori === "Sorted") return { group: "Sorted", sub: product.subKategori || "Lain-lain" };
  if (product?.kategori === "Ban") return { group: "Ban", sub: "Ban" };
  return { group: "Other Non Velg", sub: product?.subKategori || "Lain-lain" };
}

export function buildSelloutLines(sellouts: SelloutRecord[], products: DistribusiItem[]): SelloutLine[] {
  const productMap = new Map(products.map((p) => [p.id, p]));

  return sellouts.flatMap((sellout) => {
    const base = { date: sellout.dateISO ?? sellout.date, number: sellout.number, store: sellout.store };

    if (sellout.items.length === 0) {
      const kind = sellout.paymentKind;
      return [{
        ...base, method: kind === "debit" || kind === "tf" ? "TF" as const : kind === "kredit" || kind === "cash" ? "Cash" as const : undefined, id: sellout.id, name: "Tanpa rincian barang", group: "Other Non Velg" as const, sub: "Lain-lain",
        account: accountOf(undefined), qty: 0, distribusi: distribusiPrices(undefined), price: 0, adjustment: 0, total: sellout.total,
      }];
    }

    const gross = sellout.items.reduce((sum, item) => sum + item.qty * item.price, 0);
    let remaining = sellout.total;

    return sellout.items.map((item, index) => {
      const product = productMap.get(item.productId);
      const subtotal = item.qty * item.price;
      // Baris terakhir menampung sisa pembulatan supaya total sama dengan bon.
      const total = index === sellout.items.length - 1
        ? remaining
        : Math.round(gross > 0 ? (subtotal * sellout.total) / gross : 0);
      remaining -= total;

      const kind = itemPayKind(item, sellout.paymentKind);

      return {
        ...base,
        method: kind === "debit" ? "TF" as const : kind === "kredit" ? "Cash" as const : undefined,
        id: `${sellout.id}-${index}`,
        name: product?.namaBarang || item.name,
        ...classify(product, item.kind),
        account: accountOf(product, item.kind),
        qty: item.qty,
        distribusi: item.kind === "jasa" ? null : distribusiPrices(product),
        price: item.price,
        adjustment: total - subtotal,
        total,
      };
    });
  });
}
