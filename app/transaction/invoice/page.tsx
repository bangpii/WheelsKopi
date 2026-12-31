"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { FileText, Printer, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { closeOnBackdrop } from "@/lib/modal";
import { rupiah } from "@/lib/dashboard-data";
import { useData } from "@/lib/context/data-context";
import { distribusiPrices } from "@/lib/sellout-lines";
import { useCan, useIsAdministrator } from "@/lib/permissions";
import { useCanSeeHargaAsli } from "@/lib/use-division";
import { useTenant } from "@/lib/use-tenant";
import {
} from "@/lib/integration";
import { displayDate, tradeNet, type SelloutRecord, type TradeRecord } from "@/lib/transaction-data";
import { fetchJson } from "@/lib/api";
import { useBranchOptions, useShowBranchFilter, usePusatStores } from "@/lib/use-branch-options";
import { TablePagination, paginateRows } from "@/components/table-pagination";

const PAGE_SIZE = 8;

/** tradeCredit terisi hanya untuk baris Tukar Tambah (harga barang bekas). */
type InvoiceRow = SelloutRecord & { tradeCredit?: number; usedName?: string };

// Tampilan saja: Tukar Tambah tidak disalin ke data Sellout agar laporan tidak dobel.
function tradeInvoice(t: TradeRecord): InvoiceRow {
  const full = t.fullPrice ?? 0;
  const qty = t.qty || 1;
  return {
    id: t.id,
    number: t.bonNumber,
    date: displayDate(t.date),
    dateISO: t.date,
    store: t.store,
    customer: t.customerName || "-",
    description: "",
    car: "",
    licensePlate: "",
    createdAt: t.date,
    items: [{ productId: t.productId ?? "", name: t.product, qty, price: full / qty }, ...(t.extras ?? [])],
    total: tradeNet(t),
    tradeCredit: t.price,
    usedName: t.usedName,
    status: t.invoicedAt ? "Sudah Invoice" : "Siap Invoice",
  };
}

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";


export default function InvoicePage() {
  const {
    sellouts: records,
    setSellouts: setRecords,
    products,
    trades,
    stores,
  } = useData();

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // Hanya untuk tabel daftar invoice, tidak ikut ke preview / cetakan pelanggan.
  const priceLines = (row: InvoiceRow, key: "hargaAsli" | "tagihan") =>
    row.items.map((item, index) => {
      // Tagihan Toko = nilai baris di bon (qty x harga satuan); Harga Asli tetap per unit.
      const value = item.kind === "jasa" ? 0
        : key === "tagihan" ? item.qty * item.price
        : distribusiPrices(productMap.get(item.productId)).hargaAsli;
      return (
        <div key={`${item.productId}-${index}`}>
          {item.kind === "jasa" ? "Jasa Toko" : value ? rupiah.format(value) : "-"}
        </div>
      );
    });

  const can = useCan();
  const isAdmin = useIsAdministrator();
  const showHargaAsli = useCanSeeHargaAsli();
  const tenant = useTenant();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branchFilter, setBranchFilter] = useState("All");
  const pusat = usePusatStores();
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<InvoiceRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const invoices = useMemo<InvoiceRow[]>(
    () =>
      [
        ...records.filter((row) => row.status === "Siap Invoice" || row.status === "Sudah Invoice"),
        ...trades.filter((t) => (t.fullPrice ?? 0) > 0).map(tradeInvoice),
      ]
        .filter(
          (row: InvoiceRow) =>
            !pusat.has(row.store) && (branchFilter === "All" || row.store === branchFilter),
        )
        .sort((a, b) => (b.dateISO ?? "").localeCompare(a.dateISO ?? "")),
    [records, trades, branchFilter, pusat],
  );

  const { page: currentPage, rows: pagedInvoices } = paginateRows(invoices, page, PAGE_SIZE);

  const openPreview = (row: InvoiceRow) => {
    setError("");
    setSelected(row);
  };

  const closePreview = () => setSelected(null);

  // Bon lama yang sudah jadi invoice tetapi uangnya belum masuk Finance Store.
  const postFinance = async (row: InvoiceRow) => {
    if (busy) return;
    if (!window.confirm(`Masukkan ${rupiah.format(row.total)} (${row.number}) ke Finance Store?\nCek Finance Store dulu: lanjutkan hanya bila bon ini belum tercatat.`)) return;
    setBusy(true);
    try {
      const storeId = stores.find((s) => s.storeName === row.store)?.id;
      await fetchJson(`/api/v1/transactions/sellouts/${row.id}`, {
        method: "PUT",
        body: JSON.stringify({ status: "Sudah Invoice", post_finance: true }),
        ...(storeId ? { headers: { "X-Branch-Store": storeId } } : {}),
      });
      setRecords((current) => current.map((r) => (r.id === row.id ? { ...r, financeAmount: r.total } : r)));
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  };

  const issueInvoice = async () => {
    if (!selected || busy) return;

    if (selected.tradeCredit !== undefined) {
      setBusy(true);
      setError("");
      try {
        const storeId = stores.find((s) => s.storeName === selected.store)?.id;
        await fetchJson(`/api/v1/transactions/trades/${selected.id}/invoice`, {
          method: "PUT",
          ...(storeId ? { headers: { "X-Branch-Store": storeId } } : {}),
        });
        setSelected(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Gagal menyimpan.");
      } finally {
        setBusy(false);
      }
      return;
    }

    const next = records.map((row) =>
      row.id === selected.id
        ? { ...row, status: "Sudah Invoice" as const }
        : row,
    );

    // Finance Store dicatat server saat status berubah, jadi tidak dihitung di sini.
    setRecords(next);
    setSelected(null);
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header>
          <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">
            Transaction
          </p>
          <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            Invoice
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Setiap Sellout dan Sellout Tukar Tambah yang disimpan masuk ke sini. Klik tombol Invoice
            di kolom Aksi untuk membuat invoice-nya.
          </p>
        </header>

        <div className="flex items-center justify-end">
          {showBranchFilter && (
            <select
              value={branchFilter}
              onChange={(event) => {
                setBranchFilter(event.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none focus:border-primary/50"
              aria-label="Filter cabang"
            >
              <option value="All">Semua Cabang</option>
              {branchOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}
        </div>

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1300px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Nomor Bon</th>
                  <th className={thClass}>Tanggal</th>
                  <th className={thClass}>Customer</th>
                  <th className={thClass}>Store</th>
                  <th className={thClass}>Produk</th>
                  {showHargaAsli && <th className={`${thClass} text-right`}>Harga Asli Ban</th>}
                  <th className={`${thClass} text-right`}>Tagihan Toko</th>
                  <th className={`${thClass} text-right`}>Total</th>
                  <th className={thClass}>Status</th>
                  <th className={`${thClass} text-center`}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={showHargaAsli ? 10 : 9}
                      className="px-4 py-14 text-center text-sm text-muted-foreground"
                    >
                      Belum ada invoice. Buat sellout atau tukar tambah terlebih dahulu.
                    </td>
                  </tr>
                ) : (
                  pagedInvoices.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className={`${tdClass} font-mono font-semibold`}>
                        INV-{row.number}
                        {row.tradeCredit !== undefined && (
                          <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning">Tukar Tambah</span>
                        )}
                      </td>
                      <td className={`${tdClass} text-muted-foreground`}>
                        {row.date}
                      </td>
                      <td className={`${tdClass} font-medium`}>{row.customer}</td>
                      <td className={tdClass}>{row.store}</td>
                      <td className={tdClass}>
                        {row.items.map((item, index) => (
                          <div key={`${item.productId}-${index}`}>
                            {item.name} x{item.qty}
                          </div>
                        ))}
                      </td>
                      {showHargaAsli && (
                        <td className={`${tdClass} text-right font-mono tabular-nums`}>
                          {priceLines(row, "hargaAsli")}
                        </td>
                      )}
                      <td className={`${tdClass} text-right font-mono tabular-nums`}>
                        {priceLines(row, "tagihan")}
                        {!!row.tradeCredit && <div className="text-muted-foreground">Bekas -{rupiah.format(row.tradeCredit)}</div>}
                      </td>
                      <td
                        className={`${tdClass} text-right font-mono font-semibold tabular-nums`}
                      >
                        {row.total < 0 ? `Toko bayar ${rupiah.format(-row.total)}` : rupiah.format(row.total)}
                      </td>
                      <td className={tdClass}>
                        <span
                          className={`inline-flex items-center rounded-full px-3 py-1.5 text-[11px] font-semibold leading-none ${
                            row.status === "Sudah Invoice"
                              ? "bg-success-soft text-success"
                              : "bg-warning-soft text-warning"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className={`${tdClass} text-center`}>
                        <button
                          type="button"
                          onClick={() => openPreview(row)}
                          // Tunggu nomor bon dari server sebelum bisa dibuatkan invoice.
                          disabled={!row.number}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:cursor-wait disabled:opacity-50"
                        >
                          <FileText className="size-3.5" />
                          {row.status === "Siap Invoice" && can("invoice", "input")
                            ? "Invoice"
                            : "Preview"}
                        </button>
                        {isAdmin && row.tradeCredit === undefined && row.status === "Sudah Invoice" && row.financeAmount === undefined && row.total > 0 && (
                          <button type="button" onClick={() => postFinance(row)} disabled={busy}
                            className="ml-2 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold hover:bg-muted/60 disabled:opacity-50">
                            Kirim ke Finance Store
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={invoices.length} onPageChange={setPage} />
        </div>
      </div>

      {selected && (
        <div
          onMouseDown={(event) => closeOnBackdrop(closePreview)(event)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
        >
          <div id="bon-print" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-8 text-black shadow-2xl">
            <div className="mb-6 flex items-start justify-between">
              <Image
                src={tenant.logo || "/logo.png"}
                alt={`Logo ${tenant.name}`}
                width={120}
                height={40}
                className="h-10 w-auto object-contain"
              />
              <button
                type="button"
                onClick={closePreview}
                className="text-black/50 hover:text-black print:hidden"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="flex items-start justify-between border-b border-black/10 pb-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-black/50">
                  Nomor Bon
                </p>
                <p className="font-mono text-xl font-bold">
                  INV-{selected.number}
                </p>
              </div>
              <div className="text-right text-sm">
                <p className="font-semibold">{selected.store}</p>
                <p className="text-black/60">{selected.date}</p>
                <p className="text-black/60">{selected.customer}</p>
              </div>
            </div>

            <div className="mt-5 space-y-2 border-b border-black/10 pb-4 text-sm">
              {selected.items.map((item, index) => (
                <div
                  key={`${item.productId}-${index}`}
                  className="flex justify-between"
                >
                  <span>
                    {item.name} x{item.qty}
                  </span>
                  <span className="font-mono">
                    {rupiah.format(item.qty * item.price)}
                  </span>
                </div>
              ))}
              {!!selected.tradeCredit && (
                <div className="flex justify-between">
                  <span>Potongan tukar tambah ({selected.usedName || "barang bekas"})</span>
                  <span className="font-mono">{rupiah.format(-selected.tradeCredit)}</span>
                </div>
              )}
            </div>

            <div className="mt-5 border-t border-black/10 pt-4">
              <div className="flex justify-between text-base font-bold">
                <span>{selected.total < 0 ? "Toko membayar pelanggan" : "Grand Total"}</span>
                <span className="font-mono">{rupiah.format(Math.abs(selected.total))}</span>
              </div>
            </div>

            <div className="mt-10 flex items-end justify-between text-xs">
              <p className="text-black/50">Hormat kami</p>
              <div className="text-center">
                <div className="h-12" />
                <p className="border-t border-black/30 pt-1 font-semibold">
                  Nama Kepala Toko
                </p>
                <p className="text-black/60">{selected.date}</p>
              </div>
            </div>

            {error && <p role="alert" className="mt-4 text-sm text-red-600 print:hidden">{error}</p>}

            <div className="mt-6 flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl border border-black/20 px-4 py-2 text-sm font-semibold"
              >
                <Printer className="size-4" />
                Print
              </button>
              {selected.status === "Siap Invoice" && can("invoice", "input") && (
                <button
                  type="button"
                  onClick={issueInvoice}
                  disabled={busy}
                  className="rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Issue Invoice
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
