// Uang keluar ke supplier = pembayaran (cicil / lunas) yang dicatat di Menu Supplier.
// PO dan Receipt PO sendiri tidak masuk Daily Spend. Daily Spend dan Finance Store
// membaca sumber yang sama, sehingga tidak terhitung dua kali.
import type { Product } from "./context/data-context";
import { parseDisplayDate } from "./display-date";
import { ledgerFromRecord, ledgerTotals } from "./finance-store";
import type { PurchaseOrderDetail } from "./purchase-data";
import type { PosKey } from "./pos";
import { orderPayments, orderTotal } from "./supplier-billing";
import type { DailySpendItemRecord, FinanceLedgerEntry, FinanceStoreDayRecord } from "./transaction-data";

export const PAYMENT_CATEGORY = "Bayar Supplier";

const isoOf = (date: string) => parseDisplayDate(date) || date;

/**
 * Hanya pembayaran yang diinput di Menu Supplier. Pelunasan otomatis lama
 * (punya `source`: dari form PO, Receipt PO, atau data lama) tidak dihitung.
 */
function supplierPayments(orders: PurchaseOrderDetail[]) {
  return orders.flatMap((po) => {
    let paid = 0;
    return orderPayments(po).flatMap((payment) => {
      paid += payment.amount;
      if (payment.source) return [];
      const kind = paid >= orderTotal(po) ? "Lunas" : "Cicil";
      const description = `${po.number} · ${kind} ke ${po.supplier} (${po.item || po.kodeBarang})`;
      return [{ po, payment, kind, description }];
    });
  });
}

function posOfOrder(po: PurchaseOrderDetail, products: Product[]): PosKey {
  if (po.category === "Ban") return "ban";
  if (po.category === "Sorted") return "sorted";
  const sub = products.find((p) => p.id === po.productId)?.subKategori || po.subKategori || po.item;
  return sub?.trim().toLowerCase() === "velg" ? "velg" : "nonvelg";
}

/** Baris Daily Spend dari pembayaran supplier (hanya tampilan, tidak disimpan sebagai Daily Spend). */
export function purchaseSpendRows(orders: PurchaseOrderDetail[], products: Product[]): DailySpendItemRecord[] {
  return supplierPayments(orders).map(({ po, payment, kind, description }) => ({
    id: `po-${payment.id}`,
    date: payment.date,
    dateISO: payment.date,
    store: po.deliverTo,
    description,
    category: `${PAYMENT_CATEGORY} (${kind})`,
    pos: posOfOrder(po, products),
    amount: payment.amount,
    spooring: 0,
    salary: 0,
    total: payment.amount,
    status: "Approved",
    createdAt: payment.date,
  }));
}

/** Entri pembayaran supplier untuk satu toko dan tanggal. */
export function purchaseEntries(orders: PurchaseOrderDetail[], store: string, date: string): FinanceLedgerEntry[] {
  return supplierPayments(orders)
    .filter(({ po, payment }) => po.deliverTo === store && payment.date === isoOf(date))
    .map(({ po, payment, description }) => ({
      id: `po-${payment.id}`,
      type: "purchase",
      ref: po.number,
      description,
      amount: payment.amount,
      source: po.supplier,
    }));
}

/** Hari yang belum ditutup memakai angka PO terbaru. Hari Closed tetap seperti saat ditutup. */
export function withPurchaseSpend(records: FinanceStoreDayRecord[], orders: PurchaseOrderDetail[]): FinanceStoreDayRecord[] {
  return records.map((record) => {
    if (record.status === "Closed") return record;
    const ledger = [
      ...ledgerFromRecord(record).filter((entry) => entry.type !== "purchase"),
      ...purchaseEntries(orders, record.store, record.date),
    ];
    return { ...record, ...ledgerTotals(ledger), ledger };
  });
}
