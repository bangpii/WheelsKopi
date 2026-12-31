// Cara bayar per barang: TF (debit) atau Cash (kredit). Satu bon boleh campuran.
// Rekening akun (Ban, Velg, dst.) tidak berubah; ini hanya penanda cara bayarnya.
import type { SelloutItem, SelloutRecord } from "./transaction-data";

export type PayKind = "debit" | "kredit";

export function paymentKindFor(methodName: string): PayKind {
  const v = methodName.trim().toLowerCase();
  // "Kartu Kredit" bukan uang tunai, jadi tetap masuk non-cash.
  if (v.includes("cash") || v.includes("tunai") || v === "kredit" || v.startsWith("cod")) return "kredit";
  return "debit";
}

/** Data lama belum punya cara bayar per barang: ikut cara bayar bon. */
export function itemPayKind(item: SelloutItem, bonKind?: SelloutRecord["paymentKind"]): PayKind | undefined {
  if (item.paymentKind) return item.paymentKind;
  if (bonKind === "debit" || bonKind === "tf") return "debit";
  if (bonKind === "kredit" || bonKind === "cash") return "kredit";
  return undefined;
}

export function paymentSummary(items: SelloutItem[]) {
  let debit = 0;
  let kredit = 0;
  for (const item of items) {
    if (item.paymentKind === "kredit") kredit += item.qty * item.price;
    else debit += item.qty * item.price;
  }
  const kinds = new Set(items.map((item) => item.paymentKind ?? "debit"));
  const names = new Set(items.map((item) => item.paymentMethod ?? ""));
  const kind: PayKind | "campur" = kinds.size > 1 ? "campur" : kinds.has("kredit") ? "kredit" : "debit";
  const fallback = kind === "campur" ? "TF + Cash" : kind === "kredit" ? "Cash" : "Transfer";
  const method = kind !== "campur" && names.size === 1 ? [...names][0] || fallback : fallback;
  return { debit, kredit, kind, method };
}

export function payLabel(kind?: SelloutRecord["paymentKind"]): string {
  if (kind === "campur") return "TF + Cash";
  return kind === "kredit" || kind === "cash" ? "Cash" : "TF";
}
