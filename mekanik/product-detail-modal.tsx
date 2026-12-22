"use client";

import { useEffect } from "react";
import Image from "next/image";
import { Package, X } from "lucide-react";
import type { Product } from "@/lib/context/data-context";
import { formatRupiah } from "./data";
import type { StorefrontProduct } from "./data";

interface ProductDetailModalProps {
  product: StorefrontProduct | null;
  rawProduct: Product | null;
  onClose: () => void;
}

interface SpecItem {
  label: string;
  value: string;
}

function buildSpecs(product: StorefrontProduct, raw: Product | null): SpecItem[] {
  if (!raw) {
    return [
      { label: "Merek", value: product.brand },
      { label: "Kategori", value: product.category },
      { label: "Spesifikasi", value: product.spec },
    ].filter((s) => s.value && s.value !== "-");
  }

  const candidates: Array<[string, string | undefined]> = [
    ["Merek", raw.merekBan || raw.merekProduk || product.brand],
    ["Tipe", raw.typeBan || raw.typeVelg],
    ["Sub Kategori", raw.subKategori],
    [
      "Ukuran",
      raw.ukuran ||
        [raw.ukuranTapak, raw.ukuranTinggi].filter(Boolean).join("/") ||
        undefined,
    ],
    ["Ring", raw.ring ? `R${raw.ring.replace(/^R/i, "")}` : undefined],
    ["Lebar (Wide)", raw.wide],
    ["PCD / Hole", raw.hole],
    ["Offset (ET)", raw.et],
    ["Warna", raw.colour],
    ["Kode Barang", raw.kodeBarang],
  ];

  const seen = new Set<string>();
  const out: SpecItem[] = [];
  for (const [label, val] of candidates) {
    const clean = (val ?? "").trim();
    if (!clean || clean === "-") continue;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ label, value: clean });
  }
  return out;
}

export function ProductDetailModal({
  product,
  rawProduct,
  onClose,
}: ProductDetailModalProps) {
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [product, onClose]);

  if (!product) return null;

  const specs = buildSpecs(product, rawProduct);
  const lowStock = product.stock <= 5;
  const outOfStock = product.stock <= 0;
  const description = (rawProduct?.keterangan || rawProduct?.notes || "").trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detail ${product.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
      />

      {/* Modal Card */}
      <div className="relative z-10 grid max-h-[90vh] w-full max-w-4xl grid-cols-1 overflow-y-auto rounded-3xl border border-border bg-card text-foreground shadow-[var(--shadow-lift)] md:grid-cols-[minmax(0,420px)_1fr] md:overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup detail produk"
          className="absolute top-3.5 right-3.5 z-20 flex size-9 items-center justify-center rounded-full border border-border bg-background/90 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:border-primary-border hover:text-primary"
        >
          <X className="size-4" />
        </button>

        {/* Gambar Produk (rasio 1:1 untuk foto 500x500 tanpa terpotong) */}
        <div className="relative flex aspect-square w-full items-center justify-center self-center bg-muted/40">
          <Image
            src={product.image}
            alt={product.name}
            fill
            sizes="(min-width: 768px) 420px, 100vw"
            className="object-contain p-3"
          />
          <span className="absolute top-3.5 left-3.5 rounded-full border border-white/25 bg-black/45 px-3 py-1 text-[11px] font-medium text-white backdrop-blur">
            {product.category}
          </span>
          <span
            className={`absolute bottom-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md ${
              outOfStock
                ? "bg-rose-950/80 text-rose-100"
                : lowStock
                  ? "bg-amber-950/80 text-amber-100"
                  : "bg-emerald-950/80 text-emerald-100"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                outOfStock
                  ? "bg-rose-400"
                  : lowStock
                    ? "bg-amber-400"
                    : "bg-emerald-400"
              }`}
            />
            {outOfStock
              ? "Stok habis"
              : lowStock
                ? `Sisa ${product.stock}`
                : `Tersedia ${product.stock}`}
          </span>
        </div>

        {/* Informasi & Spesifikasi */}
        <div className="flex min-h-0 flex-col overflow-y-auto p-5 sm:p-6">
          <div className="pr-8">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-primary uppercase">
              {product.brand}
            </p>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight sm:text-2xl">
              {product.name}
            </h2>
          </div>

          <div className="mt-4 flex items-baseline justify-between gap-3 border-y border-border py-3.5">
            <div>
              <p className="text-[11px] text-muted-foreground">Harga jual</p>
              <p className="font-display text-2xl font-bold text-primary">
                {product.price > 0 ? formatRupiah(product.price) : "Belum diisi"}
              </p>
            </div>
          </div>

          {/* Spesifikasi */}
          <div className="mt-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Package className="size-3.5 text-primary" />
              Spesifikasi Produk
            </p>
            <dl className="mt-2.5 grid grid-cols-2 gap-2">
              {specs.map((spec) => (
                <div
                  key={spec.label}
                  className="rounded-xl border border-border bg-muted/40 px-3 py-2"
                >
                  <dt className="text-[10px] font-medium text-muted-foreground uppercase">
                    {spec.label}
                  </dt>
                  <dd className="mt-0.5 truncate text-xs font-semibold text-foreground">
                    {spec.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {description && (
            <div className="mt-4">
              <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                Keterangan
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
