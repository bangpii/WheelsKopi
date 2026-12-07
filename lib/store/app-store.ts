"use client";

import type { SetStateAction } from "react";
import { create } from "zustand";
import { getAccessToken, isApiMode } from "@/lib/api";
import {
  fetchAllApiData,
  syncRolePermissionsDiff,
  syncRolesDiff,
  syncSliceDiff,
  type SyncSliceName,
} from "@/lib/api-sync";
import type { Product } from "@/lib/context/data-context";
import type {
  CommunityRecord,
  LibraryCarRecord,
  PaymentRecord,
  RolePermission,
  ServiceRecord,
  StoreRecord,
  SupplierRecord,
  UserRecord,
} from "@/lib/master-data";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";
import type {
  DailySpendItemRecord,
  FinanceStoreDayRecord,
  MovementRecord,
  SelloutRecord,
  TradeRecord,
} from "@/lib/transaction-data";
import type {
  CustomerRecord,
  DiscountRecord,
  ReceiptPORecord,
} from "@/lib/warehouse-data";

export interface AppStoreState {
  stores: StoreRecord[];
  roles: string[];
  rolePermissions: RolePermission[];
  users: UserRecord[];
  suppliers: SupplierRecord[];
  customers: CustomerRecord[];
  payments: PaymentRecord[];
  services: ServiceRecord[];
  libraryCars: LibraryCarRecord[];
  communities: CommunityRecord[];
  discounts: DiscountRecord[];
  products: Product[];
  purchaseOrders: PurchaseOrderDetail[];
  receipts: ReceiptPORecord[];
  sellouts: SelloutRecord[];
  movements: MovementRecord[];
  trades: TradeRecord[];
  dailySpends: DailySpendItemRecord[];
  financeStores: FinanceStoreDayRecord[];
  apiLoaded: boolean;

  setSlice: <K extends SyncSliceName>(
    slice: K,
    action: SetStateAction<AppStoreState[K]>,
  ) => void;
  setRoles: (action: SetStateAction<string[]>) => void;
  setRolePermissions: (action: SetStateAction<RolePermission[]>) => void;
  loadFromApi: () => Promise<void>;
  resetApiState: () => void;
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item.id) {
      out.push(item);
      continue;
    }
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

function dedupeStrings(items: string[]): string[] {
  return Array.from(new Set(items));
}

function dedupeRolePermissions(items: RolePermission[]): RolePermission[] {
  const seen = new Set<string>();
  const out: RolePermission[] = [];
  for (const item of items) {
    if (!seen.has(item.roleName)) {
      seen.add(item.roleName);
      out.push(item);
    }
  }
  return out;
}

// Mencegah POST ganda untuk id sementara yang sama (mis. double-click atauStrictMode).
const inFlightCreates = new Set<string>();

const EMPTY_STATE = {
  stores: [] as StoreRecord[],
  roles: [] as string[],
  rolePermissions: [] as RolePermission[],
  users: [] as UserRecord[],
  suppliers: [] as SupplierRecord[],
  customers: [] as CustomerRecord[],
  payments: [] as PaymentRecord[],
  services: [] as ServiceRecord[],
  libraryCars: [] as LibraryCarRecord[],
  communities: [] as CommunityRecord[],
  discounts: [] as DiscountRecord[],
  products: [] as Product[],
  purchaseOrders: [] as PurchaseOrderDetail[],
  receipts: [] as ReceiptPORecord[],
  sellouts: [] as SelloutRecord[],
  movements: [] as MovementRecord[],
  trades: [] as TradeRecord[],
  dailySpends: [] as DailySpendItemRecord[],
  financeStores: [] as FinanceStoreDayRecord[],
};

export const useAppStore = create<AppStoreState>((set, get) => ({
  ...EMPTY_STATE,
  apiLoaded: !isApiMode(),

  setSlice: (slice, action) => {
    const prev = get()[slice];
    const rawNext =
      typeof action === "function"
        ? (action as (p: typeof prev) => typeof prev)(prev)
        : action;
    const next = dedupeById(rawNext as Array<{ id: string }>) as typeof prev;

    set({ [slice]: next } as Partial<AppStoreState>);

    if (isApiMode() && getAccessToken()) {
      const prevIds = new Set((prev as Array<{ id: string }>).map((x) => x.id));
      const filteredNext = (next as Array<{ id: string }>).filter((item) => {
        if (prevIds.has(item.id)) return true;
        const key = `${slice}:${item.id}`;
        if (inFlightCreates.has(key)) return false;
        inFlightCreates.add(key);
        return true;
      }) as typeof prev;

      void syncSliceDiff(
        slice,
        prev as Array<{ id: string }>,
        filteredNext as Array<{ id: string }>,
        get().stores,
        (tempId, serverId) => {
          inFlightCreates.delete(`${slice}:${tempId}`);
          set((state) => {
            const current = state[slice] as Array<{ id: string }>;
            const updated = dedupeById(
              current.map((item) =>
                item.id === tempId ? { ...item, id: serverId } : item,
              ),
            );
            return { [slice]: updated } as Partial<AppStoreState>;
          });
        },
      ).finally(() => {
        for (const item of filteredNext as Array<{ id: string }>) {
          if (!prevIds.has(item.id)) {
            inFlightCreates.delete(`${slice}:${item.id}`);
          }
        }
      });
    }
  },

  setRoles: (action) => {
    const prev = get().roles;
    const rawNext = typeof action === "function" ? action(prev) : action;
    const next = dedupeStrings(rawNext);
    set({ roles: next });
    if (isApiMode() && getAccessToken()) {
      void syncRolesDiff(prev, next);
    }
  },

  setRolePermissions: (action) => {
    const prev = get().rolePermissions;
    const rawNext = typeof action === "function" ? action(prev) : action;
    const next = dedupeRolePermissions(rawNext);
    set({ rolePermissions: next });
    if (isApiMode() && getAccessToken()) {
      void syncRolePermissionsDiff(prev, next);
    }
  },

  resetApiState: () => {
    set({ ...EMPTY_STATE, apiLoaded: true });
  },

  loadFromApi: async () => {
    if (!isApiMode()) return;
    if (!getAccessToken()) {
      set({ ...EMPTY_STATE, apiLoaded: true });
      return;
    }

    try {
      const data = await fetchAllApiData();
      set({
        stores: dedupeById(data.stores),
        roles: dedupeStrings(data.roles),
        rolePermissions: dedupeRolePermissions(data.rolePermissions),
        users: dedupeById(data.users),
        suppliers: dedupeById(data.suppliers),
        customers: dedupeById(data.customers),
        payments: dedupeById(data.payments),
        services: dedupeById(data.services),
        libraryCars: dedupeById(data.libraryCars),
        communities: dedupeById(data.communities),
        discounts: dedupeById(data.discounts),
        products: dedupeById(data.products),
        purchaseOrders: dedupeById(data.purchaseOrders),
        receipts: dedupeById(data.receipts),
        sellouts: dedupeById(data.sellouts),
        movements: dedupeById(data.movements),
        trades: dedupeById(data.trades),
        dailySpends: dedupeById(data.dailySpends),
        financeStores: dedupeById(data.financeStores),
        apiLoaded: true,
      });
    } catch {
      set({ apiLoaded: true });
    }
  },
}));
