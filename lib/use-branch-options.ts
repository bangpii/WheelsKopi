"use client";

import { useMemo } from "react";
import { useData } from "./context/data-context";
import { useIsAdministrator } from "./permissions";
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
 * Apakah filter "Semua Cabang" boleh tampil.
 * - Website pusat: selalu tampil (tidak berubah).
 * - Website cabang: disembunyikan, karena cabang tidak boleh mengakses cabang
 *   lain. Pengecualian: Administrator/Owner yang login ke cabang tetap
 *   melihat filter ini.
 * Nilai filter bawaan tetap "All"/"Semua Toko", jadi logika data tidak berubah.
 */
export function useShowBranchFilter(): boolean {
  const tenant = useTenant();
  const isAdministrator = useIsAdministrator();

  return tenant.kind === "pusat" || isAdministrator;
}