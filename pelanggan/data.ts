import {
  BadgeCheck,
  CalendarCheck,
  CircleDot,
  Disc3,
  Package,
  ShieldCheck,
  Truck,
  Wrench,
} from "lucide-react";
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

export interface StorefrontService {
  title: string;
  description: string;
  priceLabel: string;
  image: string;
  icon: LucideIcon;
}

let _products: StorefrontProduct[] = [];

export function setStorefrontProducts(products: StorefrontProduct[]) {
  _products = products;
}

export function getStorefrontProducts(): StorefrontProduct[] {
  return _products;
}

export function getStorefrontProductById(id: string): StorefrontProduct | undefined {
  return _products.find((p) => p.id === id);
}

export const storefrontCategories: StorefrontCategory[] = [
  {
    id: "ban",
    name: "Ban",
    description: "Ban mobil harian, touring, sampai performa dengan ukuran lengkap.",
    count: 48,
    image: "https://images.unsplash.com/photo-1600712242805-5f78671b24da?auto=format&fit=crop&w=1200&q=80",
    icon: CircleDot,
    href: "#produk",
  },
  {
    id: "velg",
    name: "Velg",
    description: "Velg racing, OEM, dan custom fitment untuk berbagai mobil.",
    count: 32,
    image: "https://images.unsplash.com/photo-1611821064430-0d40291922d1?auto=format&fit=crop&w=1200&q=80",
    icon: Disc3,
    href: "#produk",
  },
  {
    id: "suspensi",
    name: "Suspensi",
    description: "Shock, per, dan komponen kaki-kaki untuk kenyamanan berkendara.",
    count: 21,
    image: "https://images.unsplash.com/photo-1487754180451-c456f719a1fc?auto=format&fit=crop&w=1200&q=80",
    icon: Wrench,
    href: "#produk",
  },
  {
    id: "perlengkapan",
    name: "Perlengkapan",
    description: "Aksesori, perawatan, dan kebutuhan mobil yang siap dipakai.",
    count: 64,
    image: "https://images.unsplash.com/photo-1601362840469-51e4d8d58785?auto=format&fit=crop&w=1200&q=80",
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
    image: "https://images.unsplash.com/photo-1600712242805-5f78671b24da?auto=format&fit=crop&w=1200&q=80",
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
    image: "https://images.unsplash.com/photo-1578844251758-2f71da64c96f?auto=format&fit=crop&w=1200&q=80",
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
    image: "https://images.unsplash.com/photo-1580274455191-1c62238fa333?auto=format&fit=crop&w=1200&q=80",
    badge: "Hemat",
    rating: 4.7,
    sold: 214,
  },
  {
    id: "WK-8004",
    name: "GT Radial Champiro",
    brand: "GT Radial",
    category: "Ban",
    spec: "215/60 R16 • SUV/MPV",
    price: 980_000,
    stock: 18,
    image: "https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=1200&q=80",
    rating: 4.8,
    sold: 73,
  },
  {
    id: "WK-9001",
    name: "SSW S280 Racing",
    brand: "SSW",
    category: "Velg",
    spec: "18 x 9,5 • 6x139.7 • ET 25",
    price: 2_950_000,
    stock: 8,
    image: "https://images.unsplash.com/photo-1611821064430-0d40291922d1?auto=format&fit=crop&w=1200&q=80",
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
    image: "https://images.unsplash.com/photo-1600861195091-690c92f1d2cc?auto=format&fit=crop&w=1200&q=80",
    rating: 4.8,
    sold: 67,
  },
  {
    id: "WK-9003",
    name: "Enkei RPF1 Style",
    brand: "Enkei",
    category: "Velg",
    spec: "17 x 8,0 • 5x100 • ET 35",
    price: 3_450_000,
    stock: 6,
    image: "https://images.unsplash.com/photo-1542362567-b07e54358753?auto=format&fit=crop&w=1200&q=80",
    badge: "Premium",
    rating: 4.9,
    sold: 29,
  },
  {
    id: "WK-9101",
    name: "KYB Excel-G Shock Absorber",
    brand: "KYB",
    category: "Suspensi",
    spec: "Depan • Gas • OEM Replacement",
    price: 780_000,
    stock: 20,
    image: "https://images.unsplash.com/photo-1487754180451-c456f719a1fc?auto=format&fit=crop&w=1200&q=80",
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
    image: "https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?auto=format&fit=crop&w=1200&q=80",
    badge: "Premium",
    rating: 4.8,
    sold: 19,
  },
  {
    id: "WK-9103",
    name: "Bilstein B6 Performance",
    brand: "Bilstein",
    category: "Suspensi",
    spec: "Belakang • Heavy Duty",
    price: 2_150_000,
    stock: 10,
    image: "https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=1200&q=80",
    rating: 4.9,
    sold: 34,
  },
  {
    id: "WK-7003",
    name: "Filter Oli Denso",
    brand: "Denso",
    category: "Perlengkapan",
    spec: "Toyota Avanza • 1.3 / 1.5",
    price: 85_000,
    stock: 60,
    image: "https://images.unsplash.com/photo-1486262715619-67b85e0b08d3?auto=format&fit=crop&w=1200&q=80",
    badge: "Fast Moving",
    rating: 4.9,
    sold: 320,
  },
  {
    id: "WK-7001",
    name: "Parfum Mobil Premium",
    brand: "WheelsKopi Care",
    category: "Perlengkapan",
    spec: "Botol kaca 100ml • Tahan lama",
    price: 50_000,
    compareAt: 65_000,
    stock: 50,
    image: "https://images.unsplash.com/photo-1601362840469-51e4d8d58785?auto=format&fit=crop&w=1200&q=80",
    rating: 4.7,
    sold: 154,
  },
];

export const storefrontServices: StorefrontService[] = [
  {
    title: "Pasang Ban & Balancing",
    description: "Pemasangan rapi, balancing presisi, dan pengecekan tekanan sebelum jalan.",
    priceLabel: "Mulai Rp 75.000",
    image: "https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?auto=format&fit=crop&w=1200&q=80",
    icon: Wrench,
  },
  {
    title: "Spooring & Alignment",
    description: "Setir lurus kembali, ban lebih awet, handling mobil terasa stabil.",
    priceLabel: "Mulai Rp 250.000",
    image: "https://images.unsplash.com/photo-1625047509168-a7026f36de04?auto=format&fit=crop&w=1200&q=80",
    icon: CalendarCheck,
  },
  {
    title: "Ganti Velg & Fitment",
    description: "Konsultasi PCD, offset, dan ukuran agar tampilan pas tanpa ganggu kenyamanan.",
    priceLabel: "Konsultasi gratis",
    image: "https://images.unsplash.com/photo-1494976388531-d1058494cdd8?auto=format&fit=crop&w=1200&q=80",
    icon: Disc3,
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
