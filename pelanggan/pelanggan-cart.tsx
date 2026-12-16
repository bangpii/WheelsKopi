"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  CreditCard,
  FileText,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  User,
  X,
} from "lucide-react";
import { useTenant } from "@/lib/use-tenant";
import { usePelangganCart } from "./cart-context";
import { formatRupiah, STOREFRONT_WHATSAPP } from "./data";
import { usePublicCheckoutOptions } from "./use-public-catalog";

const FREE_SHIPPING_MIN = 1_500_000;

function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function PelangganCart() {
  const { items, count, subtotal, isOpen, orderId, closeCart, checkout, setQty, removeItem } =
    usePelangganCart();
  const { stores, payments, cars } = usePublicCheckoutOptions();
  const tenant = useTenant();

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [storeId, setStoreId] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [customCar, setCustomCar] = useState("");
  const [licensePlate, setLicensePlate] = useState("");
  const [selloutDate, setSelloutDate] = useState(todayISO);
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (stores.length === 0) return;
    if (storeId && stores.some((s) => s.id === storeId)) return;
    const matched = stores.find(
      (s) =>
        s.tenantSlug === tenant.id ||
        s.storeName.toLowerCase() === tenant.name.toLowerCase(),
    );
    setStoreId(matched?.id ?? stores[0].id);
  }, [stores, storeId, tenant.id, tenant.name]);

  useEffect(() => {
    if (payments.length === 0) return;
    if (paymentId && payments.some((p) => p.id === paymentId)) return;
    setPaymentId(payments[0].id);
  }, [payments, paymentId]);

  const remaining = Math.max(0, FREE_SHIPPING_MIN - subtotal);
  const progress = Math.min(100, (subtotal / FREE_SHIPPING_MIN) * 100);
  const hasCheckoutSplit = !orderId && items.length > 0;

  const handleCheckout = async () => {
    setFormError("");
    if (!customerName.trim()) {
      setFormError("Nama pelanggan wajib diisi.");
      return;
    }
    if (!storeId) {
      setFormError("Pilih store / cabang terlebih dahulu.");
      return;
    }

    const selectedPayment = payments.find((p) => p.id === paymentId);
    const selectedCar = cars.find((c) => c.id === vehicleId);
    const carText =
      vehicleId === "__manual__"
        ? customCar.trim()
        : selectedCar
          ? `${selectedCar.brand} ${selectedCar.model}`.trim()
          : customCar.trim();

    setSubmitting(true);
    const result = await checkout({
      customerName,
      customerPhone,
      storeId,
      paymentId,
      paymentMethod: selectedPayment?.name ?? "",
      vehicleId: vehicleId === "__manual__" ? "" : vehicleId,
      carText,
      licensePlate,
      selloutDate: selloutDate || todayISO(),
      description,
    });
    setSubmitting(false);

    if (!result.ok) {
      setFormError(result.error || "Gagal membuat pesanan.");
      return;
    }

    setDescription("");
    setLicensePlate("");
  };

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
        className={`fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-background shadow-[var(--shadow-lift)] transition-[transform,max-width] duration-300 ease-out ${
          hasCheckoutSplit ? "md:max-w-[820px]" : "max-w-[440px]"
        } ${isOpen ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <ShoppingBag className="size-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold">
                {hasCheckoutSplit ? "Checkout & Keranjang" : "Keranjang"}
              </p>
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
                Terima kasih. Nomor pesanan Anda{" "}
                <span className="font-semibold text-foreground">{orderId}</span> telah tercatat di
                sistem toko dan stok barang otomatis diperbarui.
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
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[1fr_360px] md:overflow-hidden">
            {/* Sidebar Tambahan: Form Data Pelanggan & Sellout */}
            <div className="border-b border-border px-5 py-4 md:overflow-y-auto md:border-r md:border-b-0">
              <p className="font-display text-sm font-semibold">Data Pelanggan & Kendaraan</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Lengkapi data berikut untuk menerbitkan pesanan ke toko.
              </p>

              <div className="mt-4 space-y-3.5 text-sm">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <User className="size-3.5 text-primary" />
                    Nama Pelanggan <span className="text-primary">*</span>
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <MessageCircle className="size-3.5 text-primary" />
                    No. HP / WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <MapPin className="size-3.5 text-primary" />
                      Store <span className="text-primary">*</span>
                    </label>
                    <select
                      value={storeId}
                      onChange={(e) => setStoreId(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                    >
                      <option value="">Pilih Store</option>
                      {stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.storeName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Calendar className="size-3.5 text-primary" />
                      Tanggal
                    </label>
                    <input
                      type="date"
                      value={selloutDate}
                      onChange={(e) => setSelloutDate(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <CreditCard className="size-3.5 text-primary" />
                    Metode Pembayaran
                  </label>
                  <select
                    value={paymentId}
                    onChange={(e) => setPaymentId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  >
                    <option value="">Pilih Metode Pembayaran</option>
                    {payments.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Car className="size-3.5 text-primary" />
                    Jenis Mobil
                  </label>
                  <select
                    value={vehicleId}
                    onChange={(e) => setVehicleId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  >
                    <option value="">Pilih Jenis Mobil (opsional)</option>
                    {cars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.brand} {c.model}
                      </option>
                    ))}
                    <option value="__manual__">Ketik manual...</option>
                  </select>
                  {vehicleId === "__manual__" && (
                    <input
                      type="text"
                      value={customCar}
                      onChange={(e) => setCustomCar(e.target.value)}
                      placeholder="Contoh: Toyota Avanza 2022"
                      className="mt-2 h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                    />
                  )}
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    Plat Nomor (License Plate)
                  </label>
                  <input
                    type="text"
                    value={licensePlate}
                    onChange={(e) => setLicensePlate(e.target.value.toUpperCase())}
                    placeholder="Contoh: BK 1234 AB"
                    className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm uppercase outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <FileText className="size-3.5 text-primary" />
                    Deskripsi / Catatan
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Catatan pemasangan, jam kedatangan, dll."
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>

            {/* Sidebar Keranjang Barang */}
            <div className="flex min-h-0 flex-col">
              <div className="border-b border-border px-5 py-4">
                <div className="flex items-center gap-2 text-xs">
                  <Truck className="size-4 text-primary" />
                  {remaining > 0 ? (
                    <p className="text-muted-foreground">
                      Tambah{" "}
                      <span className="font-semibold text-foreground">
                        {formatRupiah(remaining)}
                      </span>{" "}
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

              <div className="flex-1 px-5 py-4 md:overflow-y-auto">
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
                          <p className="font-display text-sm font-semibold">
                            {formatRupiah(lineTotal)}
                          </p>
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
                {formError && (
                  <p className="mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
                    {formError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCheckout()}
                  className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary font-display text-sm font-semibold text-primary-foreground shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                >
                  {submitting ? "Memproses Pesanan..." : "Buat Pesanan"}
                  <ArrowRight className="size-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
