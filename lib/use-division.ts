"use client";

import { useSyncExternalStore } from "react";
import { useData } from "@/lib/context/data-context";
import {
  hasFullAccessRole,
  parseSessionRole,
  readSessionRaw,
  subscribeSession,
} from "@/lib/auth";

export type UserDivision = "admin" | "penjualan" | "backoffice";

/** Divisi user yang login. null = data role belum dimuat. */
export function useDivision(): UserDivision | null {
  const { rolePermissions } = useData();
  const raw = useSyncExternalStore(subscribeSession, readSessionRaw, () => null);

  if (raw === null) return null;

  const role = parseSessionRole(raw);

  if (hasFullAccessRole(role)) return "admin";

  const entry = rolePermissions.find((item) => item.roleName === role);

  return entry ? (entry.division ?? "penjualan") : null;
}
