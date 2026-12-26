// Pembagian penjualan per akun. Hanya untuk tampilan dan laporan:
// tidak mengubah stok, harga, metode pembayaran, atau Debit/Kredit.
import type { DistribusiItem } from "./distribusi-data";

export const SALES_ACCOUNTS = ["BCA", "CV Koko Wheels (OCBC)", "Sorted"] as const;

export type SalesAccount = (typeof SALES_ACCOUNTS)[number];

/** Velg = produk non-Ban dengan sub kategori "Velg". */
export function isVelgProduct(product: DistribusiItem | undefined): boolean {
  return (
    !!product &&
    product.kategori !== "Ban" &&
    (product.subKategori ?? "").trim().toLowerCase() === "velg"
  );
}

/** Jasa dan barang kategori Sorted masuk akun Sorted. */
export function accountOf(product: DistribusiItem | undefined, kind?: string): SalesAccount {
  if (kind === "jasa" || (product?.kategori === "Sorted" && !isVelgProduct(product))) return SALES_ACCOUNTS[2];
  return isVelgProduct(product) ? SALES_ACCOUNTS[1] : SALES_ACCOUNTS[0];
}
