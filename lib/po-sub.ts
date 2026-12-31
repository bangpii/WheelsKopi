// Sub kategori sebuah PO. Kolom "item" di PO berisi nama barang, jadi Velg atau bukan
// harus dibaca dari barang Distribusi-nya (urutan cari sama dengan form edit PO).
type ProductLike = { id: string; kategoriUtama: string; kodeBarang?: string; namaBarang: string; subKategori?: string };
type OrderLike = { productId?: string; kodeBarang?: string; item: string; category: string; subKategori?: string };

export function poSub(products: ProductLike[], order: OrderLike | undefined): string {
  if (!order) return "";
  const same = (a?: string, b?: string) => !!a?.trim() && a.trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  const candidates = products.filter((p) => p.kategoriUtama === order.category);
  const match =
    candidates.find((p) => p.id === order.productId) ??
    candidates.find((p) => same(p.kodeBarang, order.kodeBarang)) ??
    candidates.find((p) => same(p.namaBarang, order.item));
  // Barang yang dibuat otomatis dari PO menyimpan nama sebagai sub kategori.
  return match?.subKategori ?? (order.subKategori || order.item);
}
