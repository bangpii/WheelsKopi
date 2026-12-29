// Pembagian 4 pos. Hanya untuk filter dan laporan: kategori tersimpan tetap Ban/Others/Sorted.
import { useCallback, useEffect, useState } from "react";
import { fetchJson, isApiMode } from "./api";
import type { DistribusiItem } from "./distribusi-data";
import { isVelgProduct, SALES_ACCOUNTS, type SalesAccount } from "./sales-account";

export interface PosSetting { store: string; brand: string; accountMain: string; accountVelg: string }

let cache: Record<string, PosSetting> = {};
const keyOf = (store: string) => store.trim().toLowerCase();

/** Panggil di komponen yang memakai posLabel/accountLabel agar ikut render ulang. */
export function usePosSettings() {
  const [settings, setSettings] = useState(cache);
  const reload = useCallback(async () => {
    if (!isApiMode()) return;
    const res = await fetchJson<{ data: PosSetting[] }>("/api/v1/store-pos");
    cache = Object.fromEntries(res.data.map((row) => [row.store, row]));
    setSettings(cache);
  }, []);
  useEffect(() => { reload().catch(() => {}); }, [reload]);
  return { settings, reload };
}

export const brandOf = (store: string) => cache[keyOf(store)]?.brand ?? "";

/** Hanya nama tampilan; kunci akun untuk hitungan tidak berubah. */
export function accountLabel(account: SalesAccount, store = ""): string {
  const row = cache[keyOf(store)];
  if (account === SALES_ACCOUNTS[0]) return row?.accountMain || account;
  if (account === SALES_ACCOUNTS[1]) return row?.accountVelg || account;
  return account;
}

/** Akun dengan nama rekening sama di toko ini digabung jadi satu. */
export function accountGroups(store = ""): { label: string; accounts: SalesAccount[] }[] {
  const groups = new Map<string, { label: string; accounts: SalesAccount[] }>();
  for (const account of SALES_ACCOUNTS) {
    const label = accountLabel(account, store);
    const key = label.trim().toLowerCase();
    const group = groups.get(key) ?? { label, accounts: [] };
    group.accounts.push(account);
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

export const POS_KEYS = ["ban", "velg", "nonvelg", "sorted"] as const;
export type PosKey = (typeof POS_KEYS)[number];

const NAMES: Record<PosKey, string> = { ban: "Ban", velg: "Other Velg", nonvelg: "Other Non Velg", sorted: "Sorted" };

export function posLabel(key: PosKey, store = ""): string {
  const brand = brandOf(store);
  return key !== "sorted" && brand ? `${brand} ${NAMES[key]}` : NAMES[key];
}

/** Urutannya sama dengan accountOf, jadi pembagian uang tidak berubah. */
export function posOf(product: DistribusiItem | undefined, kind?: string): PosKey {
  if (kind === "jasa") return "sorted";
  if (isVelgProduct(product)) return "velg";
  if (product?.kategori === "Sorted") return "sorted";
  return product?.kategori === "Ban" ? "ban" : "nonvelg";
}
