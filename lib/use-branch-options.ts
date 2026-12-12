"use client";

import { useMemo } from "react";
import { useData } from "./context/data-context";
import { tenantFromStore } from "./tenant";

/** Nama cabang untuk filter transaksi, tanpa toko pusat. */
export function useBranchOptions(): string[] {
  const { stores } = useData();

  return useMemo(
    () =>
      Array.from(
        new Set(
          stores
            .filter((store) => tenantFromStore(store).kind !== "pusat")
            .map((store) => store.storeName.trim())
            .filter(Boolean),
        ),
      ),
    [stores],
  );
}
