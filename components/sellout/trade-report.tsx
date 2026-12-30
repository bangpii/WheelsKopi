"use client";

import { useBranchOptions, useFormStores, useShowBranchFilter } from "@/lib/use-branch-options";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { fetchJson } from "@/lib/api";
import { accountOf } from "@/lib/sales-account";
import { accountGroups, accountLabel, usePosSettings } from "@/lib/pos";
import { TradePhotos } from "@/components/sellout/trade-photos";
import { rupiah } from "@/lib/dashboard-data";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import {
  displayDate,
  todayInputDate,
  type TradeRecord, extrasTotal } from "@/lib/transaction-data";

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";

const PAGE_SIZE = 8;
// 50000 ditampilkan 50.000; yang disimpan tetap angka saja.
const formatThousand = (value: string | number) => (value === "" ? "" : Number(value).toLocaleString("id-ID"));
const onlyDigits = (value: string) => value.replace(/\D/g, "");

interface TradeForm {
  store: string;
  date: string;
  bonNumber: string;
  product: string;
  price: string;
  notes: string;
  status: "Available" | "Sold";
}

const emptyForm: TradeForm = {
  store: "",
  date: "",
  bonNumber: "",
  product: "",
  price: "0",
  notes: "",
  status: "Available",
};

/** "available" = barang bekas belum laku (Transaction), "sold" = sudah laku (Report). */
export function TradeReport({ view }: { view: "available" | "sold" }) {
  const sold = view === "sold";
  const title = sold ? "Sellout Tukar Tambah" : "Trade Sellout";
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branch, setBranch] = useState("");
  const [account, setAccount] = useState("");
  const { trades: records, setTrades: setRecords, products } = useData();
  const { storeNames, pickStore } = useFormStores();
  const can = useCan();
  const [isOpen, setIsOpen] = useState(false);
  const { form, setForm, startCreate, preserveDraft, discardDraft } =
    useModalDraft<TradeForm>(emptyForm);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [selling, setSelling] = useState<TradeRecord | null>(null);
  const [salePrice, setSalePrice] = useState("");
  const [buyer, setBuyer] = useState("");
  const [sellError, setSellError] = useState("");
  const [busy, setBusy] = useState(false);

  const openSell = (row: TradeRecord) => {
    setSelling(row);
    setSalePrice("");
    setBuyer("");
    setSellError("");
  };

  const sellUsed = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selling || busy) return;
    const total = Number(salePrice) * (selling.qty || 1);
    if (total <= 0) {
      setSellError("Harga jual wajib diisi.");
      return;
    }
    setBusy(true);
    try {
      await fetchJson(`/api/v1/transactions/trades/${selling.id}/sell`, {
        method: "PUT",
        body: JSON.stringify({ sale_price: total, buyer_name: buyer }),
      });
      setSelling(null);
    } catch (e) {
      setSellError(e instanceof Error ? e.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  };


  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!form.bonNumber.trim() || !form.product.trim()) {
      setError("Nomor bon dan produk wajib diisi.");
      return;
    }

    const record: TradeRecord = {
      id: `TT-${records.length + 1}-${form.bonNumber}`,
      store: form.store,
      date: displayDate(form.date),
      bonNumber: form.bonNumber.trim(),
      product: form.product.trim(),
      price: Number(form.price) || 0,
      notes: form.notes,
      status: form.status,
    };

    const next = [record, ...records];
    setRecords(next);
    discardDraft();
    setIsOpen(false);
  };

  const toggleStatus = (id: string) => {
    const next = records.map((row) =>
      row.id === id
        ? {
            ...row,
            status: row.status === "Sold" ? ("Available" as const) : ("Sold" as const),
          }
        : row,
    );
    setRecords(next);
  };

  // Filter tanggal: tanggal tukar ATAU tanggal barang bekas laku.
  const [mode, setMode] = useState<"semua" | "hari" | "bulan" | "tahun">("semua");
  const [picked, setPicked] = useState(todayInputDate);
  const prefix = mode === "semua" ? "" : picked.slice(0, mode === "hari" ? 10 : mode === "bulan" ? 7 : 4);
  const inPeriod = (date?: string) => !prefix || !!date?.startsWith(prefix);
  usePosSettings();
  const accountFor = (row: TradeRecord) => (row.productId ? accountLabel(accountOf(products.find((p) => p.id === row.productId)), row.store) : "-");
  const accountNames = accountGroups(Array.from(new Set(records.map((row) => row.store)))).map((group) => group.label);
  // Semua baris sesuai cabang + periode, sebelum filter akun (dipakai juga untuk angka di tombol akun).
  const scoped = records.filter(
    (row) =>
      row.status === (sold ? "Sold" : "Available") &&
      (!branch || row.store === branch) &&
      (inPeriod(row.date) || (!!row.salePrice && inPeriod(row.soldDate))),
  );
  const activeAccount = accountNames.includes(account) ? account : "";
  const filtered = activeAccount ? scoped.filter((row) => accountFor(row) === activeAccount) : scoped;
  // Rumus sama dengan "Total Keseluruhan": uang pelanggan (tanggal tukar) + hasil jual bekas (tanggal laku).
  const moneyOf = (row: TradeRecord) =>
    (inPeriod(row.date) && row.fullPrice ? row.fullPrice - row.price + extrasTotal(row.extras) : 0) +
    (inPeriod(row.soldDate) ? (row.salePrice ?? 0) : 0);

  const { page: currentPage, rows: pagedRecords } = paginateRows(filtered, page, PAGE_SIZE);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">
              {sold ? "Report" : "Transaction"}
            </p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              {title}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {sold
                ? "Barang bekas tukar tambah yang sudah terjual."
                : "Barang tukar-tambah yang belum terjual. Setelah terjual, barang pindah ke Report Sellout Tukar Tambah dan masuk pembukuan."}
            </p>
          </div>
          {!sold && can("trade-sellout", "input") && (
            <button
              type="button"
              onClick={() => {
                startCreate({
                  ...emptyForm,
                  store: storeNames[0] ?? "",
                  date: todayInputDate(),
                });
                setError("");
                setIsOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              <Plus className="size-4" />
              Tambah Trade
            </button>
          )}
        </header>

        <div className="surface flex flex-wrap items-center gap-2 p-4">
          {([["semua", "Semua"], ["hari", "Per Hari"], ["bulan", "Per Bulan"], ["tahun", "Per Tahun"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setPage(1); }}
              className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${mode === value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
              {label}
            </button>
          ))}
          {mode === "hari" && (
            <input type="date" value={picked} onChange={(e) => { setPicked(e.target.value || todayInputDate()); setPage(1); }} className="field-select w-full sm:w-44" aria-label="Tanggal" />
          )}
          {mode === "bulan" && (
            <input type="month" value={picked.slice(0, 7)} onChange={(e) => { setPicked(e.target.value ? `${e.target.value}-01` : todayInputDate()); setPage(1); }} className="field-select w-full sm:w-44" aria-label="Bulan" />
          )}
          {mode === "tahun" && (
            <select value={picked.slice(0, 4)} onChange={(e) => { setPicked(`${e.target.value}-01-01`); setPage(1); }} className="field-select w-full sm:w-32" aria-label="Tahun">
              {Array.from(new Set([todayInputDate(), ...records.flatMap((r) => [r.date, r.soldDate ?? ""])].map((d) => d.slice(0, 4)).filter(Boolean))).sort().reverse().map((year) => (
                <option key={year}>{year}</option>
              ))}
            </select>
          )}
          {!sold && (
            <select value={account} onChange={(e) => { setAccount(e.target.value); setPage(1); }} className="field-select w-full sm:ml-auto sm:w-56" aria-label="Akun">
              <option value="">Semua Akun</option>
              {accountNames.map((name) => <option key={name}>{name}</option>)}
            </select>
          )}
          {showBranchFilter && (
            <select value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); }} className="field-select w-full sm:w-56" aria-label="Toko">
              <option value="">Semua Cabang</option>
              {branchOptions.map((name) => <option key={name}>{name}</option>)}
            </select>
          )}
        </div>

        {sold && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5" role="group" aria-label="Filter akun">
            {["", ...accountNames].map((name) => {
              const rows = name ? scoped.filter((row) => accountFor(row) === name) : scoped;
              const active = activeAccount === name;
              return (
                <button
                  key={name || "semua"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => { setAccount(name); setPage(1); }}
                  className={`rounded-xl border px-4 py-3 text-left transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/60"}`}
                >
                  <span className="block text-sm font-semibold">{name || "Semua Akun"}</span>
                  <span className="mt-0.5 block text-xs tabular-nums opacity-80">
                    {rupiah.format(rows.reduce((sum, row) => sum + moneyOf(row), 0))} · {rows.length} transaksi
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1500px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Store</th>
                  <th className={thClass}>Date</th>
                  <th className={thClass}>Bon Number</th>
                  <th className={thClass}>Product</th>
                  <th className={thClass}>Akun</th>
                  <th className={thClass}>Jumlah</th>
                  {["Tagihan Toko", "Harga TT Pelanggan", "Pelanggan Bayar", "Harga Pencari Bekas", "Total", "Untung Bekas", "Rugi Bekas"].map((label) => (
                    <th key={label} className={`${thClass} text-right`}>{label}</th>
                  ))}
                  <th className={thClass}>Notes</th>
                  <th className={thClass}>Status</th>
                  <th className={`${thClass} text-center`}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={16}
                      className="px-4 py-14 text-center text-sm text-muted-foreground"
                    >
                      {sold ? "Belum ada barang bekas yang terjual." : "Belum ada barang yang belum terjual."}
                    </td>
                  </tr>
                ) : (
                  pagedRecords.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className={tdClass}>{row.store}</td>
                      <td className={tdClass}>
                        {row.date}
                        {row.soldDate && <span className="block text-xs text-muted-foreground">Laku: {row.soldDate}</span>}
                      </td>
                      <td className={`${tdClass} font-mono font-semibold`}>
                        {row.bonNumber}
                      </td>
                      <td className={`${tdClass} font-medium`}>{[row.product, ...(row.extras ?? []).map((x) => `+ ${x.qty}× ${x.name}`)].join(" ")}</td>
                      <td className={tdClass}>
                        {accountFor(row)}
                      </td>
                      <td className={`${tdClass} font-mono`}>{row.qty || 1}</td>
                      {(() => {
                        const full = row.fullPrice ?? 0;
                        const sale = row.salePrice ?? 0;
                        return [
                          full || null,
                          row.price,
                          full ? full - row.price + extrasTotal(row.extras) : null,
                          sale || null,
                          full ? full - row.price + extrasTotal(row.extras) + sale : null,
                          sale && sale >= row.price ? sale - row.price : null,
                        ].map((value, i) => (
                          <td key={i} className={`${tdClass} text-right font-mono`}>
                            {value === null ? "-" : rupiah.format(value)}
                          </td>
                        ));
                      })()}
                      <td className={`${tdClass} text-right font-mono`}>
                        {row.salePrice && row.salePrice < row.price ? (
                          <span className="rounded-full bg-danger-soft px-2.5 py-1 font-semibold text-danger">
                            -{rupiah.format(row.price - row.salePrice)}
                          </span>
                        ) : "-"}
                      </td>
                      <td className={`${tdClass} max-w-[260px] truncate`}>
                        {[row.customerName && `Pelanggan: ${row.customerName}`, row.buyerName && `Pembeli: ${row.buyerName}`, row.notes].filter(Boolean).join(" · ") || "-"}
                        <TradePhotos photos={row.photos ?? []} />
                      </td>
                      <td className={tdClass}>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                            row.status === "Sold"
                              ? "bg-success-soft text-success"
                              : "bg-warning-soft text-warning"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className={`${tdClass} text-center`}>
                        {(row.fullPrice ?? 0) > 0 && row.status === "Available" && can("trade-sellout", "edit") && (
                          <button type="button" onClick={() => openSell(row)} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground">
                            Jual Bekas
                          </button>
                        )}
                        {!row.fullPrice && can("trade-sellout", "edit") && (
                          <button
                            type="button"
                            onClick={() => toggleStatus(row.id)}
                            className="rounded-lg bg-muted px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                          >
                            {row.status === "Sold" ? "Set Available" : "Set Sold"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filtered.length > 0 && (() => {
                // Total periode (semua halaman): kolom tukar ikut tanggal tukar, hasil bekas ikut tanggal laku.
                const sum = filtered.reduce(
                  (acc, row) => {
                    const traded = inPeriod(row.date);
                    const full = traded ? (row.fullPrice ?? 0) : 0;
                    const sale = inPeriod(row.soldDate) ? (row.salePrice ?? 0) : 0;
                    const paid = full ? full - row.price + extrasTotal(row.extras) : 0;
                    return {
                      qty: acc.qty + (traded ? row.qty || 1 : 0),
                      money: [full, traded ? row.price : 0, paid, sale, paid + sale, sale && sale >= row.price ? sale - row.price : 0]
                        .map((value, i) => acc.money[i] + value),
                      loss: acc.loss + (sale && sale < row.price ? row.price - sale : 0),
                    };
                  },
                  { qty: 0, money: [0, 0, 0, 0, 0, 0], loss: 0 },
                );
                // Report: hanya Jumlah dan Total (pojok kanan bawah), seperti Report Sellout.
                if (sold) {
                  return (
                    <tfoot className="border-t-2 border-border bg-muted/60 font-semibold">
                      <tr>
                        <td colSpan={5} className={tdClass}>Total Keseluruhan</td>
                        <td className={`${tdClass} font-mono`}>{sum.qty}</td>
                        <td colSpan={9} />
                        <td className={`${tdClass} text-right font-mono tabular-nums`}>{rupiah.format(sum.money[4])}</td>
                      </tr>
                    </tfoot>
                  );
                }
                return (
                  <tfoot className="bg-muted/50 font-semibold">
                    <tr>
                      <td colSpan={5} className={tdClass}>Total Keseluruhan</td>
                      <td className={`${tdClass} font-mono`}>{sum.qty}</td>
                      {sum.money.map((value, i) => (
                        <td key={i} className={`${tdClass} text-right font-mono`}>{rupiah.format(value)}</td>
                      ))}
                      <td className={`${tdClass} text-right font-mono ${sum.loss ? "text-danger" : ""}`}>{sum.loss ? `-${rupiah.format(sum.loss)}` : "-"}</td>
                      <td colSpan={3} className={tdClass} />
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsOpen(false); })}>
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                Tambah Trade Sellout
              </h2>
              <button
                type="button"
                onClick={() => { discardDraft(); setIsOpen(false); }}
                className="text-muted-foreground hover:text-danger"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {pickStore && (
<label className="space-y-1.5 text-sm">
                  <span className="font-medium">Store</span>
                  <select
                    value={form.store}
                    onChange={(event) =>
                      setForm({ ...form, store: event.target.value })
                    }
                    className={fieldClass}
                  >
                    {storeNames.map((store) => (
                      <option key={store}>{store}</option>
                    ))}
                  </select>
                </label>
)}
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Date</span>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(event) =>
                      setForm({ ...form, date: event.target.value })
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Bon Number</span>
                  <input
                    required
                    value={form.bonNumber}
                    onChange={(event) =>
                      setForm({ ...form, bonNumber: event.target.value })
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Price</span>
                  <input
                    inputMode="numeric"
                    value={formatThousand(form.price)}
                    onChange={(event) =>
                      setForm({ ...form, price: onlyDigits(event.target.value) })
                    }
                    className={fieldClass}
                  />
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Product</span>
                  <input
                    required
                    value={form.product}
                    onChange={(event) =>
                      setForm({ ...form, product: event.target.value })
                    }
                    placeholder="Velg second / barang TT"
                    className={fieldClass}
                  />
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Notes</span>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(event) =>
                      setForm({ ...form, notes: event.target.value })
                    }
                    className={`${fieldClass} resize-none`}
                  />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Status</span>
                  <select
                    value={form.status}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        status: event.target.value as TradeForm["status"],
                      })
                    }
                    className={fieldClass}
                  >
                    <option value="Available">Available</option>
                    <option value="Sold">Sold</option>
                  </select>
                </label>
              </div>

              {error && (
                <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { discardDraft(); setIsOpen(false); }}
                  className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
      </div>
      )}

      {selling && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop">
          <form onSubmit={sellUsed} className="w-full max-w-md space-y-4 rounded-2xl p-6 liquid-glass">
            <h2 className="font-display text-lg font-semibold">Jual Barang Bekas</h2>
            <p className="text-sm text-muted-foreground">
              {selling.product} · {selling.bonNumber}. Jumlah {selling.qty || 1}. Harga bekas dari pelanggan {rupiah.format(selling.price / (selling.qty || 1))} per barang.
            </p>
            <label className="block text-sm">Harga jual ke pencari bekas (per barang)
              <input required autoFocus inputMode="numeric" value={formatThousand(salePrice)} onChange={(e) => setSalePrice(onlyDigits(e.target.value))} className={fieldClass} />
            </label>
            <label className="block text-sm">Nama pembeli
              <input value={buyer} onChange={(e) => setBuyer(e.target.value)} className={fieldClass} />
            </label>
            <p className="text-sm font-semibold">
              Total: {rupiah.format((selling.fullPrice ?? 0) - selling.price + extrasTotal(selling.extras) + (Number(salePrice) || 0) * (selling.qty || 1))}
            </p>
            {sellError && <p role="alert" className="text-sm text-danger">{sellError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSelling(null)} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Batal</button>
              <button type="submit" disabled={busy} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Simpan</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
