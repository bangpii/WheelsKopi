"use client";

// Pilihan Stock Owner per cabang: bawaan + tambahan yang dibuat user.
import { useCallback, useEffect, useState } from "react";
import { fetchJson, isApiMode } from "./api";
import { brandOf, usePosSettings } from "./pos";

const LEGACY = ["BCA", "CV.Koko Wheels", "Banpindo"];

export const LEGACY_STOCK_OWNERS: readonly string[] = LEGACY;

const defaultsFor = (brand: string) =>
  brand ? [`${brand} Ban`, `${brand} Other Velg`, `${brand} Other Non Velg`, "Sorted"] : LEGACY;
const storageKey = (store: string) => `wheelskopi_stock_owners_${store.toLowerCase()}`;
const hiddenKey = (store: string) => `hidden_${store}`;
const readLocal = (store: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(storageKey(store)) ?? "[]") as string[];
  } catch {
    return [];
  }
};

export function useStockOwners(store: string) {
  const [custom, setCustom] = useState<{ store: string; names: string[]; hidden: string[] }>({ store: "", names: [], hidden: [] });
  const [error, setError] = useState("");
  const url = `/api/v1/stock-owners?store=${encodeURIComponent(store)}`;

  const load = useCallback(async () => {
    if (!store) return { names: [], hidden: [] };
    if (!isApiMode()) return { names: readLocal(store), hidden: readLocal(hiddenKey(store)) };
    const res = await fetchJson<{ data?: string[]; hidden?: string[] }>(url);
    return { names: res.data ?? [], hidden: res.hidden ?? [] };
  }, [store, url]);

  // revision berubah saat ada perubahan realtime, daftar ikut dimuat ulang.
  const { revision } = usePosSettings();

  useEffect(() => {
    let active = true;
    load()
      .then((result) => { if (active) { setCustom({ store, ...result }); setError(""); } })
      .catch(() => { if (active) setError("Gagal memuat Stock Owner tambahan."); });
    return () => { active = false; };
  }, [load, store, revision]);

  const extra = custom.store === store ? custom.names : [];
  const hidden = (custom.store === store ? custom.hidden : []).map((name) => name.toLowerCase());
  const brand = brandOf(store);
  const defaults = defaultsFor(brand);

  const change = async (method: "POST" | "DELETE", name: string) => {
    // Pilihan bawaan tidak bisa dihapus dari database, jadi disembunyikan.
    const hide = method === "DELETE" && defaults.includes(name);
    setError("");
    try {
      if (isApiMode()) {
        await fetchJson("/api/v1/stock-owners", { method, body: JSON.stringify({ store, name, hide }) });
      } else {
        const rest = readLocal(store).filter((item) => item !== name);
        localStorage.setItem(storageKey(store), JSON.stringify(method === "POST" ? [...rest, name] : rest));
        const off = readLocal(hiddenKey(store)).filter((item) => item !== name);
        localStorage.setItem(storageKey(hiddenKey(store)), JSON.stringify(hide ? [...off, name] : off));
      }
      setCustom({ store, ...(await load()) });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan Stock Owner.");
      return false;
    }
  };

  return {
    // Nama stock owner sudah diatur: pilihan PO otomatis, tanpa daftar manual.
    auto: !!brand,
    options: brand ? defaults : Array.from(new Set([...defaults, ...extra])).filter((name) => !hidden.includes(name.toLowerCase())),
    custom: extra.filter((name) => !defaults.includes(name)),
    defaults: defaults.filter((name) => !hidden.includes(name.toLowerCase())),
    add: (name: string) => change("POST", name),
    remove: (name: string) => change("DELETE", name),
    error,
  };
}
