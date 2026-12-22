import { BadgeCheck, ShieldCheck, Truck, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const STOREFRONT_WHATSAPP = "https://wa.me/6281234567890?text=Halo%20WheelsKopi%2C%20saya%20ingin%20tanya%20produk.";

export interface StorefrontProduct {
  id: string;
  name: string;
  brand: string;
  category: "Ban" | "Others" | "Sorted" | "Velg" | "Suspensi" | "Perlengkapan";
  spec: string;
  price: number;
  compareAt?: number;
  stock: number;
  image: string;
  badge?: string;
}

export interface StorefrontBenefit {
  title: string;
  description: string;
  icon: LucideIcon;
}

export const storefrontBenefits: StorefrontBenefit[] = [
  {
    title: "Gratis Pemasangan",
    description: "Pemasangan ban dan velg gratis untuk pembelian di toko.",
    icon: Wrench,
  },
  {
    title: "Garansi Resmi",
    description: "Semua produk bergaransi resmi distributor dan pabrikan.",
    icon: ShieldCheck,
  },
  {
    title: "Stok Real-time",
    description: "Jumlah stok yang tampil mengikuti ketersediaan gudang.",
    icon: BadgeCheck,
  },
  {
    title: "Kirim Cepat",
    description: "Pengiriman area kota di hari yang sama untuk stok tersedia.",
    icon: Truck,
  },
];

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}
