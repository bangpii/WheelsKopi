"use client";

// Hak akses kategori Sorted untuk cabang Koko Wheels & Golden Rims.
// Hanya mengatur siapa yang boleh menulis; rumus harga tidak disentuh.
// Aturan yang sama ditegakkan di server: backend/internal/api/sorted_access.go
import { useCallback } from "react";
import { useFormStores } from "./use-branch-options";
import { useDivision } from "./use-division";

const RULED_STORE = /koko[\s-]*wheels|golden/i;

export function useSortedAccess() {
  const division = useDivision();
  const { storeNames, pickStore } = useFormStores();
  // Website pusat hanya untuk Administrator/Owner, jadi tidak dibatasi.
  const ruled = !pickStore && RULED_STORE.test(storeNames[0] ?? "");

  /** Ubah/naikkan harga/hapus PO & Receipt PO. Penjualan hanya Sorted. */
  const canWrite = useCallback(
    (category: string | undefined) => !ruled || division === "admin" || division === "backoffice" || (division === "penjualan" && category === "Sorted"),
    [ruled, division],
  );

  /** Menambah PO/Receipt PO baru. Backoffice tidak boleh Sorted. */
  const canAdd = useCallback(
    (category: string | undefined) => canWrite(category) && !(ruled && division === "backoffice" && category === "Sorted"),
    [canWrite, ruled, division],
  );

  /** Menambah barang Sorted di Distribusi. */
  const sortedBlocked = ruled && division === "backoffice";

  return { canAdd, canWrite, sortedBlocked };
}
