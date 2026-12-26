"use client";

import { useSyncExternalStore } from "react";
import { useData } from "@/lib/context/data-context";
import {
  hasFullAccessRole,
  isOwnerRole,
  parseSessionRole,
  readSessionRaw,
  subscribeSession,
} from "@/lib/auth";

export type UserDivision = "admin" | "penjualan" | "backoffice";

/**
 * Harga Asli (modal) disembunyikan dari divisi Penjualan, termasuk Mekanik.
 * Administrator, Owner (pusat maupun cabang), dan Backoffice tetap melihatnya.
 */
export function useCanSeeHargaAsli(): boolean {
  const division = useDivision();
  const raw = useSyncExternalStore(subscribeSession, readSessionRaw, () => null);

  // Selama role belum dimuat, harga tetap tersembunyi.
  if (raw !== null && isOwnerRole(parseSessionRole(raw))) return true;

  return division === "admin" || division === "backoffice";
}

/** Divisi user yang login. null = data role belum dimuat. */
export function useDivision(): UserDivision | null {
  const { rolePermissions } = useData();
  const raw = useSyncExternalStore(subscribeSession, readSessionRaw, () => null);

  if (raw === null) return null;

  const role = parseSessionRole(raw);

  if (hasFullAccessRole(role)) return "admin";

  const entry = rolePermissions.find((item) => item.roleName === role);

  if (!entry) return null;

  // Role Mekanik memakai akses yang sama dengan Penjualan.
  return entry.division === "backoffice" ? "backoffice" : "penjualan";
}
