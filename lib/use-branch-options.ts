"use client";

import { useMemo } from "react";
import { useData } from "./context/data-context";
import { tenantFromStore } from "./tenant";
import { useClientMounted } from "./use-client-mounted";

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