import { CircleDot, Disc3, House, MapPin, Package, Route, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const PELANGGAN_BASE = "/pelanggan";

/**
 * Nomor WhatsApp toko (format internasional, tanpa "+" dan tanpa 0 di depan).
 * GANTI dengan nomor toko yang sebenarnya.
 */
export const PELANGGAN_WHATSAPP_URL = `https://wa.me/6280000000000?text=${encodeURIComponent(
  "Halo WheelsKopi, saya ingin bertanya tentang produk.",
)}`;

/** Halaman tujuan tombol belanja utama. */
export const PELANGGAN_SHOP_HREF = `${PELANGGAN_BASE}#produk`;

/** Halaman keranjang. */
export const PELANGGAN_CART_HREF = `${PELANGGAN_BASE}/keranjang`;

/** Satu link di dalam dropdown. */
export interface PelangganNavChild {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  /** true = buka di tab baru (mis. WhatsApp). */
  external?: boolean;
}

/** Kelompok link di dalam dropdown (punya judul kecil). */
export interface PelangganNavGroup {
  title: string;
  items: PelangganNavChild[];
}

/** Kartu merah di sisi kanan dropdown. */
export interface PelangganNavFeature {
  title: string;
  description: string;
  cta: string;
  href: string;
  icon: LucideIcon;
  external?: boolean;
}

export interface PelangganNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Bila ada, menu ini punya dropdown. */
  groups?: PelangganNavGroup[];
  feature?: PelangganNavFeature;
}

/** Menu utama website pelanggan (urutan = urutan tampil). */
export const PELANGGAN_NAV: PelangganNavItem[] = [
  { label: "Beranda", href: PELANGGAN_BASE, icon: House },
  {
    label: "Produk",
    href: `${PELANGGAN_BASE}#produk`,
    icon: Package,
    groups: [
      {
        title: "Kategori",
        items: [
          {
            label: "Ban",
            description: "Ban mobil, SUV, dan performa",
            href: `${PELANGGAN_BASE}#produk`,
            icon: CircleDot,
          },
          {
            label: "Velg & Suspensi",
            description: "Velg racing dan shock absorber",
            href: `${PELANGGAN_BASE}#produk`,
            icon: Disc3,
          },
          {
            label: "Perlengkapan",
            description: "Filter, aksesori, dan perawatan",
            href: `${PELANGGAN_BASE}#produk`,
            icon: Package,
          },
        ],
      },
    ],
  },
  { label: "Layanan", href: `${PELANGGAN_BASE}#layanan`, icon: Wrench },
  { label: "Tahapan", href: `${PELANGGAN_BASE}#tahapan`, icon: Route },
  { label: "Kontak", href: `${PELANGGAN_BASE}#kontak`, icon: MapPin },
];
