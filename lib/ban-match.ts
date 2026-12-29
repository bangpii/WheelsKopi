// Pencocokan Purchase Order BAN dengan barang di Menu Distribusi.
//
// Dulu barang dicari dengan "Kode Barang ATAU nama" dan yang pertama ketemu
// dipakai. Bila beberapa ban punya Kode Barang yang sama (mis. "-"), stok semua
// PO masuk ke baris paling atas. Urutan sekarang:
//   1. barang yang dipilih di form PO (productId)
//   2. nama barang yang sama
//   3. kode barang, hanya bila kodenya dipakai tepat satu barang

import type { Product } from "@/lib/context/data-context";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";

const norm = (value: string | undefined) => (value ?? "").trim().toLowerCase();

export function findBanProduct(
  products: Product[],
  po: PurchaseOrderDetail,
): Product | undefined {
  // Barang titipan dari Movement tidak pernah digabung dengan PO cabang sendiri.
  const own = products.filter((product) => !product.asalCabang);

  const chosen = po.productId ? own.find((product) => product.id === po.productId) : undefined;

  if (chosen) return chosen;

  const bans = own.filter((product) => product.kategoriUtama === "Ban");
  const name = norm(po.item);
  const code = norm(po.kodeBarang);
  const byName = name ? bans.filter((product) => norm(product.namaBarang) === name) : [];

  if (byName.length > 0) {
    return (
      byName.find((product) => product.poNumber === po.number) ??
      byName.find((product) => (product.branchScope || product.stockOwner) === po.deliverTo) ??
      byName[0]
    );
  }

  const byCode = code ? bans.filter((product) => norm(product.kodeBarang) === code) : [];

  return byCode.length === 1 ? byCode[0] : undefined;
}
