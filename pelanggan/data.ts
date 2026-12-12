import {
  BadgeCheck,
  CircleDot,
  Disc3,
  Package,
  ShieldCheck,
  Truck,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const STOREFRONT_WHATSAPP = "https://wa.me/6280000000000";

export interface StorefrontProduct {
  id: string;
  name: string;
  brand: string;
  category: "Ban" | "Velg" | "Suspensi" | "Perlengkapan";
  spec: string;
  price: number;
  compareAt?: number;
  stock: number;
  image: string;
  badge?: string;
  rating: number;
  sold: number;
}

export interface StorefrontCategory {
  id: string;
  name: string;
  description: string;
  count: number;
  image: string;
  icon: LucideIcon;
  href: string;
}

export interface StorefrontBenefit {
  title: string;
  description: string;
  icon: LucideIcon;
}

export interface StorefrontTestimonial {
  name: string;
  city: string;
  car: string;
  quote: string;
  rating: number;
  initials: string;
}

export const storefrontCategories: StorefrontCategory[] = [
  {
    id: "ban",
    name: "Ban",
    description: "Ban tubeless & bias untuk mobil harian sampai performa.",
    count: 48,
    image: "/pelanggan/produk-1.jpg",
    icon: CircleDot,
    href: "#produk",
  },
  {
    id: "velg",
    name: "Velg",
    description: "Racing, OEM, dan custom fitment dengan banyak pilihan ring.",
    count: 32,
    image: "/pelanggan/produk-4.jpg",
    icon: Disc3,
    href: "#produk",
  },
  {
    id: "suspensi",
    name: "Suspensi",
    description: "Shock absorber, per, coilover, dan komponen kaki-kaki.",
    count: 21,
    image: "/pelanggan/produk-6.jpg",
    icon: Wrench,
    href: "#produk",
  },
  {
    id: "perlengkapan",
    name: "Perlengkapan",
    description: "Filter, parfum, aksesori, dan kebutuhan berkendara lain.",
    count: 64,
    image: "/pelanggan/produk-8.jpg",
    icon: Package,
    href: "#produk",
  },
];

export const storefrontProducts: StorefrontProduct[] = [
  {
    id: "WK-8001",
    name: "Bridgestone Ecopia EP150",
    brand: "Bridgestone",
    category: "Ban",
    spec: "195/65 R15 • Tubeless",
    price: 1_050_000,
    compareAt: 1_250_000,
    stock: 24,
    image: "/pelanggan/produk-1.jpg",
    badge: "Terlaris",
    rating: 4.9,
    sold: 128,
  },
  {
    id: "WK-8002",
    name: "Michelin Primacy 4",
    brand: "Michelin",
    category: "Ban",
    spec: "205/55 R16 • Tubeless",
    price: 1_450_000,
    stock: 16,
    image: "/pelanggan/produk-2.jpg",
    badge: "Premium",
    rating: 4.8,
    sold: 96,
  },
  {
    id: "WK-8003",
    name: "Achilles 2233",
    brand: "Achilles",
    category: "Ban",
    spec: "185/70 R14 • Tubeless",
    price: 625_000,
    compareAt: 720_000,
    stock: 32,
    image: "/pelanggan/produk-3.jpg",
    badge: "Hemat",
    rating: 4.7,
    sold: 214,
  },
  {
    id: "WK-9001",
    name: "SSW S280 Racing",
    brand: "SSW",
    category: "Velg",
    spec: "18 x 9,5 • 6x139.7 • ET 25",
    price: 2_950_000,
    stock: 8,
    image: "/pelanggan/produk-4.jpg",
    badge: "Stok Terbatas",
    rating: 4.9,
    sold: 41,
  },
  {
    id: "WK-9002",
    name: "HSR Mesh Ring 17",
    brand: "HSR",
    category: "Velg",
    spec: "17 x 7,5 • 5x114.3 • ET 40",
    price: 1_850_000,
    stock: 12,
    image: "/pelanggan/produk-5.jpg",
    rating: 4.8,
    sold: 67,
  },
  {
    id: "WK-9101",
    name: "KYB Excel-G Shock Absorber",
    brand: "KYB",
    category: "Suspensi",
    spec: "Depan • Gas • OEM Replacement",
    price: 780_000,
    stock: 20,
    image: "/pelanggan/produk-6.jpg",
    badge: "Original",
    rating: 4.9,
    sold: 88,
  },
  {
    id: "WK-9102",
    name: "Eibach Pro-Kit Coil Spring",
    brand: "Eibach",
    category: "Suspensi",
    spec: "Set 4 pcs • Lowering 30mm",
    price: 3_250_000,
    stock: 5,
    image: "/pelanggan/produk-7.jpg",
    badge: "Premium",
    rating: 4.8,
    sold: 19,
  },
  {
    id: "WK-7003",
    name: "Filter Oli Denso",
    brand: "Denso",
    category: "Perlengkapan",
    spec: "Toyota Avanza • 1.3 / 1.5",
    price: 85_000,
    stock: 60,
    image: "/pelanggan/produk-8.jpg",
    badge: "Fast Moving",
    rating: 4.9,
    sold: 320,
  },
  {
    id: "WK-7001",
    name: "Parfum Mobil Lavender",
    brand: "Lavender",
    category: "Perlengkapan",
    spec: "Botol kaca 100ml • Tahan lama",
    price: 50_000,
    compareAt: 65_000,
    stock: 50,
    image: "/pelanggan/produk-3.jpg",
    rating: 4.7,
    sold: 154,
  },
  {
    id: "WK-7002",
    name: "Centering Mur Roda Alumunium",
    brand: "Racing",
    category: "Perlengkapan",
    spec: "M12 x 1.5 • Set 4 pcs",
    price: 40_000,
    stock: 100,
    image: "/pelanggan/produk-6.jpg",
    rating: 4.8,
    sold: 275,
  },
];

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

export const storefrontTestimonials: StorefrontTestimonial[] = [
  {
    name: "Rizky Pratama",
    city: "Medan",
    car: "Honda Brio",
    quote:
      "Prosesnya cepat, stafnya paham fitment. Ban langsung dipasang dan balancing tanpa nunggu lama.",
    rating: 5,
    initials: "RP",
  },
  {
    name: "Dewi Anggraini",
    city: "Deli Serdang",
    car: "Toyota Avanza",
    quote:
      "Harga sesuai yang tampil di website, stok juga akurat. Cocok buat yang tidak mau bolak-balik ke toko.",
    rating: 5,
    initials: "DA",
  },
  {
    name: "Fajar Sinaga",
    city: "Binjai",
    car: "Mitsubishi Triton",
    quote:
      "Velg ring 18 datang sesuai deskripsi. Konsultasi PCD dibantu sampai yakin sebelum checkout.",
    rating: 5,
    initials: "FS",
  },
];

export const storefrontFaq = [
  {
    question: "Apakah bisa pasang di toko?",
    answer:
      "Bisa. Semua pembelian ban dan velg bisa langsung dipasang di toko selama slot pemasangan tersedia.",
  },
  {
    question: "Bagaimana cara cek stok?",
    answer:
      "Jumlah stok di setiap kartu produk mengikuti data gudang. Stok akan diperbarui otomatis dari dashboard.",
  },
  {
    question: "Apakah harga sudah termasuk pajak?",
    answer:
      "Harga yang tampil adalah harga jual toko. Untuk pengiriman luar kota, ongkir dihitung terpisah.",
  },
];

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}
