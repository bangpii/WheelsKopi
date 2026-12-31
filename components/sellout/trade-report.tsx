"use client";

import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { fetchJson } from "@/lib/api";
import { accountOf } from "@/lib/sales-account";
import { accountGroups, accountLabel, POS_KEYS, posLabel, rekeningOf, usePosSettings, type PosKey } from "@/lib/pos";
import { TradePhotos } from "@/components/sellout/trade-photos";
import { rupiah } from "@/lib/dashboard-data";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import {
  todayInputDate,
  type TradeRecord, tradeNet } from "@/lib/transaction-data";

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";

const PAGE_SIZE = 8;
// 50000 ditampilkan 50.000; yang disimpan tetap angka saja.
const formatThousand = (value: string | number) => (value === "" ? "" : Number(value).toLocaleString("id-ID"));
const onlyDigits = (value: string) => value.replace(/\D/g, "");

/** "available" = barang bekas belum laku (Transaction), "sold" = sudah laku (Report). */
export function TradeReport({ view }: { view: "available" | "sold" }) {
  const sold = view === "sold";
  const title = sold ? "Sellout Tukar Tambah" : "Trade Sellout";
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branch, setBranch] = useState("");
  const [account, setAccount] = useState("");
  const { trades: records, setTrades: setRecords, products } = useData();
  const can = useCan();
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
    const total = Number(salePrice) * (selling.usedQty || 1);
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

  // Filter tanggal (hanya Report): tanggal tukar ATAU tanggal barang bekas laku.
  const [mode, setMode] = useState<"semua" | "hari" | "bulan" | "tahun">("semua");
  const [picked, setPicked] = useState(todayInputDate);
  const prefix = mode === "semua" ? "" : picked.slice(0, mode === "hari" ? 10 : mode === "bulan" ? 7 : 4);
  const inPeriod = (date?: string) => !prefix || !!date?.startsWith(prefix);
  usePosSettings();
  const accountNames = accountGroups(Array.from(new Set(records.map((row) => row.store)))).map((group) => group.label);
  // Kategori mengikuti barang yang ditukar: Ban, Other Velg, Other Non Velg, Sorted.
  const [category, setCategory] = useState<PosKey | "">("");
  const categoryOf = (row: TradeRecord): PosKey | "" => {
    if (row.usedCategory) return row.usedCategory;
    // Data lama: ikut kategori barang baru.
    const product = products.find((p) => p.id === row.productId);
    return product ? accountOf(product) : "";
  };
  // Semua baris sesuai cabang + periode, sebelum filter akun (dipakai juga untuk angka di tombol akun).
  const scoped = records.filter(
    (row) =>
      row.status === (sold ? "Sold" : "Available") &&
      (!branch || row.store === branch) &&
      (sold ? inPeriod(row.soldDate || row.date) : inPeriod(row.date)),
  );
  const activeAccount = accountNames.includes(account) ? account : "";
  // Report ini hanya berisi hasil jual barang bekas, masuk akun kategori barang bekas.
  // Uang yang dibayar pelanggan tukar tambah dilaporkan di Report Sellout.
  const usedAccountFor = (row: TradeRecord) => {
    const key = categoryOf(row);
    return key ? accountLabel(key, row.store) : "-";
  };
  const inAccount = (row: TradeRecord, name: string) => !name || usedAccountFor(row) === name;
  const moneyOf = (row: TradeRecord) => row.salePrice ?? 0;
  const byAccount = activeAccount ? scoped.filter((row) => inAccount(row, activeAccount)) : scoped;
  const filtered = category ? byAccount.filter((row) => categoryOf(row) === category) : byAccount;

  // Nama kategori di Trade Sellout: Ban dan Non Velg diawali nama rekening toko.
  const stockStores = branch ? [branch] : Array.from(new Set(records.map((row) => row.store)));
  const categoryName = (key: PosKey, stores: string[] = stockStores) => {
    if (key === "velg" || key === "sorted") return posLabel(key);
    const banks = Array.from(new Set((stores.length ? stores : [""]).map((store) => rekeningOf(key, store))));
    return `${banks.join(" / ")} ${posLabel(key)}`;
  };
  const qtyOf = (row: TradeRecord) => row.usedQty || row.qty || 1;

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
                ? "Hasil jual barang bekas tukar tambah. Uang yang dibayar pelanggan ada di Report Sellout."
                : "Stok barang bekas tukar tambah yang belum laku. Setelah dijual, barang pindah ke Report Sellout Tukar Tambah dan masuk pembukuan."}
            </p>
          </div>
        </header>

        {(sold || showBranchFilter) && (
        <div className={sold ? "surface flex flex-wrap items-center gap-2 p-4" : "flex justify-end"}>
          {sold && ([["semua", "Semua"], ["hari", "Per Hari"], ["bulan", "Per Bulan"], ["tahun", "Per Tahun"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setPage(1); }}
              className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${mode === value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
              {label}
            </button>
          ))}
          {sold && mode === "hari" && (
            <input type="date" value={picked} onChange={(e) => { setPicked(e.target.value || todayInputDate()); setPage(1); }} className="field-select w-full sm:w-44" aria-label="Tanggal" />
          )}
          {sold && mode === "bulan" && (
            <input type="month" value={picked.slice(0, 7)} onChange={(e) => { setPicked(e.target.value ? `${e.target.value}-01` : todayInputDate()); setPage(1); }} className="field-select w-full sm:w-44" aria-label="Bulan" />
          )}
          {sold && mode === "tahun" && (
            <select value={picked.slice(0, 4)} onChange={(e) => { setPicked(`${e.target.value}-01-01`); setPage(1); }} className="field-select w-full sm:w-32" aria-label="Tahun">
              {Array.from(new Set([todayInputDate(), ...records.flatMap((r) => [r.date, r.soldDate ?? ""])].map((d) => d.slice(0, 4)).filter(Boolean))).sort().reverse().map((year) => (
                <option key={year}>{year}</option>
              ))}
            </select>
          )}
          {showBranchFilter && (
            <select value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); }} className="field-select w-full sm:ml-auto sm:w-56" aria-label="Toko">
              <option value="">Semua Cabang</option>
              {branchOptions.map((name) => <option key={name}>{name}</option>)}
            </select>
          )}
        </div>
        )}

        {!sold && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5" role="group" aria-label="Filter kategori barang">
            {(["", ...POS_KEYS] as const).map((key) => {
              const rows = key ? scoped.filter((row) => categoryOf(row) === key) : scoped;
              const active = category === key;
              return (
                <button
                  key={key || "semua"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => { setCategory(key); setPage(1); }}
                  className={`rounded-xl border px-4 py-3 text-left transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/60"}`}
                >
                  <span className="block text-sm font-semibold">{key ? categoryName(key) : "Semua Kategori"}</span>
                  <span className="mt-0.5 block text-xs tabular-nums opacity-80">
                    {rows.reduce((sum, row) => sum + qtyOf(row), 0)} barang belum laku
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {sold && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5" role="group" aria-label="Filter akun">
            {["", ...accountNames].map((name) => {
              const rows = scoped.filter((row) => inAccount(row, name));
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
            {!sold ? (
            <table className="w-full min-w-[960px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Toko / Tanggal</th>
                  <th className={thClass}>Bon Number</th>
                  <th className={thClass}>Barang Bekas</th>
                  <th className={thClass}>Kategori</th>
                  <th className={thClass}>Jumlah</th>
                  <th className={`${thClass} text-right`}>Harga TT Pelanggan</th>
                  <th className={thClass}>Pelanggan / Catatan</th>
                  <th className={`${thClass} text-center`}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-14 text-center text-sm text-muted-foreground">
                      Belum ada barang yang belum terjual.
                    </td>
                  </tr>
                ) : (
                  pagedRecords.map((row) => {
                    const key = categoryOf(row);
                    return (
                      <tr key={row.id} className="align-top hover:bg-muted/30">
                        <td className={tdClass}>
                          {row.store}
                          <span className="block text-xs text-muted-foreground">{row.date}</span>
                        </td>
                        <td className={`${tdClass} font-mono font-semibold`}>{row.bonNumber}</td>
                        <td className={`${tdClass} min-w-[200px] !whitespace-normal font-medium`}>
                          {row.usedName || row.product}
                          {row.usedName && (
                            <span className="block text-xs font-normal text-muted-foreground">
                              Ditukar dengan: {[row.product, ...(row.extras ?? []).map((x) => `+ ${x.qty}× ${x.name}`)].join(" ")}
                            </span>
                          )}
                          {!!row.photos?.length && <div className="mt-2"><TradePhotos photos={row.photos} /></div>}
                        </td>
                        <td className={tdClass}>{key ? categoryName(key, [row.store]) : "-"}</td>
                        <td className={`${tdClass} font-mono`}>{qtyOf(row)}</td>
                        <td className={`${tdClass} text-right font-mono`}>
                          {rupiah.format(row.price)}
                          {qtyOf(row) > 1 && (
                            <span className="block text-xs text-muted-foreground">{rupiah.format(row.price / qtyOf(row))} / barang</span>
                          )}
                        </td>
                        <td className={`${tdClass} max-w-[220px] !whitespace-normal`}>
                          {row.customerName || "-"}
                          {row.notes && <span className="block text-xs text-muted-foreground">{row.notes}</span>}
                        </td>
                        <td className={`${tdClass} text-center`}>
                          {can("trade-sellout", "edit") && (
                            row.fullPrice ? (
                              <button type="button" onClick={() => openSell(row)} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground">
                                Jual Bekas
                              </button>
                            ) : (
                              <button type="button" onClick={() => toggleStatus(row.id)} className="rounded-lg bg-muted px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground">
                                Set Sold
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            ) : (
            <table className="w-full min-w-[1500px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Store</th>
                  <th className={thClass}>Date</th>
                  <th className={thClass}>Bon Number</th>
                  <th className={thClass}>Barang Bekas</th>
                  <th className={thClass}>Akun</th>
                  <th className={thClass}>Jumlah</th>
                  {["Tagihan Toko", "Harga TT Pelanggan", "Pelanggan Bayar (info)", "Harga Pencari Bekas", "Untung Bekas", "Rugi Bekas"].map((label) => (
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
                      colSpan={15}
                      className="px-4 py-14 text-center text-sm text-muted-foreground"
                    >
                      Belum ada barang bekas yang terjual.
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
                      <td className={`${tdClass} font-medium`}>
                        {row.usedName || row.product}
                        {row.usedName && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            Ditukar dengan: {[row.product, ...(row.extras ?? []).map((x) => `+ ${x.qty}× ${x.name}`)].join(" ")}
                          </span>
                        )}
                      </td>
                      <td className={tdClass}>
                        {usedAccountFor(row)}
                      </td>
                      <td className={`${tdClass} font-mono`}>{row.usedQty || row.qty || 1}</td>
                      {(() => {
                        const full = row.fullPrice ?? 0;
                        const sale = row.salePrice ?? 0;
                        return [
                          full || null,
                          row.price,
                          // Hanya keterangan: tidak ikut total, sudah dihitung di Report Sellout.
                          full ? tradeNet(row) : null,
                          sale || null,
                          sale && sale >= row.price ? sale - row.price : null,
                        ].map((value, i) => (
                          <td key={i} className={`${tdClass} text-right font-mono`}>
                            {value === null ? "-" : value < 0 ? `Toko bayar ${rupiah.format(-value)}` : rupiah.format(value)}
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
                const qty = filtered.reduce((sum, row) => sum + qtyOf(row), 0);
                const total = filtered.reduce((sum, row) => sum + moneyOf(row), 0);
                // Total diletakkan tepat di bawah kolom Harga Pencari Bekas.
                return (
                  <tfoot className="border-t-2 border-border bg-muted/60 font-semibold">
                    <tr>
                      <td colSpan={5} className={tdClass}>Total Keseluruhan</td>
                      <td className={`${tdClass} font-mono`}>{qty}</td>
                      <td colSpan={3} />
                      <td className={`${tdClass} text-right font-mono tabular-nums`}>{rupiah.format(total)}</td>
                      <td colSpan={5} />
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
            )}
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

      {selling && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop">
          <form onSubmit={sellUsed} className="w-full max-w-md space-y-4 rounded-2xl p-6 liquid-glass">
            <h2 className="font-display text-lg font-semibold">Jual Barang Bekas</h2>
            <p className="text-sm text-muted-foreground">
              {selling.usedName || selling.product} · {selling.bonNumber}. Jumlah {selling.usedQty || 1}. Harga bekas dari pelanggan {rupiah.format(selling.price / (selling.usedQty || 1))} per barang.
            </p>
            <label className="block text-sm">Harga jual ke pencari bekas (per barang)
              <input required autoFocus inputMode="numeric" value={formatThousand(salePrice)} onChange={(e) => setSalePrice(onlyDigits(e.target.value))} className={fieldClass} />
            </label>
            <label className="block text-sm">Nama pembeli
              <input value={buyer} onChange={(e) => setBuyer(e.target.value)} className={fieldClass} />
            </label>
            <p className="text-sm font-semibold">
              Total: {rupiah.format(Math.max(tradeNet(selling), 0) + (Number(salePrice) || 0) * (selling.usedQty || 1))}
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
