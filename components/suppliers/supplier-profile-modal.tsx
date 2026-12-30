"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Building2, ChevronDown, CreditCard, ShoppingBag, Tags, Trash2, User, X } from "lucide-react";
import { useData } from "@/lib/context/data-context";
import type { SupplierRecord, SupplierTerms } from "@/lib/master-data";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";
import { closeOnBackdrop } from "@/lib/modal";
import { rupiah } from "@/lib/dashboard-data";
import { parseDisplayDate } from "@/lib/display-date";
import { useCan } from "@/lib/permissions";
import { useCategoryAccess } from "@/lib/role-limits";
import { upsertFinanceLedger } from "@/lib/integration";
import { purchaseEntries } from "@/lib/purchase-spend";
import {
  BILL_BADGE,
  billSummary,
  newPayment,
  orderKind,
  orderPayments,
  ordersOfSupplier,
  PAYMENT_METHODS,
  SUPPLIER_KINDS,
  supplierKinds,
  todayIso,
  withPayments,
} from "@/lib/supplier-billing";
import { SupplierTermsFields, termFields } from "./terms-fields";

type Tab = "profil" | "bayar" | "order";

const money = (value: number) => rupiah.format(value);
const showDate = (value: string) => {
  const iso = parseDisplayDate(value);
  return iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "-";
};
const thClass = "whitespace-nowrap px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";
const tdClass = "whitespace-nowrap px-3 py-2.5 text-xs";

function Badge({ status }: { status: keyof typeof BILL_BADGE }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${BILL_BADGE[status]}`}>{status}</span>;
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-background/60 px-4 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`font-display mt-1 break-words text-lg font-semibold tabular-nums ${tone ?? ""}`}>{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-border bg-background/50 px-4 py-10 text-center text-sm text-muted-foreground">{children}</p>;
}

function PaymentPanel({ order, editable }: { order: PurchaseOrderDetail; editable: boolean }) {
  const { setPurchaseOrders, financeStores, setFinanceStores } = useData();
  const bill = billSummary(order);
  const payments = orderPayments(order);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayIso());
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const value = Number(amount.replace(/\D/g, "")) || 0;

  const save = (next: ReturnType<typeof orderPayments>) =>
    setPurchaseOrders((current) => current.map((item) => (item.id === order.id ? withPayments(item, next) : item)));

  // Pembayaran mengubah Finance Store pada tanggalnya, jadi hari yang Closed dikunci.
  const dayOf = (day: string) =>
    financeStores.find((row) => row.store === order.deliverTo && parseDisplayDate(row.date) === day);

  const pay = (paidAmount: number) => {
    if (paidAmount <= 0) { setError("Isi nominal pembayaran."); return; }
    if (paidAmount - bill.remaining > 0.01) {
      const ok = window.confirm(`Nominal ${money(paidAmount)} melebihi sisa tagihan ${money(bill.remaining)}. Catat tetap sebagai kelebihan bayar?`);
      if (!ok) return;
    }
    if (!date) { setError("Isi tanggal pembayaran."); return; }
    if (dayOf(date)?.status === "Closed") { setError("Finance Store tanggal ini sudah ditutup."); return; }
    const payment = newPayment({ date, amount: paidAmount, method, note: note.trim() || undefined });
    const next = [...payments, payment];
    save(next);
    // Belum ada baris Finance Store di tanggal itu: buat supaya pengeluarannya tampil.
    if (!dayOf(date)) {
      const entries = purchaseEntries([withPayments(order, next)], order.deliverTo, date);
      setFinanceStores((current) => upsertFinanceLedger(current, { store: order.deliverTo, date, entries }));
    }
    setAmount("");
    setNote("");
    setError("");
  };

  return (
    <div className="space-y-3 bg-muted/30 p-4">
      {payments.length === 0 ? (
        <p className="text-xs text-muted-foreground">Belum ada pembayaran untuk PO ini.</p>
      ) : (
        <ol className="space-y-1.5">
          {payments.map((payment, index) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card px-3 py-2 text-xs">
              <span className="font-semibold text-muted-foreground">#{index + 1}</span>
              <span>{showDate(payment.date)}</span>
              <span className="font-semibold tabular-nums">{money(payment.amount)}</span>
              <span className="rounded-md bg-muted px-1.5 py-0.5">{payment.method}</span>
              {payment.note && <span className="min-w-0 break-words text-muted-foreground">{payment.note}</span>}
              {editable && (
                <button
                  type="button"
                  className="ml-auto rounded-md p-1 text-muted-foreground hover:text-danger"
                  title="Hapus pembayaran"
                  onClick={() => {
                    if (!payment.source && dayOf(payment.date)?.status === "Closed") { setError("Finance Store tanggal pembayaran ini sudah ditutup."); return; }
                    if (window.confirm(`Hapus pembayaran ${money(payment.amount)}?`)) save(payments.filter((item) => item.id !== payment.id));
                  }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}

      {editable && bill.remaining > 0 && (
        <form
          className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto_1fr_auto_auto]"
          onSubmit={(event) => { event.preventDefault(); pay(value); }}
        >
          <input inputMode="numeric" aria-label="Nominal cicilan" className="field-input" placeholder="Nominal cicilan" value={value ? value.toLocaleString("id-ID") : ""} onChange={(event) => setAmount(event.target.value)} />
          <input type="date" aria-label="Tanggal bayar" className="field-input" value={date} onChange={(event) => setDate(event.target.value)} />
          <select aria-label="Metode" className="field-select" value={method} onChange={(event) => setMethod(event.target.value)}>
            {PAYMENT_METHODS.map((item) => <option key={item}>{item}</option>)}
          </select>
          <input aria-label="Catatan" className="field-input" placeholder="Catatan (opsional)" value={note} onChange={(event) => setNote(event.target.value)} />
          <button type="submit" className="rounded-xl border border-primary/30 bg-primary-soft px-4 py-2 text-xs font-semibold text-primary">Cicil</button>
          <button
            type="button"
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
            onClick={() => { if (window.confirm(`Lunasi sisa ${money(bill.remaining)}?`)) pay(bill.remaining); }}
          >
            Bayar Lunas
          </button>
        </form>
      )}
      {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}
      {bill.remaining < 0 && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700">Kelebihan bayar {money(Math.abs(bill.remaining))} (hutang negatif) — cek nominal cicilan.</p>}
    </div>
  );
}

interface Props {
  supplier: SupplierRecord;
  canEdit: boolean;
  onSaveTerms: (terms: SupplierTerms) => void;
  onClose: () => void;
}

export function SupplierProfileModal({ supplier, canEdit, onSaveTerms, onClose }: Props) {
  const { purchaseOrders, products } = useData();
  const can = useCan();
  const access = useCategoryAccess();
  const [tab, setTab] = useState<Tab>("profil");
  const [openId, setOpenId] = useState("");
  const [draft, setDraft] = useState<SupplierTerms | null>(null);

  const orders = ordersOfSupplier(purchaseOrders, supplier)
    .slice()
    .sort((a, b) => parseDisplayDate(b.date).localeCompare(parseDisplayDate(a.date)));
  const bills = orders.map((order) => ({ order, bill: billSummary(order), kind: orderKind(products, order) }));
  const sum = (pick: (item: (typeof bills)[number]) => number) => bills.reduce((total, item) => total + pick(item), 0);
  const late = bills.filter((item) => item.bill.status === "Telat Bayar");
  const terms = supplier.terms ?? {};
  const kinds = supplierKinds(supplier);
  const byKind = [...SUPPLIER_KINDS, "Sorted" as const]
    .map((kind) => {
      const items = bills.filter((item) => item.kind === kind);
      return {
        kind,
        count: items.length,
        qty: items.reduce((total, item) => total + item.order.qty, 0),
        total: items.reduce((total, item) => total + item.bill.total, 0),
      };
    })
    .filter((row) => row.kind !== "Sorted" || row.count > 0);
  const maxCount = Math.max(1, ...byKind.map((row) => row.count));

  const tabs: { id: Tab; label: string; icon: typeof Tags }[] = [
    { id: "profil", label: "Kategori & Diskon", icon: Tags },
    { id: "bayar", label: "Pembayaran", icon: CreditCard },
    { id: "order", label: `Riwayat Order (${orders.length})`, icon: ShoppingBag },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 modal-backdrop" onMouseDown={closeOnBackdrop(onClose)}>
      <div role="dialog" aria-modal="true" aria-label={`Profil ${supplier.name}`} className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl animate-[rise-in_0.3s_ease-out] liquid-glass">
        <header className="flex items-start gap-4 border-b border-border/70 p-5">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
            {supplier.tipe === "Badan Usaha" ? <Building2 className="size-6" /> : <User className="size-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display truncate text-xl font-semibold">{supplier.name}</h2>
            <p className="truncate text-xs text-muted-foreground">
              {[supplier.contactPerson, supplier.primaryPhone, supplier.email].filter(Boolean).join(" · ") || supplier.tipe}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {kinds.map((kind) => <span key={kind} className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[10px] font-semibold text-primary">{kind}</span>)}
              {kinds.length === 0 && <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">Kategori belum diatur</span>}
              {late.length > 0 && <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[10px] font-semibold text-danger">{late.length} PO telat bayar</span>}
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground transition-colors hover:text-danger" aria-label="Tutup">
            <X className="size-5" />
          </button>
        </header>

        <nav className="flex gap-1 overflow-x-auto border-b border-border/70 px-4 py-2">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${tab === item.id ? "bg-accent text-accent-foreground shadow-sm" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`}
            >
              <item.icon className="size-4" /> {item.label}
            </button>
          ))}
        </nav>

        <div className="space-y-4 overflow-y-auto p-5">
          {tab === "profil" && (draft ? (
            <>
              <SupplierTermsFields value={draft} onChange={setDraft} />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setDraft(null)} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Batal</button>
                <button type="button" onClick={() => { onSaveTerms(draft); setDraft(null); }} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Simpan</button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Diskon & tenor di bawah terisi otomatis saat supplier ini dipilih di Purchase Order.</p>
                {canEdit && <button type="button" onClick={() => setDraft(terms)} className="rounded-xl border border-primary/30 bg-primary-soft px-3.5 py-2 text-xs font-semibold text-primary">Atur Kategori & Diskon</button>}
              </div>
              {kinds.length === 0 ? <Empty>Belum ada kategori. Tentukan apakah supplier ini untuk Ban, Velg, atau Non Velg.</Empty> : (
                <div className="grid gap-3 md:grid-cols-3">
                  {kinds.map((kind) => (
                    <div key={kind} className="rounded-2xl border border-border bg-background/60 p-4">
                      <p className="font-display text-sm font-semibold text-primary">{kind}</p>
                      <dl className="mt-3 space-y-2">
                        {termFields(kind).map((field) => (
                          <div key={field.key} className="flex items-center justify-between gap-3 text-xs">
                            <dt className="text-muted-foreground">{field.label}</dt>
                            <dd className="font-semibold tabular-nums">
                              {field.key === "tenorBulan"
                                ? (terms[kind]?.tenorBulan ? `${terms[kind]?.tenorBulan} ${terms[kind]?.tenorUnit === "minggu" ? "minggu" : "bulan"}` : "-")
                                : `${terms[kind]?.[field.key] ?? 0}%`}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </>
          ))}

          {tab === "bayar" && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Total Tagihan" value={money(sum((item) => item.bill.total))} hint="Di luar ongkir" />
                <Stat label="Sudah Dibayar" value={money(sum((item) => item.bill.paid))} tone="text-success" />
                <Stat label="Sisa Tagihan" value={money(sum((item) => item.bill.remaining))} tone="text-warning" />
                <Stat label="Telat Bayar" value={money(late.reduce((total, item) => total + item.bill.remaining, 0))} tone={late.length ? "text-danger" : ""} hint={`${late.length} PO`} />
              </div>
              {bills.length === 0 ? <Empty>Belum ada Purchase Order ke supplier ini.</Empty> : (
                <div className="overflow-x-auto rounded-2xl border border-border bg-background/60">
                  <table className="w-full text-left">
                    <thead className="border-b border-border bg-muted/40">
                      <tr>{["No. PO", "Tenggat", "Tagihan", "Dibayar", "Sisa", "Status", ""].map((label, index) => <th key={index} className={thClass}>{label}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {bills.map(({ order, bill }) => (
                        <Fragment key={order.id}>
                          <tr className={bill.status === "Telat Bayar" ? "bg-danger-soft/60" : ""}>
                            <td className={`${tdClass} font-mono font-semibold`}>{order.number}</td>
                            <td className={tdClass}>{showDate(bill.due)}</td>
                            <td className={`${tdClass} tabular-nums`}>{money(bill.total)}</td>
                            <td className={`${tdClass} tabular-nums`}>{money(bill.paid)}</td>
                            <td className={`${tdClass} font-semibold tabular-nums`}>{money(bill.remaining)}</td>
                            <td className={tdClass}>
                              <Badge status={bill.status} />
                              {bill.paidLate && <span className="ml-1.5 text-[10px] text-danger">dibayar lewat tenggat</span>}
                            </td>
                            <td className={`${tdClass} text-right`}>
                              <button type="button" aria-expanded={openId === order.id} onClick={() => setOpenId(openId === order.id ? "" : order.id)} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold hover:bg-muted">
                                Detail <ChevronDown className={`size-3.5 transition-transform ${openId === order.id ? "rotate-180" : ""}`} />
                              </button>
                            </td>
                          </tr>
                          {openId === order.id && (
                            <tr>
                              <td colSpan={7}>
                                <PaymentPanel order={order} editable={can("purchase-order", "edit") && access.canWrite("purchase-order", order.category)} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === "order" && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {byKind.map((row) => (
                  <div key={row.kind} className="rounded-2xl border border-border bg-background/60 p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold text-muted-foreground">{row.kind}</p>
                      <p className="font-display text-2xl font-semibold tabular-nums">{row.count}<span className="ml-1 text-xs font-normal text-muted-foreground">x order</span></p>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(row.count / maxCount) * 100}%` }} />
                    </div>
                    <p className="mt-2 text-[11px] text-muted-foreground">{row.qty} pcs · {money(row.total)}</p>
                  </div>
                ))}
              </div>
              {bills.length === 0 ? <Empty>Belum pernah order ke supplier ini.</Empty> : (
                <div className="overflow-x-auto rounded-2xl border border-border bg-background/60">
                  <table className="w-full text-left">
                    <thead className="border-b border-border bg-muted/40">
                      <tr>{["Tanggal", "No. PO", "Kategori", "Barang", "Qty", "Total", "Cabang", "Barang Sampai"].map((label) => <th key={label} className={thClass}>{label}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {bills.map(({ order, bill, kind }) => (
                        <tr key={order.id}>
                          <td className={tdClass}>{showDate(order.date)}</td>
                          <td className={`${tdClass} font-mono font-semibold`}>{order.number}</td>
                          <td className={tdClass}>{kind}</td>
                          <td className={`${tdClass} max-w-56 truncate`}>{order.item}</td>
                          <td className={`${tdClass} tabular-nums`}>{order.qty}</td>
                          <td className={`${tdClass} tabular-nums`}>{money(bill.total)}</td>
                          <td className={tdClass}>{order.deliverTo}</td>
                          <td className={tdClass}>{order.received ? "Sudah" : "Belum"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
