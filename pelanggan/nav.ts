import {
  Activity,
  BadgePercent,
  Bot,
  CalendarCheck,
  Car,
  CircleDot,
  CircleHelp,
  Clock,
  Cog,
  Coffee,
  Disc3,
  Droplets,
  Gauge,
  Gift,
  House,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Ruler,
  Scale,
  SprayCan,
  Store,
  Tag,
  TicketPercent,
  Truck,
  Wrench,
} from "lucide-react";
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
    label: "Ban",
    href: `${PELANGGAN_BASE}/ban`,
    icon: CircleDot,
    groups: [
      {
        title: "Berdasarkan Kendaraan",
        items: [
          {
            label: "Ban Mobil Penumpang",
            description: "Sedan, hatchback, dan MPV harian",
            href: `${PELANGGAN_BASE}/ban?jenis=penumpang`,
            icon: Car,
          },
          {
            label: "Ban SUV & Pickup",
            description: "Kuat untuk beban dan medan berat",
            href: `${PELANGGAN_BASE}/ban?jenis=suv`,
            icon: Truck,
          },
          {
            label: "Ban Performa",
            description: "Cengkeraman maksimal untuk gaya sporty",
            href: `${PELANGGAN_BASE}/ban?jenis=performa`,
            icon: Gauge,
          },
        ],
      },
      {
        title: "Berdasarkan Ukuran Ring",
        items: [
          {
            label: "Ring 13 - 15",
            description: "Mobil kompak dan city car",
            href: `${PELANGGAN_BASE}/ban?ring=13-15`,
            icon: Ruler,
          },
          {
            label: "Ring 16 - 18",
            description: "Sedan, MPV, dan SUV menengah",
            href: `${PELANGGAN_BASE}/ban?ring=16-18`,
            icon: Ruler,
          },
          {
            label: "Ring 19 ke atas",
            description: "Mobil performa dan premium",
            href: `${PELANGGAN_BASE}/ban?ring=19`,
            icon: Ruler,
          },
        ],
      },
      {
        title: "Cari Cepat",
        items: [
          {
            label: "Cari Ban Sesuai Mobil",
            description: "Pilih merek dan tipe mobil Anda",
            href: `${PELANGGAN_BASE}/ban/cari-mobil`,
            icon: Car,
          },
          {
            label: "Semua Merek Ban",
            description: "Lihat ban dari setiap merek",
            href: `${PELANGGAN_BASE}/ban/merek`,
            icon: Tag,
          },
        ],
      },
    ],
    feature: {
      title: "Bingung pilih ukuran ban?",
      description:
        "Tanyakan ke tim kami lewat WhatsApp. Kami bantu pilihkan ban yang cocok untuk mobil Anda.",
      cta: "Tanya via WhatsApp",
      href: PELANGGAN_WHATSAPP_URL,
      icon: MessageCircle,
      external: true,
    },
  },
  {
    label: "Velg & Suspensi",
    href: `${PELANGGAN_BASE}/others`,
    icon: Disc3,
    groups: [
      {
        title: "Velg",
        items: [
          {
            label: "Velg Racing",
            description: "Desain sporty dalam berbagai ukuran",
            href: `${PELANGGAN_BASE}/others?kategori=velg`,
            icon: Disc3,
          },
          {
            label: "Cari Velg Sesuai Mobil",
            description: "Cek ukuran dan PCD yang cocok",
            href: `${PELANGGAN_BASE}/others/cari-velg`,
            icon: Car,
          },
        ],
      },
      {
        title: "Suspensi",
        items: [
          {
            label: "Shock Absorber",
            description: "Berkendara lebih empuk dan stabil",
            href: `${PELANGGAN_BASE}/others?kategori=shock`,
            icon: Activity,
          },
          {
            label: "Per (Coil Spring)",
            description: "Atur ketinggian dan kenyamanan mobil",
            href: `${PELANGGAN_BASE}/others?kategori=per`,
            icon: Cog,
          },
          {
            label: "Kaki-kaki Lainnya",
            description: "Komponen pendukung suspensi",
            href: `${PELANGGAN_BASE}/others?kategori=kaki-kaki`,
            icon: Wrench,
          },
        ],
      },
    ],
    feature: {
      title: "Upgrade tampilan dan kenyamanan",
      description:
        "Velg dan suspensi pilihan untuk tampilan lebih gagah dan berkendara lebih nyaman.",
      cta: "Lihat semua produk",
      href: `${PELANGGAN_BASE}/others`,
      icon: Disc3,
    },
  },
  {
    label: "Perlengkapan",
    href: `${PELANGGAN_BASE}/sorted`,
    icon: Package,
    groups: [
      {
        title: "Perawatan Mesin",
        items: [
          {
            label: "Filter Oli",
            description: "Jaga oli tetap bersih dan mesin awet",
            href: `${PELANGGAN_BASE}/sorted?kategori=filter-oli`,
            icon: Droplets,
          },
        ],
      },
      {
        title: "Kabin Mobil",
        items: [
          {
            label: "Parfum Mobil",
            description: "Aroma segar untuk perjalanan nyaman",
            href: `${PELANGGAN_BASE}/sorted?kategori=parfum`,
            icon: SprayCan,
          },
        ],
      },
      {
        title: "Lainnya",
        items: [
          {
            label: "Minuman",
            description: "Teman menunggu servis dan bepergian",
            href: `${PELANGGAN_BASE}/sorted?kategori=minuman`,
            icon: Coffee,
          },
        ],
      },
    ],
    feature: {
      title: "Lengkapi kebutuhan berkendara",
      description:
        "Perlengkapan harian untuk mobil Anda, semuanya tersedia di satu toko.",
      cta: "Lihat perlengkapan",
      href: `${PELANGGAN_BASE}/sorted`,
      icon: Package,
    },
  },
  {
    label: "Layanan",
    href: `${PELANGGAN_BASE}/layanan`,
    icon: Wrench,
    groups: [
      {
        title: "Layanan Bengkel",
        items: [
          {
            label: "Spooring & Balancing",
            description: "Setir lurus, ban awet, dan lebih stabil",
            href: `${PELANGGAN_BASE}/layanan#spooring`,
            icon: Scale,
          },
          {
            label: "Pasang Ban & Velg",
            description: "Dipasang langsung oleh mekanik kami",
            href: `${PELANGGAN_BASE}/layanan#pasang`,
            icon: Wrench,
          },
        ],
      },
      {
        title: "Jadwal",
        items: [
          {
            label: "Booking Servis",
            description: "Pilih cabang dan jam tanpa antre",
            href: `${PELANGGAN_BASE}/layanan/booking`,
            icon: CalendarCheck,
          },
        ],
      },
    ],
    feature: {
      title: "Booking lebih mudah",
      description:
        "Pilih cabang dan waktu yang pas, mekanik kami siap melayani saat Anda datang.",
      cta: "Booking sekarang",
      href: `${PELANGGAN_BASE}/layanan/booking`,
      icon: CalendarCheck,
    },
  },
  {
    label: "Promo",
    href: `${PELANGGAN_BASE}/promo`,
    icon: BadgePercent,
    groups: [
      {
        title: "Penawaran",
        items: [
          {
            label: "Promo Aktif",
            description: "Semua penawaran yang sedang berlaku",
            href: `${PELANGGAN_BASE}/promo`,
            icon: BadgePercent,
          },
          {
            label: "Voucher & Diskon",
            description: "Pakai kode saat checkout",
            href: `${PELANGGAN_BASE}/promo/voucher`,
            icon: TicketPercent,
          },
          {
            label: "Paket Hemat",
            description: "Ban, pasang, dan spooring dalam satu paket",
            href: `${PELANGGAN_BASE}/promo/paket`,
            icon: Gift,
          },
        ],
      },
    ],
    feature: {
      title: "Jangan ketinggalan promo",
      description:
        "Hubungi kami untuk info promo terbaru yang berlaku di cabang terdekat.",
      cta: "Hubungi kami",
      href: PELANGGAN_WHATSAPP_URL,
      icon: MessageCircle,
      external: true,
    },
  },
  {
    label: "Kontak",
    href: `${PELANGGAN_BASE}/kontak`,
    icon: MapPin,
    groups: [
      {
        title: "Hubungi Kami",
        items: [
          {
            label: "WhatsApp",
            description: "Balasan cepat di jam operasional",
            href: PELANGGAN_WHATSAPP_URL,
            icon: MessageCircle,
            external: true,
          },
          {
            label: "Asisten WheelsKopi",
            description: "Tanya jawab otomatis kapan saja",
            href: `${PELANGGAN_BASE}/asisten`,
            icon: Bot,
          },
          {
            label: "Pertanyaan Umum",
            description: "Jawaban untuk pertanyaan yang sering muncul",
            href: `${PELANGGAN_BASE}/faq`,
            icon: CircleHelp,
          },
        ],
      },
      {
        title: "Lokasi",
        items: [
          {
            label: "Cabang & Alamat",
            description: "Temukan cabang terdekat",
            href: `${PELANGGAN_BASE}/kontak`,
            icon: Store,
          },
          {
            label: "Jam Operasional",
            description: "Jadwal buka setiap cabang",
            href: `${PELANGGAN_BASE}/kontak#jam`,
            icon: Clock,
          },
          {
            label: "Petunjuk Arah",
            description: "Buka lokasi di peta",
            href: `${PELANGGAN_BASE}/kontak#peta`,
            icon: Navigation,
          },
        ],
      },
    ],
    feature: {
      title: "Datang langsung ke toko",
      description:
        "Lihat produk dan konsultasi bersama tim kami di cabang WheelsKopi terdekat.",
      cta: "Lihat lokasi cabang",
      href: `${PELANGGAN_BASE}/kontak`,
      icon: MapPin,
    },
  },
];