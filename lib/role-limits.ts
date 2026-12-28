"use client";

// Batasan per role yang diatur dari Utility:
//   1. Kategori (Ban / Others / Sorted) yang boleh dikelola di Menu Distribusi,
//      Purchase Order, dan Receipt PO.
//   2. Angka Finance Store yang disembunyikan.
// Disimpan sebagai key izin role biasa, jadi ikut sinkron realtime & ke cabang.
// Hanya mengatur siapa boleh apa; rumus tidak disentuh.
// Aturan kategori juga ditegakkan di server: backend/internal/api/sorted_access.go
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useData } from "./context/data-context";
import { useFormStores } from "./use-branch-options";
import { useDivision } from "./use-division";
import { hasFullAccessRole, isOwnerRole, parseSessionRole, readSessionRaw, subscribeSession } from "./auth";
import type { RoleDivision } from "./master-data";
import type { FinanceLedgerType } from "./transaction-data";

export const LIMIT_CATEGORIES = ["Ban", "Others", "Sorted"] as const;
export type LimitCategory = (typeof LIMIT_CATEGORIES)[number];
export const LIMIT_MODULES = ["distribusi", "purchase-order", "receipt"] as const;
export type LimitModule = (typeof LIMIT_MODULES)[number];

/** Penanda: kategori role ini sudah diatur sendiri di Utility. */
export const CATEGORY_CUSTOM_KEY = "kategori_diatur";
export const categoryKey = (module: LimitModule, category: LimitCategory) => `${module}-${category.toLowerCase()}_kelola`;
export const isCategoryKey = (key: string) => key === CATEGORY_CUSTOM_KEY || key.endsWith("_kelola");

export const FINANCE_FIELDS = [
  ["payment", "Payment"],
  ["purchase", "Purchase"],
  ["sales", "Sales"],
  ["spend", "Spend"],
  ["remainder", "Remainder"],
] as const;
export type FinanceField = (typeof FINANCE_FIELDS)[number][0];
export const financeHideKey = (field: FinanceField) => `finance-store-hide_${field}`;
export const isFinanceHideKey = (key: string) => key.startsWith("finance-store-hide_");

/** Aturan bawaan (Koko Wheels & Golden Rims) selama role belum diatur. */
export function defaultCategoryKeys(division: RoleDivision | undefined): string[] {
  return LIMIT_MODULES.flatMap((module) =>
    LIMIT_CATEGORIES.filter((category) => {
      if (division === "backoffice") return category !== "Sorted";
      return module === "distribusi" || category === "Sorted";
    }).map((category) => categoryKey(module, category)),
  );
}

const RULED_STORE = /koko[\s-]*wheels|golden/i;

/** Izin role yang login. null = role tanpa batasan (Administrator/Owner) atau belum dimuat. */
function useLimitedPermissions(): string[] | null {
  const { rolePermissions } = useData();
  const raw = useSyncExternalStore(subscribeSession, readSessionRaw, () => null);
  const role = raw === null ? undefined : parseSessionRole(raw);

  return useMemo(() => {
    if (!role || hasFullAccessRole(role) || isOwnerRole(role)) return null;
    return rolePermissions.find((item) => item.roleName === role)?.permissions ?? null;
  }, [rolePermissions, role]);
}

export function useCategoryAccess() {
  const division = useDivision();
  const permissions = useLimitedPermissions();
  const { storeNames, pickStore } = useFormStores();
  const custom = permissions?.includes(CATEGORY_CUSTOM_KEY) ?? false;
  // Aturan bawaan hanya untuk cabang Koko Wheels & Golden Rims.
  const ruled = !pickStore && RULED_STORE.test(storeNames[0] ?? "");

  const allowed = useCallback(
    (module: LimitModule, category: string) => permissions?.includes(categoryKey(module, category as LimitCategory)) ?? true,
    [permissions],
  );

  /** Ubah/hapus data kategori ini. */
  const canWrite = useCallback(
    (module: LimitModule, category: string | undefined) => {
      if (custom) return !category || allowed(module, category);
      if (module === "distribusi") return true;
      return !ruled || division === "admin" || division === "backoffice" || (division === "penjualan" && category === "Sorted");
    },
    [custom, allowed, ruled, division],
  );

  /** Menambah data baru. Bawaan: Backoffice tidak boleh menambah Sorted. */
  const canAdd = useCallback(
    (module: LimitModule, category: string | undefined) =>
      canWrite(module, category) && (custom || !(ruled && division === "backoffice" && category === "Sorted")),
    [canWrite, custom, ruled, division],
  );

  return { canAdd, canWrite };
}

/** Angka Finance Store yang boleh dilihat role yang login. */
export function useFinanceVisibility() {
  const permissions = useLimitedPermissions();
  const show = useCallback((field: FinanceField) => !permissions?.includes(financeHideKey(field)), [permissions]);
  const showType = useCallback(
    (type: FinanceLedgerType) => type === "adjustment" ? show("remainder") : show(type),
    [show],
  );

  return { show, showType };
}
