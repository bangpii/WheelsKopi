import { storeNames } from "./master-data";
import type { PurchasePayment } from "./supplier-billing";
import { othersRecords, type OthersRecord } from "./operations-data";

// PERBAIKAN 1: Tambahkan "Sorted" ke tipe kategori
export type PurchaseOrderCategory = "Ban" | "Others" | "Sorted";

/**
 * Satu baris Purchase Order. Dibangun dari seed `othersRecords`, lalu
 * disimpan di DataContext supaya halaman Purchase Order dan Receipt PO
 * membaca sumber data yang sama.
 */
export interface PurchaseOrderDetail extends OthersRecord {
  /** Nomor PO, dipakai Receipt PO untuk memilih PO. */
  number: string;
  category: PurchaseOrderCategory;
  deliverTo: string;
  invoiceNumber: string;
  /** Total D'Price (D'Price per unit x Qty). */
  totalDPrice?: number;
  /** Penanda kenaikan harga relatif terhadap harga normal (-, -1, -2, ...). */
  priceHikeMarker?: string;
  rawPriceAfterDisc: number;
  rawsPriceAfterDiskon?: number;
  shippingFeePercent: number;
  additionalDiscount: number;
  cashbackPercent: number;
  paymentTipe: string;
  status: "Draft" | "Pending" | "Completed";
  /** true bila barang sudah diterima & stok/finance sudah diproses. */
  received?: boolean;
  /** UP manual yang ditetapkan untuk ditambahkan ke Harga Jual. */
  manualUP?: string;
  /** Khusus Ban: diskon kedua (%), dipotong setelah Discount (%). */
  discountCase?: number;
  /** true bila SSW Disc sudah dipotong ke Raws Price After Diskon. */
  sswApplied?: boolean;
  /** Id supplier, supaya profil supplier tetap terhubung walau namanya diganti. */
  supplierId?: string;
  /** Riwayat pembayaran ke supplier (cicil / lunas). */
  payments?: PurchasePayment[];
  /** Id produk Distribusi yang dipilih, supaya terisi lagi saat PO diedit. */
  productId?: string;
  /** Sub kategori barang baru dari Sales Order (mis. Velg), sebelum ada di Distribusi. */
  subKategori?: string;
  /** Nomor PO asal bila PO ini sisa barang yang belum datang. */
  splitFrom?: string;
  /** Baris Sales Order asal PO ini. */
  salesLineId?: string;
  /** Satuan tenor (ban bisa minggu). Default bulan bila kosong. */
  tenorUnit?: "bulan" | "minggu";
}

/** Harga satuan Ban/Sorted setelah diskon bertingkat: harga x (1 - d1%) x (1 - d2%). */
export function discountedUnitPrice(price: number, discount: number, discountCase = 0): number {
  return Math.max(Math.round(price * (1 - discount / 100) * (1 - discountCase / 100)), 0);
}

export function buildSeedPurchaseOrders(): PurchaseOrderDetail[] {
  return othersRecords.map((record, index) => {
    // PERBAIKAN 2: Deteksi kategori dengan lebih aman (termasuk Sorted)
    let category: PurchaseOrderCategory = "Others";
    if (record.item === "Ban") {
      category = "Ban";
    } else if (record.item === "Sorted") {
      category = "Sorted";
    }

    return {
      ...record,
      number: `PO-${record.nomorBon}`,
      category,
      deliverTo: index % 2 === 0 ? storeNames[0] : storeNames[1] ?? storeNames[0],
      invoiceNumber: `INV-PO-${record.nomorBon}`,
      rawPriceAfterDisc: Math.round(record.rawPrice * (1 - record.sswDisc / 100)),
      rawsPriceAfterDiskon: Math.round(record.rawPrice * (1 - record.sswDisc / 100)),
      shippingFeePercent: 0,
      additionalDiscount: 0,
      cashbackPercent: 0,
      paymentTipe: "BCA",
      status: "Completed",
      // Seed dianggap sudah diterima agar tidak menambah stok dua kali.
      received: true,
    };
  });
}