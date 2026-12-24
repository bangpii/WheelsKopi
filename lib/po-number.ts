import { isApiMode } from "@/lib/api";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";

/**
 * Counter Nomor Bon. Disimpan terpisah dari data PO supaya nomor yang sudah
 * pernah dipakai tidak dipakai ulang walaupun PO terakhir dihapus.
 */
export const PO_COUNTER_KEY = "wheelskopi_v6_po_counter";

const BON_DIGITS = 3;

/** Mode API: penghitung hanya di memori; sumber nomor tetap data PO di database. */
let sessionCounter = 0;

function readCounter(): number {
  if (isApiMode()) return sessionCounter;

  try {
    const value = Number(window.localStorage.getItem(PO_COUNTER_KEY));

    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/** Urutan tertinggi dari Nomor Bon numerik yang sudah ada (001, 002, ...). */
function highestExistingSequence(orders: PurchaseOrderDetail[]): number {
  let highest = 0;

  for (const order of orders) {
    const bon = order.nomorBon.trim();

    if (!/^\d+$/.test(bon)) continue;

    const value = Number(bon);

    if (Number.isSafeInteger(value) && value > highest) highest = value;
  }

  return highest;
}

export function formatBonNumber(sequence: number): string {
  return String(sequence).padStart(BON_DIGITS, "0");
}

/** Urutan Nomor Bon berikutnya (belum disimpan). */
export function nextBonSequence(orders: PurchaseOrderDetail[]): number {
  // Belum ada PO sama sekali: mulai lagi dari 001 (tidak ada nomor yang bisa bentrok).
  if (orders.length === 0) return 1;

  return Math.max(readCounter(), highestExistingSequence(orders)) + 1;
}

/** Tandai urutan ini sudah terpakai; panggil setelah PO baru disimpan. */
export function commitBonSequence(sequence: number): void {
  if (isApiMode()) {
    sessionCounter = sequence;

    return;
  }

  try {
    window.localStorage.setItem(PO_COUNTER_KEY, String(sequence));
  } catch {
    // Storage diblokir; urutan tetap aman karena dihitung ulang dari data PO.
  }
}