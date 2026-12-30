// Pembagian penjualan per akun. Hanya untuk tampilan dan laporan:
// tidak mengubah stok, harga, metode pembayaran, atau Debit/Kredit.
import type { DistribusiItem } from "./distribusi-data";

export const SALES_ACCOUNTS = ["ban", "velg", "nonvelg", "sorted"] as const;

export type SalesAccount = (typeof SALES_ACCOUNTS)[number];

export const ACCOUNT_CATEGORY: Record<SalesAccount, string> = {
  ban: "Ban",
  velg: "Velg",
  nonvelg: "Non Velg",
  sorted: "Sorted",
};

/** Rekening bawaan bila toko belum mengaturnya di Stock Owner & Rekening. */
export const DEFAULT_REKENING: Record<SalesAccount, string> = {
  ban: "BCA",
  velg: "CV Koko Wheels (OCBC)",
  nonvelg: "BCA",
  sorted: "Sorted",
};

/** Velg = produk non-Ban dengan sub kategori "Velg". */
export function isVelgProduct(product: DistribusiItem | undefined): boolean {
  return (
    !!product &&
    product.kategori !== "Ban" &&
    (product.subKategori ?? "").trim().toLowerCase() === "velg"
  );
}

/** Jasa dan barang kategori Sorted masuk Sorted; sisanya dibagi Velg, Ban, Non Velg. */
export function accountOf(product: DistribusiItem | undefined, kind?: string): SalesAccount {
  if (kind === "jasa") return "sorted";
  if (isVelgProduct(product)) return "velg";
  if (product?.kategori === "Sorted") return "sorted";
  return product?.kategori === "Ban" ? "ban" : "nonvelg";
}
