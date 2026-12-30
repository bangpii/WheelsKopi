// Ketentuan supplier (diskon & tenor) dan pembayaran PO (cicil / lunas).
// File ini TIDAK menyentuh rumus harga, stok, UP, maupun alur ke Distribusi:
// ia hanya membaca nilai PO dan mencatat pembayaran.
import type { SupplierKind, SupplierRecord, SupplierTerm, SupplierTerms } from "./master-data";
import type { PurchaseOrderDetail } from "./purchase-data";
import { parseDisplayDate } from "./display-date";
import { poSub } from "./po-sub";

export const SUPPLIER_KINDS: SupplierKind[] = ["Ban", "Velg", "Non Velg"];
export const PAYMENT_METHODS = ["Cash", "Transfer"] as const;

export interface PurchasePayment {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  amount: number;
  method: string;
  note?: string;
  /** Dari mana pelunasan otomatis dibuat. Kosong = diinput manual (cicil / bayar lunas). */
  source?: "po" | "receipt" | "lama";
}

export const emptyTerm: SupplierTerm = { discount: 0, discountCase: 0, discTypeCash: 0, sswDisc: 0, tenorBulan: 0, tenorUnit: "bulan" };

const sameName = (a?: string, b?: string) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export function findSupplier(suppliers: SupplierRecord[], name: string): SupplierRecord | undefined {
  return name.trim() ? suppliers.find((item) => sameName(item.name, name)) : undefined;
}

export function supplierKinds(supplier: SupplierRecord | undefined): SupplierKind[] {
  return SUPPLIER_KINDS.filter((kind) => supplier?.terms?.[kind]);
}

/** Jenis supplier untuk kategori PO. Sorted tidak punya ketentuan supplier. */
export function kindOf(category: string, sub: string | undefined): SupplierKind | undefined {
  if (category === "Ban") return "Ban";
  if (category !== "Others" || !sub?.trim()) return undefined;
  return sameName(sub, "Velg") ? "Velg" : "Non Velg";
}

export function termFor(terms: SupplierTerms | undefined, kind: SupplierKind | undefined): SupplierTerm | undefined {
  return kind ? terms?.[kind] : undefined;
}

type ProductList = Parameters<typeof poSub>[0];

export function orderKind(products: ProductList, order: PurchaseOrderDetail): SupplierKind | "Sorted" {
  if (order.category === "Sorted") return "Sorted";
  return kindOf(order.category, poSub(products, order)) ?? "Non Velg";
}

/** Order milik supplier: lewat id (tahan ganti nama), data lama lewat nama. */
export function ordersOfSupplier(orders: PurchaseOrderDetail[], supplier: SupplierRecord): PurchaseOrderDetail[] {
  return orders.filter((order) =>
    order.supplierId === supplier.id || sameName(order.supplier, supplier.name),
  );
}

/** Tagihan barang ke supplier (setelah diskon, di luar ongkir). */
export function orderTotal(order: PurchaseOrderDetail): number {
  if (order.category === "Others") {
    const afterSsw = order.sswApplied ? order.rawsPriceAfterDiskon : undefined;
    return Math.round(afterSsw ?? (order.rawPrice || order.totalDPrice || order.totalPrice || 0));
  }
  return Math.round(order.totalDPrice || (order.rawPrice || order.standarPrice || 0) * (order.qty || 0));
}

export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d || months <= 0) return "";
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d || days <= 0) return "";
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Tenggat (YYYY-MM-DD). SSW: Arrival Date + tenor, selain itu Tanggal Bon + tenor. */
export function orderDueDate(order: PurchaseOrderDetail): string {
  const tenor = order.tenorBulan ?? 0;
  if (tenor <= 0) return "";
  const base = parseDisplayDate(order.isSSW ? order.arrivalDate : order.date);
  const unit = order.tenorUnit === "minggu" ? "minggu" : "bulan";
  return unit === "minggu" ? addDays(base, tenor * 7) : addMonths(base, tenor);
}

/**
 * Riwayat pembayaran PO. PO lama belum punya daftar pembayaran: bila sudah
 * ditandai lunas / punya Payment Date, dianggap satu pelunasan penuh.
 */
export function orderPayments(order: PurchaseOrderDetail): PurchasePayment[] {
  if (order.payments) return order.payments;

  const paidOn = parseDisplayDate(order.paymentDate);
  if (!paidOn && order.lunas !== "Lunas" && order.paymentStatus !== "Lunas") return [];

  return [{
    id: `lama-${order.id}`,
    date: paidOn || parseDisplayDate(order.date),
    amount: orderTotal(order),
    method: order.paymentTipe || "-",
    note: "Pelunasan dari data lama",
    source: "lama",
  }];
}

export type BillStatus = "Lunas" | "Cicil" | "Belum Lunas" | "Telat Bayar";

export interface BillSummary {
  total: number;
  paid: number;
  remaining: number;
  due: string;
  status: BillStatus;
  /** Sudah lunas, tetapi pembayaran terakhir melewati tenggat. */
  paidLate: boolean;
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function billSummary(order: PurchaseOrderDetail, today = todayIso()): BillSummary {
  const total = orderTotal(order);
  const payments = orderPayments(order);
  const paid = payments.reduce((sum, item) => sum + item.amount, 0);
  const remaining = Math.max(total - paid, 0);
  const due = orderDueDate(order);
  const settled = remaining === 0 && payments.length > 0;
  const lastPaid = payments.reduce((last, item) => (item.date > last ? item.date : last), "");

  return {
    total,
    paid,
    remaining,
    due,
    paidLate: settled && Boolean(due) && lastPaid > due,
    status: settled ? "Lunas" : due && today > due ? "Telat Bayar" : paid > 0 ? "Cicil" : "Belum Lunas",
  };
}

export const BILL_BADGE: Record<BillStatus, string> = {
  Lunas: "bg-success-soft text-success",
  Cicil: "bg-warning-soft text-warning",
  "Belum Lunas": "bg-muted text-muted-foreground",
  "Telat Bayar": "bg-danger-soft text-danger",
};

const displayDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });

/** Simpan daftar pembayaran sekaligus menyelaraskan kolom status bayar PO. */
export function withPayments(order: PurchaseOrderDetail, payments: PurchasePayment[]): PurchaseOrderDetail {
  const next = { ...order, payments };
  const { status, due, paidLate } = billSummary(next);
  const lastPaid = payments.reduce((last, item) => (item.date > last ? item.date : last), "");

  return {
    ...next,
    lunas: status === "Lunas" ? "Lunas" : "Tidak Lunas",
    paymentStatus: status === "Telat Bayar" || paidLate ? "Telat Bayar" : status === "Lunas" ? "Lunas" : "Belum Lunas",
    paymentDate: status === "Lunas" && lastPaid ? displayDate(lastPaid) : "-",
    dueDate: due ? displayDate(due) : "",
  };
}

export function newPayment(input: Omit<PurchasePayment, "id">): PurchasePayment {
  return { ...input, id: `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` };
}

/**
 * Menambah (lunas) atau membatalkan pelunasan otomatis dari form PO / Receipt.
 * Cicilan yang diinput manual tidak pernah dihapus dari sini.
 */
export function autoSettle(
  order: PurchaseOrderDetail,
  payments: PurchasePayment[],
  source: "po" | "receipt",
  settle: boolean,
  date: string,
): PurchasePayment[] {
  const kept = payments.filter((item) => item.source !== source);
  if (!settle) return kept.filter((item) => item.source !== "lama");

  const remaining = orderTotal(order) - kept.reduce((sum, item) => sum + item.amount, 0);
  if (remaining <= 0) return kept;

  return [...kept, newPayment({
    date,
    amount: remaining,
    method: order.paymentTipe || "-",
    note: source === "po" ? "Payment Date di form PO" : "Tandai Lunas di Receipt PO",
    source,
  })];
}
