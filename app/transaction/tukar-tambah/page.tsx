"use client";

import { OtherSplitChips, matchSplit, type OtherSplit } from "@/components/other-split";
import Link from "next/link";
import { useState } from "react";
import { Eye, Pencil, Plus, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { TradeExtras } from "@/components/sellout/trade-extras";
import { TradePhotos } from "@/components/sellout/trade-photos";
import { MAX_PHOTOS, MAX_PHOTO_BYTES, prepareTradePhoto } from "@/lib/trade-photo";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { fetchJson } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";
import { closeOnBackdrop } from "@/lib/modal";
import { useCan, useIsAdministrator } from "@/lib/permissions";
import { accountOf } from "@/lib/sales-account";
import { accountLabel, POS_KEYS, posLabel, usePosSettings, type PosKey } from "@/lib/pos";
import { distribusiPrices } from "@/lib/sellout-lines";
import { displayDate, extrasTotal, tradeNet, type TradeExtra, type TradeRecord } from "@/lib/transaction-data";
import { useBranchOptions, useFormStores, useShowBranchFilter } from "@/lib/use-branch-options";

const fieldClass =
  "mt-1 w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";
const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";
const iconClass = "rounded-lg bg-muted p-2 text-muted-foreground hover:text-foreground";
// Sama dengan tab di menu Distribusi. Velg ada di dalam Others.
const CATEGORIES = ["Ban", "Others", "Sorted"] as const;
const PAGE_SIZE = 8;
const CONDITIONS = ["Gak seragam", "Bibir Sumpel", "Peang", "Baling"];
const noteParts = (notes: string) => notes.split(",").map((part) => part.trim()).filter(Boolean);
// 50000 ditampilkan 50.000; yang disimpan tetap angka saja.
const formatThousand = (value: string | number) => (value === "" ? "" : Number(value).toLocaleString("id-ID"));
const onlyDigits = (value: string) => value.replace(/\D/g, "");

const emptyForm = {
  store: "",
  category: "Ban" as (typeof CATEGORIES)[number],
  sub: "Semua",
  productId: "",
  usedCategory: "" as PosKey | "",
  usedName: "",
  usedQty: "1",
  qty: "1",
  total: "", // kosong = otomatis (harga Distribusi x jumlah)
  price: "",
  customer: "",
  notes: "",
  extras: [] as TradeExtra[],
  bon: "",
  payment: "" as "" | "tf" | "cash",
  photos: [] as string[],
};

type Modal = { mode: "add" } | { mode: "view" | "edit" | "delete"; row: TradeRecord };

function Step({ number, title, hint, children }: { number: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-2xl border border-border p-4 sm:p-5">
      <legend className="sr-only">{title}</legend>
      <div className="mb-4 flex items-start gap-3">
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{number}</span>
        <div>
          <p className="font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export default function TukarTambahPage() {
  const { products, stores, trades } = useData();
  usePosSettings();
  const { storeNames, pickStore } = useFormStores();
  const can = useCan();
  const isAdmin = useIsAdministrator();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [split, setSplit] = useState<OtherSplit>("Semua");
  const [branch, setBranch] = useState(""); // kosong = semua cabang
  const [modal, setModal] = useState<Modal | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  const addPhotos = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || uploading) return;
    if (form.photos.length + files.length > MAX_PHOTOS) { setError(`Maksimal ${MAX_PHOTOS} foto.`); return; }
    if (files.some((file) => !file.type.startsWith("image/"))) { setError("File harus berupa foto."); return; }
    if (files.some((file) => file.size > MAX_PHOTO_BYTES)) { setError("Ukuran tiap foto maksimal 2MB."); return; }
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const photo = await prepareTradePhoto(file);
        setForm((current) => ({ ...current, photos: [...current.photos, photo].slice(0, MAX_PHOTOS) }));
      }
    } catch {
      setError("Foto gagal diproses. Coba file JPG atau PNG.");
    } finally {
      setUploading(false);
    }
  };

  const toggleCondition = (condition: string) =>
    setForm((current) => {
      const parts = noteParts(current.notes);
      const next = parts.includes(condition) ? parts.filter((part) => part !== condition) : [...parts, condition];
      return { ...current, notes: next.join(", ") };
    });

  const keyword = search.trim().toLowerCase();
  const records = trades.filter(
    (t) =>
      (t.fullPrice ?? 0) > 0 &&
      (!branch || t.store === branch) &&
      `${t.bonNumber} ${t.product} ${t.customerName ?? ""} ${t.usedName ?? ""} ${t.store}`.toLowerCase().includes(keyword),
  );
  const { page: currentPage, rows } = paginateRows(records, page, PAGE_SIZE);

  // Jasa tidak bisa ditukar tambah.
  // Pusat wajib memilih cabang dulu; website cabang otomatis tokonya sendiri.
  const storeName = pickStore ? form.store : (storeNames[0] ?? "");
  // Barang hanya milik toko yang dipilih (barang tanpa pemilik tetap tampil).
  const inCategory = products.filter(
    (p) => storeName && p.kategori === form.category && matchSplit(split, form.category, p.subKategori) && (!p.stockOwner || p.stockOwner === storeName),
  );
  const subCategories = Array.from(new Set(inCategory.map((p) => p.subKategori).filter(Boolean))).sort();
  const options = inCategory.filter((p) => form.sub === "Semua" || p.subKategori === form.sub);
  const product = options.find((p) => p.id === form.productId);
  const row = modal && modal.mode !== "add" ? modal.row : null;
  // Harga diisi per barang, total dihitung dari jumlah.
  const qty = Math.max(Math.floor(Number(form.qty) || 0), 0);
  const unitFull = row ? (row.fullPrice ?? 0) / (row.qty || 1) : distribusiPrices(product).hargaJual;
  const full = form.total !== "" ? Number(form.total) || 0 : unitFull * qty;
  const usedQty = Math.max(Math.floor(Number(form.usedQty) || 0), 0);
  const old = (Number(form.price) || 0) * usedQty;
  // Positif = pelanggan bayar, negatif = toko bayar selisihnya (masuk Daily Spend).
  const net = full - old + extrasTotal(form.extras);
  const valid = qty > 0 && usedQty > 0 && full > 0 && old > 0;

  const open = (next: Modal) => {
    setError("");
    setForm(
      next.mode === "add"
        ? { ...emptyForm, store: branch }
        : { ...emptyForm, total: String(Math.round(next.row.fullPrice ?? 0)), qty: String(next.row.qty || 1), price: String(Math.round(next.row.price / (next.row.usedQty || 1))), customer: next.row.customerName ?? "", usedCategory: next.row.usedCategory ?? "", usedName: next.row.usedName ?? "", usedQty: String(next.row.usedQty || 1), notes: next.row.notes, extras: next.row.extras ?? [], bon: next.row.bonNumber, payment: next.row.paymentMethod ?? "", photos: next.row.photos ?? [] },
    );
    setModal(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!modal || busy || uploading) return;
    if (modal.mode !== "delete" && !form.bon.trim()) {
      setError("No. Bon wajib diisi.");
      return;
    }
    if (modal.mode !== "delete" && !valid) {
      setError("Jumlah, Tagihan Toko, dan harga barang bekas wajib diisi.");
      return;
    }
    // Data lama boleh disimpan tanpa barang bekas; data baru wajib lengkap.
    const hasUsed = !!form.usedCategory || !!form.usedName.trim();
    if (modal.mode !== "delete" && (modal.mode === "add" || hasUsed) && (!form.usedCategory || !form.usedName.trim())) {
      setError("Kategori dan nama barang bekas wajib diisi.");
      return;
    }
    if (modal.mode !== "delete" && net < 0 && !form.usedCategory) {
      setError("Pilih kategori barang bekas untuk pos Daily Spend.");
      return;
    }
    if (modal.mode !== "delete" && net > 0 && !form.payment) {
      setError("Pilih cara bayar pelanggan: TF atau Cash.");
      return;
    }
    const payment_method = net > 0 ? form.payment : "";
    const used = hasUsed ? { used_category: form.usedCategory, used_name: form.usedName.trim(), used_qty: usedQty } : { used_qty: usedQty };
    setBusy(true);
    setError("");
    const base = "/api/v1/transactions/trades";
    try {
      if (modal.mode === "add") {
        await fetchJson(`${base}/exchange`, {
          headers: { "X-Branch-Store": stores.find((s) => s.storeName === storeName)?.id ?? "" },
          method: "POST",
          body: JSON.stringify({
            store_id: stores.find((s) => s.storeName === storeName)?.id,
            product_id: form.productId, qty, full_price: full, price: old,
            customer_name: form.customer, notes: form.notes, extras: form.extras,
            manual_bon: form.bon.trim(), photos: form.photos, payment_method, ...used,
          }),
        });
      } else if (modal.mode === "edit") {
        await fetchJson(`${base}/${modal.row.id}/exchange`, {
          method: "PUT",
          body: JSON.stringify({ price: old, full_price: full, customer_name: form.customer, notes: form.notes, extras: form.extras, manual_bon: form.bon.trim(), photos: form.photos, payment_method, ...used }),
        });
      } else if (modal.mode === "delete") {
        await fetchJson(`${base}/${modal.row.id}`, { method: "DELETE" });
      }
      setModal(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  };

  const title = { add: "Tambah Tukar Tambah", view: "Detail Tukar Tambah", edit: "Edit Tukar Tambah", delete: "Batalkan Tukar Tambah" };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">Transaction</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Sellout Tukar Tambah</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Barang bekas pelanggan memotong harga barang baru. Jual barang bekasnya di{" "}
              <Link href="/transaction/trade-sellout" className="font-semibold text-primary underline">Trade Sellout</Link>.
              Barang lain dan jasa bisa ditambahkan lewat Edit sebelum dibuatkan{" "}
              <Link href="/transaction/invoice" className="font-semibold text-primary underline">Invoice</Link>.
            </p>
          </div>
          {can("trade-sellout", "input") && (
            <button type="button" onClick={() => open({ mode: "add" })} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
              <Plus className="size-4" />
              Tambah Tukar Tambah
            </button>
          )}
        </header>

        <div className="flex flex-col gap-2 sm:flex-row">
          {showBranchFilter && (
            <select value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); }} className="field-select w-full sm:w-56" aria-label="Toko">
              <option value="">Semua Cabang</option>
              {branchOptions.map((name) => <option key={name}>{name}</option>)}
            </select>
          )}
        <input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Cari bon, barang, pelanggan..."
          aria-label="Cari"
          className="field-select w-full sm:w-80"
        />
        </div>

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1250px]">
              <thead className="bg-muted/50">
                <tr>
                  {["Tanggal", "No. Bon", "Toko", "Barang Baru", "Barang Bekas", "Jumlah", "Pelanggan", "Tagihan Toko", "Harga Bekas", "Dibayar", "Status", "Aksi"].map((label) => (
                    <th key={label} className={thClass}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-14 text-center text-sm text-muted-foreground">Belum ada data tukar tambah.</td>
                  </tr>
                ) : (
                  rows.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/30">
                      <td className={tdClass}>{displayDate(item.date)}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{item.bonNumber}</td>
                      <td className={tdClass}>{item.store}</td>
                      <td className={`${tdClass} font-medium`}>
                        {item.product}
                        {(item.extras ?? []).map((x, i) => (
                          <span key={i} className="block text-xs font-normal text-muted-foreground">+ {x.qty}× {x.name}{x.mechanicName ? ` (${x.mechanicName})` : ""}</span>
                        ))}
                      </td>
                      <td className={tdClass}>
                        {item.usedName || "-"}{item.usedName ? ` (${item.usedQty || 1}×)` : ""}
                        {item.usedCategory && <span className="block text-xs text-muted-foreground">{posLabel(item.usedCategory)}</span>}
                      </td>
                      <td className={`${tdClass} font-mono`}>{item.qty || 1}</td>
                      <td className={tdClass}>{item.customerName || "-"}</td>
                      <td className={`${tdClass} font-mono`}>{rupiah.format(item.fullPrice ?? 0)}</td>
                      <td className={`${tdClass} font-mono`}>{rupiah.format(item.price)}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{tradeNet(item) < 0 ? `Toko bayar ${rupiah.format(-tradeNet(item))}` : rupiah.format(tradeNet(item))}</td>
                      <td className={tdClass}>
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${item.status === "Sold" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>
                          {item.status}
                        </span>
                        <span className={`mt-1 block w-fit rounded-full px-2.5 py-1 text-[10px] font-semibold ${item.invoicedAt ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>
                          {item.invoicedAt ? "Sudah Invoice" : "Siap Invoice"}
                        </span>
                      </td>
                      <td className={tdClass}>
                        <div className="flex gap-1.5">
                          <button type="button" aria-label="Lihat" title="Lihat" onClick={() => open({ mode: "view", row: item })} className={iconClass}><Eye className="size-4" /></button>
                          {can("trade-sellout", "edit") && (isAdmin || !item.invoicedAt) && (
                            <button type="button" aria-label="Edit" title="Edit" onClick={() => open({ mode: "edit", row: item })} className={iconClass}><Pencil className="size-4" /></button>
                          )}
                          {can("trade-sellout", "delete") && (isAdmin || !item.invoicedAt) && (
                            <button type="button" aria-label="Hapus" title="Hapus" onClick={() => open({ mode: "delete", row: item })} className={`${iconClass} hover:text-danger`}><Trash2 className="size-4" /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={records.length} onPageChange={setPage} />
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setModal(null))}>
          <form onSubmit={submit} className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl liquid-glass">
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-lg font-semibold">{title[modal.mode]}</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {modal.mode === "add" ? "Isi dari langkah 1 sampai 4. Total yang dibayar pelanggan dihitung otomatis di bawah." : row ? `${row.bonNumber} · ${row.store}` : ""}
                </p>
              </div>
              <button type="button" aria-label="Tutup" onClick={() => setModal(null)} className={iconClass}><X className="size-4" /></button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
              {modal.mode === "delete" ? (
                <p className="text-sm text-muted-foreground">
                  Batalkan {row?.bonNumber} ({row?.product})? Stok barang baru dikembalikan, Sales di Finance Store dan Daily Spend-nya (bila ada) dibatalkan
                  {row?.status === "Sold" ? ", termasuk hasil jual barang bekasnya" : ""}.
                </p>
              ) : (
                <>
                  <Step number={1} title="Data transaksi" hint="Toko, nomor bon, dan nama pelanggan.">
                    {modal.mode === "add" && pickStore && (
                      <label className="text-sm sm:col-span-2">Toko
                        <select required value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value, sub: "Semua", productId: "", total: "", extras: [] })} className={fieldClass}>
                          <option value="">Pilih toko cabang</option>
                          {branchOptions.map((name) => <option key={name}>{name}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="text-sm">No. Bon
                      <input required maxLength={60} placeholder="Sesuai nomor di bon kertas" readOnly={modal.mode === "view"} value={form.bon} onChange={(e) => setForm({ ...form, bon: e.target.value })} className={fieldClass} />
                    </label>
                    <label className="text-sm">Nama pelanggan
                      <input placeholder="Nama pelanggan" readOnly={modal.mode === "view"} value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} className={fieldClass} />
                    </label>
                  </Step>

                  <Step number={2} title="Barang baru yang dibeli pelanggan" hint="Diambil dari stok toko.">
                    {modal.mode === "add" ? (
                      <>
                        <label className="text-sm">Kategori
                          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as typeof form.category, sub: "Semua", productId: "", total: "" })} className={fieldClass}>
                            {CATEGORIES.map((name) => <option key={name}>{name}</option>)}
                          </select>
                        </label>
                        {form.category !== "Ban" && (
                          <label className="text-sm">Sub Kategori
                            <select value={form.sub} onChange={(e) => setForm({ ...form, sub: e.target.value, productId: "", total: "" })} className={fieldClass}>
                              <option value="Semua">Semua sub kategori</option>
                              {subCategories.map((name) => <option key={name}>{name}</option>)}
                            </select>
                          </label>
                        )}
                        {form.category === "Others" && (
                          <div className="sm:col-span-2">
                            <OtherSplitChips category={form.category} value={split} onChange={(value) => { setSplit(value); setForm({ ...form, sub: "Semua", productId: "", total: "" }); }} />
                          </div>
                        )}
                        <label className="text-sm sm:col-span-2">Barang
                          <select required value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value, total: "" })} className={fieldClass}>
                            <option value="">{!storeName ? "Pilih toko dulu" : options.length ? "Pilih barang" : "Tidak ada barang di toko ini"}</option>
                            {options.map((p) => <option key={p.id} value={p.id}>{p.namaBarang} (stok {p.stok}){p.asalCabang ? ` · Milik ${p.asalCabang}` : ""}</option>)}
                          </select>
                        </label>
                      </>
                    ) : (
                      <p className="text-sm font-semibold sm:col-span-2">{row?.product}</p>
                    )}
                    <label className="text-sm">Jumlah
                      <input required type="number" min="1" step="1" readOnly={modal.mode !== "add"} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value, total: "" })} className={fieldClass} />
                    </label>
                    <label className="text-sm">Tagihan Toko (total {qty || 0} barang)
                      <input required inputMode="numeric" placeholder="Terisi setelah pilih barang" readOnly={modal.mode === "view"} value={formatThousand(form.total !== "" ? form.total : full || "")} onChange={(e) => setForm({ ...form, total: onlyDigits(e.target.value) })} className={fieldClass} />
                      {unitFull > 0 && <span className="mt-1 block text-xs text-muted-foreground">Harga Distribusi {rupiah.format(unitFull)} per barang</span>}
                    </label>
                    {product && <p className="text-xs text-muted-foreground sm:col-span-2">Masuk akun: <span className="font-semibold text-foreground">{accountLabel(accountOf(product), form.store)}</span></p>}
                    {product && full <= 0 && <p className="text-sm text-danger sm:col-span-2">Tagihan Toko barang ini belum diisi di Distribusi.</p>}
                  </Step>

                  <Step number={3} title="Barang bekas dari pelanggan" hint="Boleh beda jenis dengan barang baru. Barang ini masuk Trade Sellout sampai laku.">
                    <div className="text-sm sm:col-span-2">
                      <span className="block">Kategori barang bekas</span>
                      <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Kategori barang bekas">
                        {POS_KEYS.map((key) => (
                          <button key={key} type="button" role="radio" aria-checked={form.usedCategory === key} disabled={modal.mode === "view"}
                            onClick={() => setForm({ ...form, usedCategory: key })}
                            className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${form.usedCategory === key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/60"}`}>
                            {posLabel(key)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="text-sm sm:col-span-2">Nama barang bekas
                      <input required={modal.mode === "add"} maxLength={150} placeholder="Contoh: Velg Racing Ring 15 bekas" readOnly={modal.mode === "view"} value={form.usedName} onChange={(e) => setForm({ ...form, usedName: e.target.value })} className={fieldClass} />
                    </label>
                    <label className="text-sm">Jumlah barang bekas
                      <input required type="number" min="1" step="1" readOnly={modal.mode === "view"} value={form.usedQty} onChange={(e) => setForm({ ...form, usedQty: e.target.value })} className={fieldClass} />
                    </label>
                    <label className="text-sm">Harga per 1 barang bekas
                      <input required inputMode="numeric" placeholder="Contoh: 2.500.000" readOnly={modal.mode === "view"} value={formatThousand(form.price)} onChange={(e) => setForm({ ...form, price: onlyDigits(e.target.value) })} className={fieldClass} />
                      <span className="mt-1 block text-xs text-muted-foreground">Total potongan: {usedQty} × {rupiah.format(Number(form.price) || 0)} = <b className="text-foreground">{rupiah.format(old)}</b></span>
                    </label>
                    <div className="text-sm">
                      <label>Kondisi
                        <input placeholder="Mis. tapak masih 70%" readOnly={modal.mode === "view"} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={fieldClass} />
                      </label>
                      {modal.mode !== "view" && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {CONDITIONS.map((condition) => {
                            const active = noteParts(form.notes).includes(condition);
                            return (
                              <button key={condition} type="button" aria-pressed={active} onClick={() => toggleCondition(condition)}
                                className={`rounded-full border px-3 py-1 text-xs font-semibold ${active ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>
                                {condition}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="space-y-2 text-sm sm:col-span-2">
                      <span className="block">Foto barang bekas</span>
                      <TradePhotos photos={form.photos} onRemove={modal.mode === "view" ? undefined : (index) => setForm((current) => ({ ...current, photos: current.photos.filter((_, i) => i !== index) }))} />
                      {modal.mode !== "view" ? (
                        <>
                          <input type="file" accept="image/*" multiple disabled={uploading || form.photos.length >= MAX_PHOTOS} onChange={addPhotos} aria-label="Tambah foto" className={fieldClass} />
                          <span className="block text-xs text-muted-foreground">{uploading ? "Mengompres foto..." : `Maksimal ${MAX_PHOTOS} foto, tiap foto 2MB. Otomatis dikompres.`}</span>
                        </>
                      ) : form.photos.length === 0 && <span className="block text-xs text-muted-foreground">Belum ada foto.</span>}
                    </div>
                  </Step>

                  <Step number={4} title="Barang lain dan jasa (opsional)" hint="Isi bila pelanggan sekalian membeli barang lain atau memesan jasa.">
                    <TradeExtras
                      store={row ? row.store : storeName}
                      items={form.extras}
                      readOnly={modal.mode === "view"}
                      onChange={(extras) => setForm((current) => ({ ...current, extras }))}
                    />
                    {modal.mode === "view" && form.extras.length === 0 && <p className="text-xs text-muted-foreground">Tidak ada tambahan.</p>}
                  </Step>
                </>
              )}
            </div>

            <div className="border-t border-border px-5 py-4 sm:px-6">
              {modal.mode !== "delete" && (
                <dl className="mb-3 space-y-1 text-sm">
                  <div className="flex justify-between text-muted-foreground"><dt>Barang baru</dt><dd className="font-mono">{full ? rupiah.format(full) : "-"}</dd></div>
                  <div className="flex justify-between text-muted-foreground"><dt>Potongan barang bekas</dt><dd className="font-mono">{old ? `-${rupiah.format(old)}` : "-"}</dd></div>
                  {form.extras.length > 0 && <div className="flex justify-between text-muted-foreground"><dt>Barang lain dan jasa</dt><dd className="font-mono">{rupiah.format(extrasTotal(form.extras))}</dd></div>}
                  <div className="flex justify-between text-base font-semibold"><dt>{valid && net < 0 ? "Toko bayar ke pelanggan" : "Pelanggan bayar"}</dt><dd className="font-mono">{valid ? rupiah.format(Math.abs(net)) : "-"}</dd></div>
                </dl>
              )}
              {modal.mode !== "delete" && valid && net > 0 && (
                <div className="mb-3 flex items-center justify-between gap-3 text-sm">
                  <span>Cara bayar pelanggan</span>
                  <div className="flex gap-2" role="radiogroup" aria-label="Cara bayar pelanggan">
                    {([["tf", "TF"], ["cash", "Cash"]] as const).map(([value, label]) => (
                      <button key={value} type="button" role="radio" aria-checked={form.payment === value} disabled={modal.mode === "view"}
                        onClick={() => setForm({ ...form, payment: value })}
                        className={`rounded-xl border px-5 py-2 text-sm font-semibold ${form.payment === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/60"}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {modal.mode !== "delete" && valid && net < 0 && (
                <p className="mb-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
                  Nilai barang bekas lebih besar. Selisihnya otomatis masuk Daily Spend
                  {form.usedCategory ? ` pos ${posLabel(form.usedCategory)}` : " sesuai kategori barang bekas"}. Bisa dikurangi dengan menambah barang atau jasa di langkah 4.
                </p>
              )}
              {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
              {modal.mode !== "view" && (
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setModal(null)} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Batal</button>
                  <button type="submit" disabled={busy || uploading} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                    {busy ? "Memproses..." : modal.mode === "delete" ? "Ya, batalkan" : "Simpan Tukar Tambah"}
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
