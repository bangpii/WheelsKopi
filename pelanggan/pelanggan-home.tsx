"use client";

import Image from "next/image";
import { useMemo, useState, useSyncExternalStore } from "react";
import AcidSquares from "@/components/acid-squares";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Plus,
  Search,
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
  storefrontCategories,
  storefrontProducts,
  STOREFRONT_WHATSAPP,
} from "./data";
import type { StorefrontProduct } from "./data";
import { HeroSlideshow } from "./hero-slideshow";
import { PelangganFooter } from "./pelanggan-footer";

const categoryFilters = ["Semua", "Ban", "Velg", "Suspensi", "Perlengkapan"] as const;
type CategoryFilter = (typeof categoryFilters)[number];
type SortOption = "populer" | "termurah" | "termahal";

const heroProduct = storefrontProducts[0];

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
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("Semua");
  const [query, setQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortOption>("populer");

  const products = useMemo(() => {
    const keyword = query.trim().toLowerCase();

    const filtered = storefrontProducts.filter((product) => {
      const matchesCategory =
        activeCategory === "Semua" || product.category === activeCategory;
      const haystack =
        `${product.name} ${product.brand} ${product.category} ${product.spec}`.toLowerCase();
      const matchesQuery = keyword.length === 0 || haystack.includes(keyword);

      return matchesCategory && matchesQuery;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "termurah") {
        return a.price - b.price;
      }

      if (sortBy === "termahal") {
        return b.price - a.price;
      }

      return b.sold - a.sold;
    });
  }, [activeCategory, query, sortBy]);

  const chooseCategory = (category: StorefrontProduct["category"]) => {
    setActiveCategory(category);
    document.getElementById("produk")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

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
              {[
                { value: "1.200+", label: "SKU tersedia" },
                { value: "12rb+", label: "Pelanggan" },
                { value: "4.9/5", label: "Rating toko" },
              ].map((stat) => (
                <div key={stat.label} className="border-l border-white/15 pl-4">
                  <dt className="font-display text-xl font-semibold text-white">{stat.value}</dt>
                  <dd className="mt-0.5 text-xs text-white/55">{stat.label}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative hidden lg:block">
            <div className="rounded-3xl border border-white/15 bg-white/10 p-5 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] font-semibold tracking-[0.16em] text-white/60 uppercase">
                  Best seller minggu ini
                </p>
                <span className="rounded-full bg-[#e32633] px-2.5 py-1 text-[10px] font-semibold text-white">
                  Stok tersedia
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
                  <div className="mt-2 flex items-center gap-2 text-xs text-white/70">
                    <span className="flex items-center gap-1">
                      <Star className="size-3 fill-amber-400 text-amber-400" />
                      {heroProduct.rating}
                    </span>
                    <span className="text-white/30">•</span>
                    <span>{heroProduct.sold} terjual</span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-end justify-between gap-3 border-t border-white/10 pt-4">
                <div>
                  <p className="text-[11px] text-white/45 line-through">
                    {heroProduct.compareAt ? formatRupiah(heroProduct.compareAt) : null}
                  </p>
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
            opacity={0.9}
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

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {storefrontCategories.map((category) => {
            const Icon = category.icon;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => chooseCategory(category.name as StorefrontProduct["category"])}
                className="group relative flex min-h-[230px] flex-col justify-end overflow-hidden rounded-2xl border border-border text-left text-white shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Image
                  src={category.image}
                  alt={category.name}
                  fill
                  sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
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
                onChange={(event) => setSortBy(event.target.value as SortOption)}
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
                    <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                      <Image
                        src={product.image}
                        alt={product.name}
                        fill
                        sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                        className="object-cover transition-transform duration-700 group-hover:scale-105"
                      />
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

                      <h3 className="mt-2 line-clamp-2 font-display text-sm font-semibold leading-snug">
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

      <section className="w-full bg-card">
        <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl bg-primary px-6 py-10 text-primary-foreground shadow-[var(--shadow-lift)] sm:px-10 lg:px-12">
            <span
              aria-hidden
              className="absolute -top-24 -right-16 size-64 rounded-full bg-white/10"
            />
            <span
              aria-hidden
              className="absolute -bottom-28 -left-10 size-56 rounded-full bg-black/10"
            />
            <div className="relative grid gap-6 lg:grid-cols-[1.3fr_0.7fr] lg:items-center">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.18em] uppercase opacity-70">
                  Siap upgrade?
                </p>
                <h2 className="mt-2 font-display text-2xl leading-tight font-semibold sm:text-3xl">
                  Ban baru, perjalanan lebih tenang.
                </h2>
                <p className="mt-3 max-w-xl text-sm leading-6 opacity-85">
                  Pilih produk yang Anda butuhkan, tambahkan ke keranjang, dan tim kami akan
                  membantu konfirmasi stok serta jadwal pemasangan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                <a
                  href="#produk"
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 font-display text-sm font-semibold text-primary transition-transform hover:-translate-y-0.5"
                >
                  Mulai belanja
                  <ArrowRight className="size-4" />
                </a>
                <button
                  type="button"
                  onClick={openCart}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-5 font-display text-sm font-semibold text-white transition-colors hover:bg-white/20"
                >
                  <ShoppingBag className="size-4" />
                  Lihat keranjang
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <PelangganFooter />
    </main>
  );
}
