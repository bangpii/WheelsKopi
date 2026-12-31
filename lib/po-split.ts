// Barang datang sebagian: PO dibagi dua. Bagian yang datang tetap di PO lama,
// sisanya menjadi PO baru yang menunggu. Rumus harga tidak berubah; yang dibagi
// hanya angka total yang memang mengikuti jumlah barang.
import type { PurchaseOrderDetail } from "./purchase-data";
import { orderPayments, orderTotal, withPayments, type PurchasePayment } from "./supplier-billing";

/** Kolom berisi total (bukan harga satuan) pada PO kategori Others. */
const OTHERS_TOTALS = ["totalDPrice", "totalPrice", "rawPrice", "rawPriceAfterDisc", "rawsPriceAfterDiskon", "rawCase"] as const;

/**
 * Pembayaran tetap di PO lama sampai tagihannya terpenuhi; kelebihannya (sudah
 * bayar di muka) pindah ke PO sisa. Jumlah uang dan tanggalnya tidak berubah.
 */
function splitPayments(payments: PurchasePayment[], limit: number) {
  const kept: PurchasePayment[] = [];
  const moved: PurchasePayment[] = [];
  let room = limit;
  for (const payment of payments) {
    const amount = Math.max(0, Math.min(payment.amount, room));
    room -= amount;
    if (amount === payment.amount) kept.push(payment);
    else {
      if (amount > 0) kept.push({ ...payment, amount });
      moved.push({ ...payment, id: `${payment.id}-sisa`, amount: payment.amount - amount });
    }
  }
  return { kept, moved };
}

export function splitOrder(
  order: PurchaseOrderDetail,
  receivedQty: number,
  next: { id: string; nomorBon: string },
): { received: PurchaseOrderDetail; rest: PurchaseOrderDetail } {
  const restQty = order.qty - receivedQty;
  const received: PurchaseOrderDetail = { ...order, qty: receivedQty };
  const rest: PurchaseOrderDetail = {
    ...order,
    id: next.id,
    number: `PO-${next.nomorBon}`,
    nomorBon: next.nomorBon,
    splitFrom: order.number,
    qty: restQty,
    status: "Pending",
    received: false,
    arrivalDate: "-",
    shippingFee: 0,
    shippingFeePercent: 0,
    shipFeePerSet: 0,
    notes: `Sisa dari ${order.number}`,
  };

  const share = (value: number) => Math.round((value * receivedQty) / order.qty);
  for (const key of order.category === "Others" ? OTHERS_TOTALS : (["totalDPrice"] as const)) {
    const total = order[key];
    if (total === undefined) continue;
    received[key] = share(total);
    rest[key] = total - share(total);
  }
  if (order.category === "Others") {
    const raws = rest.rawsPriceAfterDiskon ?? rest.rawPriceAfterDisc ?? rest.rawPrice;
    rest.subTotal = raws;
    rest.modalPerSet = raws / restQty;
    rest.up = (rest.modalToko || 0) - rest.modalPerSet;
  }

  const { kept, moved } = splitPayments(orderPayments(order), orderTotal(received));
  return { received: withPayments(received, kept), rest: withPayments(rest, moved) };
}
