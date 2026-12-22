import { CircleDot, Disc3, House, MapPin, Package, Route, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const MEKANIK_BASE = "/mekanik";

/**
 * Nomor WhatsApp toko (format internasional, tanpa "+" dan tanpa 0 di depan).
 * GANTI dengan nomor toko yang sebenarnya.
 */
export const MEKANIK_WHATSAPP_URL = `https://wa.me/6280000000000?text=${encodeURIComponent(
  "Halo WheelsKopi, saya ingin bertanya tentang produk.",
)}`;

/** Halaman tujuan tombol stok utama. */
export const MEKANIK_STOCK_HREF = `${MEKANIK_BASE}#produk`;

/** Satu link di dalam dropdown. */
export interface MekanikNavChild {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  /** true = buka di tab baru (mis. WhatsApp). */
  external?: boolean;
}

/** Kelompok link di dalam dropdown (punya judul kecil). */
export interface MekanikNavGroup {
  title: string;
  items: MekanikNavChild[];
}

/** Kartu berwarna tema di sisi kanan dropdown. */
export interface MekanikNavFeature {
  title: string;
  description: string;
  cta: string;
  href: string;
  icon: LucideIcon;
  external?: boolean;
}

export interface MekanikNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Bila ada, menu ini punya dropdown. */
  groups?: MekanikNavGroup[];
  feature?: MekanikNavFeature;
}

/** Menu utama website mekanik (urutan = urutan tampil). */
export const MEKANIK_NAV: MekanikNavItem[] = [
  { label: "Beranda", href: MEKANIK_BASE, icon: House },
  {
    label: "Stok",
    href: `${MEKANIK_BASE}#produk`,
    icon: Package,
    groups: [
      {
        title: "Kategori",
        items: [
          {
            label: "Ban",
            description: "Ban mobil, SUV, dan performa",
            href: `${MEKANIK_BASE}#produk`,
            icon: CircleDot,
          },
          {
            label: "Velg & Suspensi",
            description: "Velg racing dan shock absorber",
            href: `${MEKANIK_BASE}#produk`,
            icon: Disc3,
          },
          {
            label: "Perlengkapan",
            description: "Filter, aksesori, dan perawatan",
            href: `${MEKANIK_BASE}#produk`,
            icon: Package,
          },
        ],
      },
    ],
  },
  { label: "Layanan", href: `${MEKANIK_BASE}#layanan`, icon: Wrench },
  { label: "Tahapan", href: `${MEKANIK_BASE}#tahapan`, icon: Route },
  { label: "Kontak", href: `${MEKANIK_BASE}#kontak`, icon: MapPin },
];
