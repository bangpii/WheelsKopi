// Pembagian 4 pos. Hanya untuk filter dan laporan: kategori tersimpan tetap Ban/Others/Sorted.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { fetchJson, isApiMode } from "./api";
import type { DistribusiItem } from "./distribusi-data";
import { ACCOUNT_CATEGORY, accountOf, DEFAULT_REKENING, SALES_ACCOUNTS, type SalesAccount } from "./sales-account";

export interface PosSetting { store: string; brand: string; accountBan: string; accountVelg: string; accountNonVelg: string }

// Satu penyimpanan bersama: begitu dimuat ulang, semua komponen ikut berubah.
type Snapshot = { settings: Record<string, PosSetting>; revision: number };

const EMPTY: Snapshot = { settings: {}, revision: 0 };
let snapshot = EMPTY;
const listeners = new Set<() => void>();
let latest = 0;
const keyOf = (store: string) => store.trim().toLowerCase();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/**
 * Ambil ulang nama rekening. `changed` = ada event dari server, sehingga
 * daftar Stock Owner juga perlu dimuat ulang walaupun rekeningnya sama.
 */
export async function reloadPosSettings(changed = false) {
  if (!isApiMode()) return;
  const request = ++latest;
  const res = await fetchJson<{ data: PosSetting[] }>("/api/v1/store-pos");
  // Jawaban lama yang datang belakangan tidak boleh menimpa yang baru.
  if (request !== latest) return;
  const settings = Object.fromEntries(res.data.map((row) => [row.store, row]));
  if (!changed && JSON.stringify(settings) === JSON.stringify(snapshot.settings)) return;
  snapshot = { settings, revision: snapshot.revision + 1 };
  listeners.forEach((listener) => listener());
}

/** Panggil di komponen yang memakai posLabel/accountLabel agar ikut render ulang. */
export function usePosSettings() {
  const { settings, revision } = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  const reload = useCallback(() => reloadPosSettings(true), []);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) reloadPosSettings().catch(() => {}); };
    refresh();
    // Cadangan bila WebSocket putus: saat tab dibuka lagi dan tiap 30 detik.
    const timer = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return { settings, revision, reload };
}

export const brandOf = (store: string) => snapshot.settings[keyOf(store)]?.brand ?? "";

/** Nama rekening tujuan uang untuk satu kategori di satu toko. */
export function rekeningOf(account: SalesAccount, store = ""): string {
  const row = snapshot.settings[keyOf(store)];
  const name = account === "ban" ? row?.accountBan : account === "velg" ? row?.accountVelg : account === "nonvelg" ? row?.accountNonVelg : "";
  return name || DEFAULT_REKENING[account];
}

/** Contoh: "BCA (Ban)". Hanya nama tampilan; hitungan tetap per kategori. */
export function accountLabel(account: SalesAccount, store = ""): string {
  return account === "sorted" ? ACCOUNT_CATEGORY.sorted : `${rekeningOf(account, store)} (${ACCOUNT_CATEGORY[account]})`;
}

export interface AccountGroup { label: string; account: SalesAccount }

/**
 * Daftar "Rekening (Kategori)" dari beberapa toko. Toko dengan rekening sama
 * digabung; toko dengan rekening berbeda tampil terpisah.
 */
export function accountGroups(stores: string[] = []): AccountGroup[] {
  const names = stores.length ? stores : [""];
  return SALES_ACCOUNTS.flatMap((account) =>
    Array.from(new Set(names.map((store) => accountLabel(account, store))), (label) => ({ label, account })),
  );
}

export const POS_KEYS = ["ban", "velg", "nonvelg", "sorted"] as const;
export type PosKey = (typeof POS_KEYS)[number];

const NAMES: Record<PosKey, string> = { ban: "Ban", velg: "Other Velg", nonvelg: "Other Non Velg", sorted: "Sorted" };

export function posLabel(key: PosKey, store = ""): string {
  const brand = brandOf(store);
  return key !== "sorted" && brand ? `${brand} ${NAMES[key]}` : NAMES[key];
}

export const posOf: (product: DistribusiItem | undefined, kind?: string) => PosKey = accountOf;
