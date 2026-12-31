// Jembatan Sales Order -> Purchase Order. Hanya mengisi form PO; rumus tidak disentuh.
import { buildBanName, buildVelgItemCode } from "./distribusi-data";

export type SalesKind = "Ban" | "Velg" | "NonVelg" | "Sorted";

/** Isian spesifikasi barang baru di Sales Order. wide/hole = tapak/tinggi untuk Ban, lebar/PCD untuk Velg. */
export interface SalesSpec {
  ring?: string;
  wide?: string;
  hole?: string;
  et?: string;
  colour?: string;
}

export function salesKind(category: string, subKategori: string): SalesKind | "" {
  if (category === "Others") return subKategori.trim().toLowerCase() === "velg" ? "Velg" : "NonVelg";
  return category === "Ban" || category === "Sorted" ? category : "";
}

/** Gabungkan isian pendek menjadi ukuran dan nama barang, supaya tidak perlu diketik panjang. */
export function composeSalesItem(
  item: SalesSpec & { category: string; subKategori: string; merk: string; type: string; sizes: string },
) {
  const text = (value?: string) => (value ?? "").trim();
  const [merk, type, ring, wide, hole, et, colour] = [
    item.merk, item.type, item.ring, item.wide, item.hole, item.et, item.colour,
  ].map(text);
  const kind = salesKind(item.category, item.subKategori);
  if (kind === "Ban") {
    const sizes = [[wide, hole].filter(Boolean).join("/"), ring].filter(Boolean).join(" ");
    return { sizes, namaBarang: buildBanName({ merekBan: merk, typeBan: type, ukuranTapak: wide, ukuranTinggi: hole, ring }) };
  }
  if (kind === "Velg") {
    const spec = { ring, wide, hole, et, colour };
    return { sizes: buildVelgItemCode(spec), namaBarang: buildVelgItemCode({ ...spec, merekProduk: merk, typeVelg: type }) };
  }
  return { sizes: item.sizes, namaBarang: [merk, type, text(item.sizes)].filter(Boolean).join(" ") };
}
export const SO_PREFILL_KEY = "wheelskopi_so_prefill";

export interface SalesOrderPrefill {
  salesLineId: string;
  category: "Ban" | "Others" | "Sorted";
  subKategori: string;
  productId: string;
  namaBarang: string;
  supplier: string;
  deliverTo: string;
  invoiceNumber: string;
  merek: string;
  type: string;
  sizes: string;
  ring?: string;
  wide?: string;
  hole?: string;
  et?: string;
  qty: string;
  price: string;
  soNumber: string;
}
