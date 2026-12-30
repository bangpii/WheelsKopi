"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { FileText, Printer, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { closeOnBackdrop } from "@/lib/modal";
import { rupiah } from "@/lib/dashboard-data";
import { useData } from "@/lib/context/data-context";
import { distribusiPrices } from "@/lib/sellout-lines";
import { useCan } from "@/lib/permissions";
import { useCanSeeHargaAsli } from "@/lib/use-division";
import { useTenant } from "@/lib/use-tenant";
import {
  invoiceFinanceEntries,
  upsertFinanceLedger,
} from "@/lib/integration";
import { type SelloutRecord } from "@/lib/transaction-data";
import { useBranchOptions, useShowBranchFilter, usePusatStores } from "@/lib/use-branch-options";
import { TablePagination, paginateRows } from "@/components/table-pagination";

const PAGE_SIZE = 8;

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

export default function InvoicePage() {
  const {
    sellouts: records,
    setSellouts: setRecords,
    services,
    products,
    setFinanceStores,
  } = useData();

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // Hanya untuk tabel daftar invoice, tidak ikut ke preview / cetakan pelanggan.
  const priceLines = (row: SelloutRecord, key: "hargaAsli" | "hargaJual") =>
    row.items.map((item, index) => {
      const value = item.kind === "jasa" ? 0 : distribusiPrices(productMap.get(item.productId))[key];
      return (
        <div key={`${item.productId}-${index}`}>
          {item.kind === "jasa" ? "Jasa Toko" : value ? rupiah.format(value) : "-"}
        </div>
      );
    });

  const can = useCan();
  const showHargaAsli = useCanSeeHargaAsli();
  const tenant = useTenant();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branchFilter, setBranchFilter] = useState("All");
  const pusat = usePusatStores();
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<SelloutRecord | null>(null);
  const [service, setService] = useState("0");
  const [trade, setTrade] = useState("0");
  const [discount, setDiscount] = useState("0");
  const draftRowId = useRef<string | null>(null);

  const resetAdjustments = () => {
    setService("0");
    setTrade("0");
    setDiscount("0");
  };


  const invoices = useMemo(
    () =>
      records.filter(
        (row) =>
          (row.status === "Siap Invoice" || row.status === "Sudah Invoice") &&
          !pusat.has(row.store) && (branchFilter === "All" || row.store === branchFilter),
      ),
    [records, branchFilter, pusat],
  );

  const { page: currentPage, rows: pagedInvoices } = paginateRows(invoices, page, PAGE_SIZE);

  const openPreview = (row: SelloutRecord) => {
    setSelected(row);

    if (draftRowId.current !== row.id) resetAdjustments();
    draftRowId.current = null;
  };

  const softClosePreview = () => {
    if (selected) draftRowId.current = selected.id;
    setSelected(null);
  };

  const hardClosePreview = () => {
    draftRowId.current = null;
    resetAdjustments();
    setSelected(null);
  };

  const serviceValue = Number(service) || 0;
  const tradeValue = Number(trade) || 0;
  const discountValue = Number(discount) || 0;

  const subtotal = selected
    ? selected.total + serviceValue - tradeValue
    : 0;

  const grandTotal = Math.max(0, subtotal - discountValue);

  const issueInvoice = () => {
    if (!selected) return;

    const next = records.map((row) =>
      row.id === selected.id
        ? { ...row, status: "Sudah Invoice" as const }
        : row,
    );

    setRecords(next);
    setFinanceStores((current) =>
      upsertFinanceLedger(current, {
        store: selected.store,
        date: selected.date,
        entries: invoiceFinanceEntries(selected, grandTotal),
      }),
    );
    draftRowId.current = null;
    resetAdjustments();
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
            Setiap sellout yang disimpan masuk ke sini. Klik tombol Invoice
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
                      Belum ada invoice. Buat sellout terlebih dahulu.
                    </td>
                  </tr>
                ) : (
                  pagedInvoices.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className={`${tdClass} font-mono font-semibold`}>
                        INV-{row.number}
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
                        {priceLines(row, "hargaJual")}
                      </td>
                      <td
                        className={`${tdClass} text-right font-mono font-semibold tabular-nums`}
                      >
                        {rupiah.format(row.total)}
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
          onMouseDown={(event) => closeOnBackdrop(softClosePreview)(event)}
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
                onClick={hardClosePreview}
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
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-black/60">Jasa</span>
                <select
                  value={service}
                  onChange={(event) => setService(event.target.value)}
                  className={fieldClass}
                >
                  <option value="0">Tanpa jasa</option>
                  {services.map((item) => (
                    <option key={item.id} value={String(item.serviceValue)}>
                      {item.name} - {rupiah.format(item.serviceValue)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-black/60">
                  Barang TT / Trade
                </span>
                <input
                  type="number"
                  min={0}
                  value={trade}
                  onChange={(event) => setTrade(event.target.value)}
                  className={fieldClass}
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-black/60">Discount</span>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(event) => setDiscount(event.target.value)}
                  className={fieldClass}
                />
              </label>
            </div>

            <div className="mt-5 space-y-1 border-t border-black/10 pt-4 text-sm">
              {[
                { label: "Jasa", value: serviceValue },
                { label: "Barang TT / Trade", value: -tradeValue },
              ].map((line) =>
                line.value !== 0 ? (
                  <div key={line.label} className="hidden justify-between print:flex">
                    <span>{line.label}</span>
                    <span className="font-mono">{rupiah.format(line.value)}</span>
                  </div>
                ) : null,
              )}
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono">{rupiah.format(subtotal)}</span>
              </div>
              {discountValue !== 0 && (
                <div className="hidden justify-between print:flex">
                  <span>Discount</span>
                  <span className="font-mono">{rupiah.format(-discountValue)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold">
                <span>Grand Total</span>
                <span className="font-mono">{rupiah.format(grandTotal)}</span>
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
                  className="rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white"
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
