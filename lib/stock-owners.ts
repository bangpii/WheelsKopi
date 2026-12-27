"use client";

// Pilihan Stock Owner per cabang: bawaan + tambahan yang dibuat user.
import { useCallback, useEffect, useState } from "react";
import { fetchJson, isApiMode } from "./api";

const LEGACY = ["BCA", "CV.Koko Wheels", "Banpindo"];

const DEFAULTS: Array<[RegExp, string[]]> = [
  [/koko[\s-]*wheels/i, ["BanPindo Ban", "BanPindo Other", "BanPindo-BCA", "BanPindo-CVKoko"]],
  [/golden/i, ["Onliest Other/CV Golden", "Onliest Ban/CV Golden", "Onliest Other", "Onliest Ban"]],
];

export const LEGACY_STOCK_OWNERS: readonly string[] = LEGACY;

const defaultsFor = (store: string) => DEFAULTS.find(([pattern]) => pattern.test(store))?.[1] ?? LEGACY;
const storageKey = (store: string) => `wheelskopi_stock_owners_${store.toLowerCase()}`;
const readLocal = (store: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(storageKey(store)) ?? "[]") as string[];
  } catch {
    return [];
  }
};

export function useStockOwners(store: string) {
  const [custom, setCustom] = useState<{ store: string; names: string[] }>({ store: "", names: [] });
  const [error, setError] = useState("");
  const url = `/api/v1/stock-owners?store=${encodeURIComponent(store)}`;

  const load = useCallback(async () => {
    if (!store) return [];
    if (!isApiMode()) return readLocal(store);
    const res = await fetchJson<{ data?: string[] } | string[]>(url);
    return Array.isArray(res) ? res : (res.data ?? []);
  }, [store, url]);

  useEffect(() => {
    let active = true;
    load()
      .then((names) => { if (active) { setCustom({ store, names }); setError(""); } })
      .catch(() => { if (active) setError("Gagal memuat Stock Owner tambahan."); });
    return () => { active = false; };
  }, [load, store]);

  const extra = custom.store === store ? custom.names : [];
  const defaults = defaultsFor(store);

  const change = async (method: "POST" | "DELETE", name: string) => {
    setError("");
    try {
      if (isApiMode()) {
        await fetchJson("/api/v1/stock-owners", { method, body: JSON.stringify({ store, name }) });
      } else {
        const rest = readLocal(store).filter((item) => item !== name);
        localStorage.setItem(storageKey(store), JSON.stringify(method === "POST" ? [...rest, name] : rest));
      }
      setCustom({ store, names: await load() });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan Stock Owner.");
      return false;
    }
  };

  return {
    options: Array.from(new Set([...defaults, ...extra])),
    custom: extra.filter((name) => !defaults.includes(name)),
    add: (name: string) => change("POST", name),
    remove: (name: string) => change("DELETE", name),
    error,
  };
}
