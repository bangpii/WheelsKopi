"use client";

import { useMemo } from "react";
import { useData } from "./context/data-context";
import { tenantFromStore } from "./tenant";
import { useClientMounted } from "./use-client-mounted";
import { useTenant } from "./use-tenant";

/** Nama cabang untuk filter transaksi, tanpa toko pusat. */
export function useBranchOptions(): string[] {
  const { stores } = useData();
  // Server tidak punya data toko. Render pertama di browser harus sama.
  const mounted = useClientMounted();

  return useMemo(
    () =>
      Array.from(
        new Set(
          (mounted ? stores : [])
            .filter((store) => tenantFromStore(store).kind !== "pusat")
            .map((store) => store.storeName.trim())
            .filter(Boolean),
        ),
      ),
    [mounted, stores],
  );
}

/**
 * Toko Pusat hanya untuk mengelola cabang, tidak ikut transaksi. Berisi nama
 * toko Pusat di website pusat; kosong di website cabang.
 */
export function usePusatStores(): Set<string> {
  const { stores } = useData();
  const mounted = useClientMounted();
  const isPusat = useTenant().kind === "pusat";

  return useMemo(
    () => new Set((mounted && isPusat ? stores : [])
      .filter((store) => tenantFromStore(store).kind === "pusat")
      .map((store) => store.storeName)),
    [mounted, isPusat, stores],
  );
}

/** Filter cabang hanya ada di website pusat. Website cabang hanya melihat datanya sendiri. */
export function useShowBranchFilter(): boolean {
  return useTenant().kind === "pusat";
}

/**
 * Pilihan toko untuk form input. Website pusat: semua cabang (tanpa Pusat). Website cabang:
 * hanya toko sendiri, sehingga pilihan toko disembunyikan (pickStore = false).
 */
export function useFormStores() {
  const { stores, storeNames } = useData();
  const tenant = useTenant();

  return useMemo(() => {
    if (tenant.kind === "pusat") {
      const branches = storeNames.filter(
        (name) => !stores.some((s) => s.storeName === name && tenantFromStore(s).kind === "pusat"),
      );
      return { storeNames: branches, allStoreNames: storeNames, pickStore: true };
    }
    const own =
      stores.find((s) => tenantFromStore(s).id === tenant.id)?.storeName ??
      (storeNames.length === 1 ? storeNames[0] : "");
    return { storeNames: own ? [own] : [], allStoreNames: storeNames, pickStore: false };
  }, [stores, storeNames, tenant]);
}
