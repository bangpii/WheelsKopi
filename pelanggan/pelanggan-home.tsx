"use client";

import Image from "next/image";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import AcidSquares from "@/components/acid-squares";
import { usePublicCatalog } from "./use-public-catalog";
import type { Product } from "@/lib/context/data-context";
import type { ServiceRecord } from "@/lib/master-data";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronRight,
  CircleDot,
  Clock,
  Disc3,
  Mail,
  MapPin,
  Package,
  Phone,
  Plus,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Wrench,
} from "lucide-react";
import { usePelangganCart } from "./cart-context";
import {
  formatRupiah,
  storefrontBenefits,
  setStorefrontProducts,
  STOREFRONT_WHATSAPP,
} from "./data";
import type { StorefrontProduct } from "./data";
import { HeroSlideshow } from "./hero-slideshow";
import { PelangganFooter } from "./pelanggan-footer";
import { ProductDetailModal } from "./product-detail-modal";

type CategoryFilter = "Semua" | "Ban" | "Others" | "Sorted";

const categoryFilters: CategoryFilter[] = ["Semua", "Ban", "Others", "Sorted"];

type SortOption = "populer" | "termurah" | "termahal";

const categoryMeta: Record<"Ban" | "Others" | "Sorted", { description: string; image: string; icon: typeof CircleDot }> = {
  Ban: { description: "Ban mobil dengan ukuran dan tipe lengkap.", image: "https://images.unsplash.com/photo-1600712242805-5f78671b24da?auto=format&fit=crop&w=1200&q=80", icon: CircleDot },
  Others: { description: "Produk, perlengkapan, dan kebutuhan lainnya.", image: "https://images.unsplash.com/photo-1601362840469-51e4d8d58785?auto=format&fit=crop&w=1200&q=80", icon: Package },
  Sorted: { description: "Produk pilihan/sorted dari cabang.", image: "https://images.unsplash.com/photo-1611821064430-0d40291922d1?auto=format&fit=crop&w=1200&q=80", icon: Disc3 },
};

const serviceImages = [
  "https://images.unsplash.com/photo-1625047509248-ec889cbff17f?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1487754180451-c456f719a1fc?auto=format&fit=crop&w=1200&q=80",
];

function toStorefrontProduct(p: Product): StorefrontProduct {
  const raw = p.kategori ?? p.kategoriUtama ?? "Others";
  const kategori: "Ban" | "Others" | "Sorted" = raw === "Ban" || raw === "Sorted" ? raw : "Others";

  const image = (p.gambar && (p.gambar.startsWith("http") || p.gambar.startsWith("data:")))
    ? p.gambar
    : categoryMeta[kategori].image;

  const spec = [p.ukuran, p.ring ? `R${p.ring}` : "", p.merekBan || p.merekProduk || ""].filter(Boolean).join(" • ") || "-";

  return {
    id: p.id,
    name: p.namaBarang || "-",
    brand: p.merekBan || p.merekProduk || p.subKategori || "WheelsKopi",
    category: kategori,
    spec,
    price: Number(p.hargaModalToko ?? p.hargaModalAsli ?? 0),
    stock: Number(p.stok ?? 0),
    image,
    rating: 0,
    sold: 0,
  };
}

function toService(s: ServiceRecord, i: number) {
  return {
    title: s.name,
    description: "Layanan tersedia di bengkel kami.",
    priceLabel: s.serviceValue > 0 ? formatRupiah(s.serviceValue) : "Hubungi kami",
    image: serviceImages[i % serviceImages.length],
    icon: Wrench,
  };
}

function subscribeTheme(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });

  return () => observer.disconnect();
}

function getThemeSnapshot() {
  return document.documentElement.classList.contains("dark");
}

function getThemeServerSnapshot() {
  return false;
}

interface PelangganHomeProps {
  initialQuery?: string;
}

export function PelangganHome({ initialQuery = "" }: PelangganHomeProps) {
  const { addItem, qtyOf, openCart, count } = usePelangganCart();
  const isDark = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getThemeServerSnapshot);
  const { products: masterProducts, services } = usePublicCatalog();
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("Semua");
  const [query, setQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortOption>("populer");
  const [detailProductId, setDetailProductId] = useState<string | null>(null);

  const storefrontProducts = useMemo(() => masterProducts.map(toStorefrontProduct), [masterProducts]);
  const detailProduct = useMemo(
    () => storefrontProducts.find((p) => p.id === detailProductId) ?? null,
    [storefrontProducts, detailProductId],
  );
  const detailRawProduct = useMemo(
    () => masterProducts.find((p) => p.id === detailProductId) ?? null,
    [masterProducts, detailProductId],
  );

  useEffect(() => {
    setStorefrontProducts(storefrontProducts);
  }, [storefrontProducts]);

  const products = useMemo(() => {
    const keyword = query.trim().toLowerCase();

    const filtered = storefrontProducts.filter((product) => {
      const matchesCategory = activeCategory === "Semua" || product.category === activeCategory;
      const haystack = `${product.name} ${product.brand} ${product.category} ${product.spec}`.toLowerCase();
      const matchesQuery = keyword.length === 0 || haystack.includes(keyword);

      return matchesCategory && matchesQuery;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "termurah") return a.price - b.price;

      if (sortBy === "termahal") return b.price - a.price;

      return b.sold - a.sold;
    });
  }, [activeCategory, query, sortBy, storefrontProducts]);

  const chooseCategory = (category: "Ban" | "Others" | "Sorted") => {
    setActiveCategory(category);
    document.getElementById("produk")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const heroProduct = storefrontProducts[0];
  const skuCount = storefrontProducts.length;
  const pelangganCount = 0;

  const stats = [
    { value: String(skuCount), label: "SKU tersedia" },
    { value: String(pelangganCount), label: "Pelanggan" },
    { value: "0", label: "Rating toko" },
  ];

  const storefrontCategories = useMemo(() => {
    const cats: Array<"Ban" | "Others" | "Sorted"> = ["Ban", "Others", "Sorted"];

    return cats.map((id) => {
      const meta = categoryMeta[id];

      return {
        id,
        name: id,
        description: meta.description,
        count: storefrontProducts.filter((p) => p.category === id).length,
        image: meta.image,
        icon: meta.icon,
      };
    });
  }, [storefrontProducts]);

  const storefrontServices = useMemo(() => services.map(toService), [services]);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="relative isolate overflow-hidden bg-[#130809] text-white">
        <HeroSlideshow />
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,4,5,0.96)_0%,rgba(9,4,5,0.86)_38%,rgba(9,4,5,0.55)_72%,rgba(9,4,5,0.7)_100%)]"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-background to-transparent"
        />

        <div className="relative mx-auto grid w-full max-w-7xl gap-12 px-4 pt-16 pb-24 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:px-8 lg:pt-24 lg:pb-28">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-[11px] font-medium tracking-wide text-white/80 backdrop-blur">
              <Sparkles className="size-3.5 text-[#ff7a81]" />
              Toko ban &amp; velg terpercaya sejak 2014
            </span>

            <h1 className="mt-5 font-display text-4xl leading-[1.08] font-semibold tracking-tight sm:text-5xl lg:text-6xl">
              Ban dan velg yang <span className="text-[#ff7a81]">tepat</span> untuk setiap
              perjalanan.
            </h1>

            <p className="mt-5 max-w-xl text-sm leading-7 text-white/70 sm:text-base">
              Stok lengkap, harga transparan, dan pemasangan oleh mekanik berpengalaman.
              Temukan produk yang cocok untuk mobil Anda, lalu selesaikan pesanan langsung dari
              halaman ini.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="#produk"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#e32633] px-6 font-display text-sm font-semibold text-white shadow-[0_18px_40px_-18px_rgba(227,38,51,0.9)] transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#f03441] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
              >
                <ShoppingBag className="size-4 transition-transform duration-300 group-hover:rotate-12" />
                Belanja Sekarang
              </a>
              <a
                href={STOREFRONT_WHATSAPP}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 font-display text-sm font-semibold text-white backdrop-blur transition-colors duration-300 hover:border-white/40 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
              >
                Konsultasi via WhatsApp
                <ArrowRight className="size-4" />
              </a>
            </div>

            <dl className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
              {stats.map((stat) => (
                <div key={stat.label} className="border-l border-white/15 pl-4">
                  <dt className="font-display text-xl font-semibold text-white">{stat.value}</dt>
                  <dd className="mt-0.5 text-xs text-white/55">{stat.label}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative hidden lg:block">
            {heroProduct ? (
            <div className="rounded-3xl border border-white/15 bg-white/10 p-5 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] font-semibold tracking-[0.16em] text-white/60 uppercase">
                  Produk unggulan
                </p>
                <span className="rounded-full bg-[#e32633] px-2.5 py-1 text-[10px] font-semibold text-white">
                  Stok {heroProduct.stock}
                </span>
              </div>

              <div className="mt-4 flex gap-4">
                <div className="relative size-24 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-black/30">
                  <Image
                    src={heroProduct.image}
                    alt={heroProduct.name}
                    fill
                    sizes="96px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-wide text-[#ff9aa0] uppercase">
                    {heroProduct.category}
                  </p>
                  <p className="mt-0.5 font-display text-base leading-snug font-semibold">
                    {heroProduct.name}
                  </p>
                  <p className="mt-1 text-xs text-white/55">{heroProduct.spec}</p>
                </div>
              </div>

              <div className="mt-5 flex items-end justify-between gap-3 border-t border-white/10 pt-4">
                <div>
                  <p className="font-display text-xl font-semibold text-white">
                    {formatRupiah(heroProduct.price)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => addItem(heroProduct.id)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 font-display text-sm font-semibold text-[#1a0c0e] transition-transform duration-300 hover:-translate-y-0.5"
                >
                  <Plus className="size-4" />
                  Tambah
                </button>
              </div>
            </div>
            ) : (
            <div className="rounded-3xl border border-white/15 bg-white/10 p-6 text-white/80 backdrop-blur-xl">
              <p className="font-display text-base font-semibold">Belum ada produk</p>
              <p className="mt-1 text-xs text-white/55">Produk dari cabang akan tampil di sini.</p>
            </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4 backdrop-blur-md">
                <Wrench className="size-5 text-[#ff7a81]" />
                <p className="mt-3 font-display text-sm font-semibold">Gratis pemasangan</p>
                <p className="mt-1 text-[11px] leading-5 text-white/50">
                  Untuk pembelian ban &amp; velg di toko.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4 backdrop-blur-md">
                <ShieldCheck className="size-5 text-[#ff7a81]" />
                <p className="mt-3 font-display text-sm font-semibold">Garansi resmi</p>
                <p className="mt-1 text-[11px] leading-5 text-white/50">
                  Produk original dari distributor.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="border-b border-border bg-card">
        <div className="mx-auto grid w-full max-w-7xl gap-5 px-4 py-6 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
          {storefrontBenefits.map((benefit) => {
            const Icon = benefit.icon;

            return (
              <div key={benefit.title} className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Icon className="size-[18px]" />
                </span>
                <div>
                  <p className="font-display text-sm font-semibold">{benefit.title}</p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {benefit.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="relative isolate overflow-hidden bg-card text-foreground dark:text-white lg:bg-white lg:dark:bg-[#120f17]">
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block">
          <AcidSquares
            color={isDark ? "#120f17" : "#ffffff"}
            accentColor="#c00032"
            secondaryColor="#3b6bff"
            tileSize={1}
            gap={0.12}
            roundness={0.25}
            rotation={35}
            waves={1}
            pulse={0.7}
            pulseSpeed={0.35}
            lighting="split"
            tilt={0.7}
            grain={0.1}
            intro
            mouseInteraction
            detail="low"
            speed={0.42}
            fade={0.18}
            opacity={0.45}
            lightMode={!isDark}
            dpr={undefined}
          />
        </div>
        <div
          aria-hidden
          className="absolute inset-0 hidden bg-[linear-gradient(180deg,rgba(255,255,255,0.96)_0%,rgba(255,255,255,0.25)_18%,rgba(255,255,255,0.25)_82%,rgba(255,255,255,0.96)_100%)] lg:block dark:hidden"
        />
        <div
          aria-hidden
          className="absolute inset-0 hidden bg-[linear-gradient(180deg,rgba(7,7,9,0.96)_0%,rgba(7,7,9,0.22)_18%,rgba(7,7,9,0.22)_82%,rgba(7,7,9,0.96)_100%)] lg:dark:block"
        />

        <section
          id="kategori"
          className="relative z-10 mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase dark:text-[#ff7a81]">
                Kategori
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl dark:text-white">
                Belanja sesuai kebutuhan
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground dark:text-white/65">
                Mulai dari ban harian sampai upgrade kaki-kaki. Semua kategori sudah kami susun
                agar lebih mudah dicari.
              </p>
            </div>
            <a
              href="#produk"
              className="group inline-flex items-center gap-1.5 font-display text-sm font-semibold text-primary dark:text-[#ff8a90]"
            >
              Lihat semua produk
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
            </a>
          </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {storefrontCategories.map((category) => {
            const Icon = category.icon;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => chooseCategory(category.name)}
                className="group relative flex min-h-[230px] flex-col justify-end overflow-hidden rounded-2xl border border-border text-left text-white shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Image
                  src={category.image}
                  alt={category.name}
                  fill
                  sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                  className="object-cover transition-transform duration-700 group-hover:scale-110"
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.05)_0%,rgba(0,0,0,0.28)_45%,rgba(0,0,0,0.88)_100%)]"
                />
                <span className="absolute top-4 left-4 flex size-10 items-center justify-center rounded-xl border border-white/20 bg-black/25 backdrop-blur">
                  <Icon className="size-[18px]" />
                </span>
                <span className="absolute top-4 right-4 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold backdrop-blur">
                  {category.count} produk
                </span>
                <span className="relative p-5">
                  <span className="block font-display text-lg font-semibold">{category.name}</span>
                  <span className="mt-1 block text-xs leading-5 text-white/70">
                    {category.description}
                  </span>
                  <span className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold">
                    Lihat kategori
                    <ChevronRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

        <section
          id="produk"
          className="relative z-10 scroll-mt-24 border-y border-border py-16 dark:border-white/10"
        >
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase dark:text-[#ff7a81]">
                  Katalog
                </p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl dark:text-white">
                  Produk yang sedang dijual
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground dark:text-white/65">
                  Harga jual dan sisa stok mengikuti data toko. Tambahkan ke keranjang untuk
                  memesan.
                </p>
              </div>
              <button
                type="button"
                onClick={openCart}
                className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-border bg-card px-4 font-display text-sm font-semibold text-foreground backdrop-blur transition-colors hover:border-primary-border hover:text-primary dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:border-white/40 dark:hover:bg-white/15 lg:self-auto"
              >
                <ShoppingBag className="size-4" />
                Keranjang
                {count > 0 && (
                  <span className="flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                    {count}
                  </span>
                )}
              </button>
            </div>

          <div className="mt-7 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
              {categoryFilters.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategory(category)}
                  data-active={activeCategory === category}
                  className="shrink-0 rounded-full border border-border bg-card px-4 py-2 font-display text-xs font-semibold text-muted-foreground transition-colors duration-300 hover:border-primary-border hover:text-primary data-[active=true]:border-primary data-[active=true]:bg-primary data-[active=true]:text-primary-foreground dark:border-white/15 dark:bg-white/8 dark:text-white/65 dark:hover:border-white/35 dark:hover:text-white"
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground dark:text-white/45" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari produk, merek, ukuran..."
                  aria-label="Cari produk"
                  className="h-10 w-full rounded-xl border border-border bg-card pr-4 pl-9 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:border-primary-border focus:ring-2 focus:ring-ring dark:border-white/15 dark:bg-white/10 dark:text-white dark:placeholder:text-white/40 dark:focus:border-white/35 dark:focus:ring-white/15 sm:w-64"
                />
              </div>
              <select
                value={sortBy}
                onChange={(event) => {
                  const value = event.target.value;

                  if (value === "populer" || value === "termurah" || value === "termahal") {
                    setSortBy(value);
                  }
                }}
                aria-label="Urutkan produk"
                className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none transition-shadow focus:border-primary-border focus:ring-2 focus:ring-ring dark:border-white/15 dark:bg-white/10 dark:text-white dark:focus:border-white/35 dark:focus:ring-white/15"
              >
                <option value="populer">Paling populer</option>
                <option value="termurah">Harga terendah</option>
                <option value="termahal">Harga tertinggi</option>
              </select>
            </div>
          </div>

          <p className="mt-5 text-xs text-muted-foreground dark:text-white/55">
            Menampilkan {products.length} dari {storefrontProducts.length} produk
          </p>

          {products.length === 0 ? (
            <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center text-foreground">
              <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <Search className="size-6" />
              </span>
              <p className="mt-4 font-display text-lg font-semibold">Produk tidak ditemukan</p>
              <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
                Coba kata kunci lain atau lihat semua kategori yang tersedia.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setActiveCategory("Semua");
                }}
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 font-display text-sm font-semibold text-primary-foreground"
              >
                Reset pencarian
              </button>
            </div>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {products.map((product) => {
                const inCart = qtyOf(product.id);
                const lowStock = product.stock <= 8;

                return (
                  <article
                    key={product.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]"
                  >
                    <div
                      onClick={() => setDetailProductId(product.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setDetailProductId(product.id);
                        }
                      }}
                      aria-label={`Lihat detail ${product.name}`}
                      className="relative aspect-[4/3] cursor-pointer overflow-hidden bg-muted"
                    >
                      <Image
                        src={product.image}
                        alt={product.name}
                        fill
                        sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                        className="object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                      <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-medium text-white opacity-0 backdrop-blur transition-opacity duration-300 group-hover:opacity-100">
                        Lihat detail
                      </span>
                      {product.badge && (
                        <span className="absolute top-3 left-3 rounded-full bg-primary px-2.5 py-1 text-[10px] font-semibold text-primary-foreground shadow-sm">
                          {product.badge}
                        </span>
                      )}
                      <span className="absolute top-3 right-3 rounded-full border border-white/25 bg-black/35 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur">
                        {product.category}
                      </span>
                      <span
                        className={`absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold backdrop-blur ${
                          lowStock
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            lowStock ? "bg-amber-500" : "bg-emerald-500"
                          }`}
                        />
                        {lowStock ? `Sisa ${product.stock}` : `Stok ${product.stock}`}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold tracking-wide text-primary uppercase">
                          {product.brand}
                        </span>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Star className="size-3 fill-amber-400 text-amber-400" />
                          {product.rating}
                          <span className="text-border">|</span>
                          {product.sold} terjual
                        </span>
                      </div>

                      <h3
                        onClick={() => setDetailProductId(product.id)}
                        className="mt-2 line-clamp-2 cursor-pointer font-display text-sm font-semibold leading-snug transition-colors hover:text-primary"
                      >
                        {product.name}
                      </h3>
                      <p className="mt-1 truncate text-xs text-muted-foreground">{product.spec}</p>

                      <div className="mt-auto flex items-end justify-between gap-3 pt-4">
                        <div>
                          {product.compareAt ? (
                            <p className="text-[11px] text-muted-foreground line-through">
                              {formatRupiah(product.compareAt)}
                            </p>
                          ) : (
                            <p className="text-[11px] text-muted-foreground">Harga toko</p>
                          )}
                          <p className="font-display text-base font-semibold text-primary">
                            {formatRupiah(product.price)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => addItem(product.id)}
                          disabled={product.stock <= 0}
                          aria-label={`Tambahkan ${product.name} ke keranjang`}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3 font-display text-xs font-semibold text-primary-foreground transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-soft)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="size-3.5" />
                          Tambah
                        </button>
                      </div>

                      {inCart > 0 && (
                        <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          <Check className="size-3" />
                          {inCart} di keranjang
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>

      <section id="layanan" className="scroll-mt-24 w-full bg-primary py-16 text-primary-foreground">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.18em] text-primary-foreground/70 uppercase">Layanan</p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Pasang rapi, jalan lebih nyaman</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-primary-foreground/80">Dikerjakan mekanik berpengalaman dengan peralatan yang tepat untuk mobil harian sampai performa.</p>
            </div>
            <a href={STOREFRONT_WHATSAPP} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-primary-foreground/25 bg-primary-foreground/10 px-4 font-display text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-foreground/20">
              <CalendarCheck className="size-4" />
              Booking jadwal
            </a>
          </div>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {storefrontServices.map((service) => {
              const Icon = service.icon;

              return (
                <article key={service.title} className="group overflow-hidden rounded-2xl border border-primary-foreground/15 bg-primary-foreground/10 shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-1 hover:bg-primary-foreground/15 hover:shadow-[var(--shadow-lift)]">
                  <div className="relative aspect-[4/3] overflow-hidden bg-black/20">
                    <Image src={service.image} alt={service.title} fill sizes="(min-width: 768px) 33vw, 100vw" className="object-cover transition-transform duration-700 group-hover:scale-105" />
                    <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-full bg-primary-foreground px-3 py-1 text-[11px] font-semibold text-primary backdrop-blur">
                      <Icon className="size-3.5" />
                      {service.priceLabel}
                    </span>
                  </div>
                  <div className="p-5">
                    <h3 className="font-display text-base font-semibold">{service.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-primary-foreground/75">{service.description}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section id="tahapan" className="scroll-mt-24 w-full bg-background py-16">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Tahapan</p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Pesan dalam 4 langkah</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Dari pilih produk sampai pemasangan, semuanya cepat dan jelas.</p>
          </div>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: "Pilih produk", description: "Pilih ban, velg, atau perlengkapan sesuai kebutuhan mobil Anda." },
              { title: "Tambah ke keranjang", description: "Atur jumlah dan cek total belanja dengan mudah." },
              { title: "Konfirmasi", description: "Hubungi tim kami untuk cek stok dan jadwal pemasangan." },
              { title: "Pasang & jalan", description: "Mekanik memasang dengan rapi, mobil siap dibawa pulang." },
            ].map((step, index) => (
              <div key={step.title} className="relative rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-soft)]">
                <span className="font-display text-3xl font-semibold text-primary/25">0{index + 1}</span>
                <h3 className="mt-3 font-display text-base font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="kontak" className="scroll-mt-24 w-full bg-primary py-16 text-primary-foreground">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-primary-foreground/70 uppercase">Kontak</p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Tanya dulu, datang dengan yakin</h2>
            <p className="mt-2 text-sm leading-6 text-primary-foreground/80">Kirim pertanyaan soal stok, ukuran, atau jadwal pemasangan. Kami bantu cekkan sebelum Anda ke toko.</p>
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2 lg:items-stretch">
            <div className="rounded-2xl border border-primary-foreground/15 bg-background p-6 text-foreground shadow-[var(--shadow-soft)] sm:p-7">
              <p className="font-display text-base font-semibold">Kirim pertanyaan</p>
              <p className="mt-1 text-sm text-muted-foreground">Isi form, lalu kami lanjutkan lewat WhatsApp.</p>
              <form
                className="mt-6 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const nama = String(fd.get("nama") || "").trim();
                  const phone = String(fd.get("phone") || "").trim();
                  const pesan = String(fd.get("pesan") || "").trim();
                  const text = `Halo WheelsKopi, saya ${nama || "-"} (${phone || "-"}).\n${pesan || "Saya ingin bertanya tentang produk."}`;
                  window.open(`https://wa.me/6281234567890?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
                }}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-foreground">Nama</span>
                    <input name="nama" required placeholder="Nama Anda" className="h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:border-primary-border focus:ring-2 focus:ring-ring" />
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-foreground">No. WhatsApp</span>
                    <input name="phone" required placeholder="08xxxxxxxxxx" className="h-11 w-full rounded-xl border border-border bg-card px-3.5 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:border-primary-border focus:ring-2 focus:ring-ring" />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-foreground">Pertanyaan</span>
                  <textarea name="pesan" required rows={4} placeholder="Contoh: Cari ban 205/55 R16, ada stok?" className="w-full rounded-xl border border-border bg-card px-3.5 py-3 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus:border-primary-border focus:ring-2 focus:ring-ring" />
                </label>
                <button type="submit" className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground shadow-[0_16px_32px_-16px_var(--primary)] transition-transform hover:-translate-y-0.5 active:translate-y-0 sm:w-auto">
                  <Send className="size-4" />
                  Kirim via WhatsApp
                </button>
              </form>

              <div className="mt-6 grid gap-3 border-t border-border pt-5 text-sm text-muted-foreground sm:grid-cols-2">
                <div className="flex gap-2.5"><Phone className="mt-0.5 size-4 shrink-0 text-primary" /><span>0812-3456-7890</span></div>
                <div className="flex gap-2.5"><Mail className="mt-0.5 size-4 shrink-0 text-primary" /><span>halo@wheelskopi.id</span></div>
                <div className="flex gap-2.5"><Clock className="mt-0.5 size-4 shrink-0 text-primary" /><span>Senin - Sabtu, 08.00 - 18.00</span></div>
                <div className="flex gap-2.5"><MapPin className="mt-0.5 size-4 shrink-0 text-primary" /><span>Koko Wheels, Medan</span></div>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-border bg-muted shadow-[var(--shadow-soft)] min-h-[420px]">
              <iframe
                src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d4967.329683817789!2d98.62305577497324!3d3.550583896423713!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x30312f2bccb7ef61%3A0xa9149699ec30c0ab!2sKoko%20Wheels!5e1!3m2!1sid!2sid!4v1797231663754!5m2!1sid!2sid"
                className="h-full min-h-[420px] w-full"
                style={{ border: 0 }}
                allowFullScreen
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                title="Lokasi WheelsKopi - Koko Wheels Medan"
              />
            </div>
          </div>
        </div>
      </section>

      <PelangganFooter />

      <ProductDetailModal
        product={detailProduct}
        rawProduct={detailRawProduct}
        inCartQty={detailProduct ? qtyOf(detailProduct.id) : 0}
        onClose={() => setDetailProductId(null)}
        onAddToCart={(id, qty) => addItem(id, qty)}
      />
    </main>
  );
}
