"use client";

import Image from "next/image";
import {
  ArrowRight,
  CheckCircle2,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { usePelangganCart } from "./cart-context";
import { formatRupiah } from "./data";
import { STOREFRONT_WHATSAPP } from "./data";

const FREE_SHIPPING_MIN = 1_500_000;

export function PelangganCart() {
  const { items, count, subtotal, isOpen, orderId, closeCart, checkout, setQty, removeItem } =
    usePelangganCart();

  const remaining = Math.max(0, FREE_SHIPPING_MIN - subtotal);
  const progress = Math.min(100, (subtotal / FREE_SHIPPING_MIN) * 100);

  return (
    <>
      <div
        aria-hidden={!isOpen}
        onClick={closeCart}
        className={`fixed inset-0 z-50 bg-black/55 backdrop-blur-sm transition-opacity duration-300 ${
          isOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <aside
        aria-label="Keranjang belanja"
        aria-modal="true"
        aria-hidden={!isOpen}
        role="dialog"
        inert={!isOpen}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-border bg-background shadow-[var(--shadow-lift)] transition-transform duration-300 ease-out ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <ShoppingBag className="size-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold">Keranjang</p>
              <p className="text-xs text-muted-foreground">
                {count > 0 ? `${count} item dipilih` : "Belum ada item"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Tutup keranjang"
            className="flex size-9 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:border-primary-border hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-4" />
          </button>
        </div>

        {orderId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-8" />
            </span>
            <div>
              <p className="font-display text-xl font-semibold">Pesanan diterima</p>
              <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                Terima kasih. Nomor pesanan demo Anda{" "}
                <span className="font-semibold text-foreground">{orderId}</span>. Tim kami akan
                menghubungi Anda untuk konfirmasi stok dan pembayaran.
              </p>
            </div>
            <a
              href={STOREFRONT_WHATSAPP}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
            >
              <MessageCircle className="size-4" />
              Konfirmasi via WhatsApp
            </a>
            <button
              type="button"
              onClick={closeCart}
              className="text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
            >
              Lanjut belanja
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
            <span className="flex size-16 items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 text-muted-foreground">
              <ShoppingBag className="size-7" />
            </span>
            <div>
              <p className="font-display text-lg font-semibold">Keranjang masih kosong</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Pilih ban, velg, atau perlengkapan favorit Anda lalu tambahkan ke keranjang.
              </p>
            </div>
            <button
              type="button"
              onClick={closeCart}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
            >
              Mulai belanja
              <ArrowRight className="size-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="border-b border-border px-5 py-4">
              <div className="flex items-center gap-2 text-xs">
                <Truck className="size-4 text-primary" />
                {remaining > 0 ? (
                  <p className="text-muted-foreground">
                    Tambah <span className="font-semibold text-foreground">{formatRupiah(remaining)}</span>{" "}
                    lagi untuk gratis ongkir.
                  </p>
                ) : (
                  <p className="font-medium text-emerald-600 dark:text-emerald-400">
                    Selamat, pesanan Anda mendapat gratis ongkir.
                  </p>
                )}
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              <ul className="flex flex-col gap-4">
                {items.map(({ product, qty, lineTotal }) => (
                  <li key={product.id} className="flex gap-3">
                    <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
                      <Image
                        src={product.image}
                        alt={product.name}
                        fill
                        sizes="80px"
                        className="object-cover"
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold tracking-wide text-primary uppercase">
                            {product.category}
                          </p>
                          <p className="truncate font-display text-sm font-semibold">
                            {product.name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {product.spec}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(product.id)}
                          aria-label={`Hapus ${product.name}`}
                          className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary-soft hover:text-primary"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                        <div className="flex items-center rounded-lg border border-border">
                          <button
                            type="button"
                            onClick={() => setQty(product.id, qty - 1)}
                            aria-label={`Kurangi ${product.name}`}
                            className="flex size-7 items-center justify-center text-muted-foreground transition-colors hover:text-primary"
                          >
                            <Minus className="size-3" />
                          </button>
                          <span className="min-w-7 text-center text-xs font-semibold">{qty}</span>
                          <button
                            type="button"
                            onClick={() => setQty(product.id, qty + 1)}
                            disabled={qty >= product.stock}
                            aria-label={`Tambah ${product.name}`}
                            className="flex size-7 items-center justify-center text-muted-foreground transition-colors hover:text-primary disabled:opacity-35"
                          >
                            <Plus className="size-3" />
                          </button>
                        </div>
                        <p className="font-display text-sm font-semibold">{formatRupiah(lineTotal)}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-border px-5 pt-4 pb-5">
              <dl className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="font-display font-semibold">{formatRupiah(subtotal)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Ongkir</dt>
                  <dd className="text-xs text-muted-foreground">
                    {remaining > 0 ? "Dihitung saat konfirmasi" : "Gratis"}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <dt className="font-display font-semibold">Total</dt>
                  <dd className="font-display text-lg font-semibold text-primary">
                    {formatRupiah(subtotal)}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={checkout}
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary font-display text-sm font-semibold text-primary-foreground shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Buat Pesanan
                <ArrowRight className="size-4" />
              </button>
              <p className="mt-2.5 text-center text-[11px] leading-4 text-muted-foreground">
                Mode demo: pesanan belum terhubung ke pembayaran atau dashboard.
              </p>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
