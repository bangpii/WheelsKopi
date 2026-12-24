"use client";

import type { SetStateAction } from "react";
import { create } from "zustand";
import { getAccessToken, isApiMode } from "@/lib/api";
import {
  ALL_API_SLICES,
  loadApiSlices,
  slicesForEvent,
  syncRolePermissionsDiff,
  syncRolesDiff,
  syncSliceDiff,
  type ApiHydratedPayload,
  type ApiLoadSlice,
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
  /** Sellout baru yang bonnya harus langsung dibuka di halaman Invoice. */
  printSelloutId: string | null;
  /** Id sementara -> id server untuk sellout yang baru disimpan. */
  selloutIdMap: Record<string, string>;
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
  /** Ambil ulang hanya data yang terpengaruh event WebSocket (mis. "transactions.sellout.created"). */
  refreshFromEvent: (eventType: string) => void;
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
  printSelloutId: null as string | null,
  selloutIdMap: {} as Record<string, string>,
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

/** Pemuatan penuh yang berulang dalam jeda ini (dengan token sama) dilewati. */
const FULL_LOAD_MIN_GAP_MS = 5_000;

/** Event WebSocket yang datang beruntun digabung jadi satu pengambilan data. */
const EVENT_REFRESH_DELAY_MS = 300;

let fullLoadPromise: Promise<void> | null = null;

let lastFullLoadAt = 0;

let lastFullLoadToken = "";

const pendingRefreshSlices = new Set<ApiLoadSlice>();

let refreshTimer: ReturnType<typeof setTimeout> | undefined;

/** Sellout yang baru dibuat di browser ini: id server -> data. */
const recentSellouts = new Map<string, { record: SelloutRecord; at: number }>();
const RECENT_SELLOUT_MS = 60_000;

/** Event pengambilan ulang per bagian setelah aksi simpan/ubah/hapus. */
const SLICE_EVENT: Record<SyncSliceName, string> = {
  stores: "stores",
  users: "users",
  suppliers: "suppliers",
  customers: "customers",
  payments: "payments",
  services: "services",
  libraryCars: "library-cars",
  communities: "communities",
  discounts: "discounts",
  products: "products",
  purchaseOrders: "transactions.purchase_order",
  receipts: "transactions.receipt",
  sellouts: "transactions.sellout",
  movements: "transactions.movement",
  trades: "transactions.trade",
  dailySpends: "daily-spends",
  financeStores: "finance-days",
};

export const useAppStore = create<AppStoreState>((set, get) => {
  // Menaruh bagian data yang baru tiba ke store; dipanggil per bagian.
  const applyPart = (part: Partial<ApiHydratedPayload>) => {
    const next: Partial<AppStoreState> = {};

    if (part.stores) next.stores = dedupeById(part.stores);
    if (part.roles) next.roles = dedupeStrings(part.roles);
    if (part.rolePermissions) {
      next.rolePermissions = dedupeRolePermissions(part.rolePermissions);
    }
    if (part.users) next.users = dedupeById(part.users);
    if (part.suppliers) next.suppliers = dedupeById(part.suppliers);
    if (part.customers) next.customers = dedupeById(part.customers);
    if (part.payments) next.payments = dedupeById(part.payments);
    if (part.services) next.services = dedupeById(part.services);
    if (part.libraryCars) next.libraryCars = dedupeById(part.libraryCars);
    if (part.communities) next.communities = dedupeById(part.communities);
    if (part.discounts) next.discounts = dedupeById(part.discounts);
    if (part.products) next.products = dedupeById(part.products);
    if (part.purchaseOrders) next.purchaseOrders = dedupeById(part.purchaseOrders);
    if (part.receipts) next.receipts = dedupeById(part.receipts);
    if (part.sellouts) {
      // Sellout yang baru dibuat di sini bisa belum terbaca di daftar server
      // (data cabang disalin ke pusat beberapa detik kemudian). Tahan sebentar
      // supaya tidak hilang dari tabel.
      const now = Date.now();
      const serverIds = new Set(part.sellouts.map((row) => row.id));
      const kept: SelloutRecord[] = [];

      for (const [id, entry] of recentSellouts) {
        if (serverIds.has(id) || now - entry.at > RECENT_SELLOUT_MS) {
          recentSellouts.delete(id);
        } else {
          kept.push(get().sellouts.find((row) => row.id === id) ?? entry.record);
        }
      }
      next.sellouts = dedupeById([...kept, ...part.sellouts]);
    }
    if (part.movements) next.movements = dedupeById(part.movements);
    if (part.trades) next.trades = dedupeById(part.trades);
    if (part.dailySpends) next.dailySpends = dedupeById(part.dailySpends);
    if (part.financeStores) next.financeStores = dedupeById(part.financeStores);

    set(next);
  };

  const loadSlices = async (slices: ApiLoadSlice[]): Promise<void> => {
    const { stores, suppliers } = get();

    await loadApiSlices(slices, { stores, suppliers }, applyPart);
  };

  const flushRefresh = async (): Promise<void> => {
    refreshTimer = undefined;

    // Bila pemuatan penuh sedang jalan, tunggu dulu agar hasilnya tidak tertimpa.
    if (fullLoadPromise) await fullLoadPromise;

    const batch = Array.from(pendingRefreshSlices);

    pendingRefreshSlices.clear();

    if (batch.length > 0) await loadSlices(batch);
  };

  return {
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

    if (slice === "sellouts") {
      // Sellout yang sudah dihapus tidak boleh ditahan lagi.
      const keep = new Set((next as Array<{ id: string }>).map((row) => row.id));
      for (const id of recentSellouts.keys()) if (!keep.has(id)) recentSellouts.delete(id);
    }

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
        (tempId, serverId, extra) => {
          inFlightCreates.delete(`${slice}:${tempId}`);
          set((state) => {
            const current = state[slice] as Array<{ id: string }>;
            const updated = dedupeById(
              current.map((item) =>
                item.id === tempId ? { ...item, ...extra, id: serverId } : item,
              ),
            );
            if (slice === "sellouts") {
              const saved = (updated as SelloutRecord[]).find((row) => row.id === serverId);
              if (saved) recentSellouts.set(serverId, { record: saved, at: Date.now() });
              return {
                sellouts: updated as SelloutRecord[],
                selloutIdMap: { ...state.selloutIdMap, [tempId]: serverId },
              };
            }
            return { [slice]: updated } as Partial<AppStoreState>;
          });
        },
      ).finally(() => {
        for (const item of filteredNext as Array<{ id: string }>) {
          if (!prevIds.has(item.id)) {
            inFlightCreates.delete(`${slice}:${item.id}`);
          }
        }
        // Muat ulang dari database supaya tabel sama dengan isi server. Kalau
        // server menolak (mis. tanpa izin, stok habis), baris gagal ikut hilang.
        if (rawNext !== prev) get().refreshFromEvent(SLICE_EVENT[slice]);
      });
    }
  },

  setRoles: (action) => {
    const prev = get().roles;
    const rawNext = typeof action === "function" ? action(prev) : action;
    const next = dedupeStrings(rawNext);
    set({ roles: next });
    if (isApiMode() && getAccessToken()) {
      // Muat ulang dari database supaya daftar role sama dengan isi server.
      void syncRolesDiff(prev, next, get().rolePermissions).finally(() =>
        get().refreshFromEvent("roles"),
      );
    }
  },

  setRolePermissions: (action) => {
    const prev = get().rolePermissions;
    const rawNext = typeof action === "function" ? action(prev) : action;
    const next = dedupeRolePermissions(rawNext);
    set({ rolePermissions: next });
    if (isApiMode() && getAccessToken()) {
      void syncRolePermissionsDiff(prev, next).catch(() =>
        get().refreshFromEvent("roles"),
      );
    }
  },

  resetApiState: () => {
    set({ ...EMPTY_STATE, apiLoaded: true });
  },

  loadFromApi: async () => {
    if (!isApiMode()) return;

    const token = getAccessToken();

    if (!token) {
      lastFullLoadAt = 0;
      lastFullLoadToken = "";
      set({ ...EMPTY_STATE, apiLoaded: true });
      return;
    }

    // Sedang memuat: pakai pemuatan yang sama, jangan kirim 18 permintaan lagi.
    if (fullLoadPromise) return fullLoadPromise;

    // Pemuatan penuh baru saja selesai untuk sesi yang sama: lewati.
    if (
      token === lastFullLoadToken &&
      Date.now() - lastFullLoadAt < FULL_LOAD_MIN_GAP_MS
    ) {
      return;
    }

    // Sesi baru (mis. baru selesai login): tampilkan lagi overlay pemuatan awal.
    if (token !== lastFullLoadToken) {
      lastFullLoadToken = token;
      lastFullLoadAt = 0;

      if (get().apiLoaded) set({ apiLoaded: false });
    }

    fullLoadPromise = (async () => {
      try {
        await loadSlices(ALL_API_SLICES);
        lastFullLoadAt = Date.now();
      } finally {
        set({ apiLoaded: true });
        fullLoadPromise = null;
      }
    })();

    return fullLoadPromise;
  },

  refreshFromEvent: (eventType) => {
    if (!isApiMode() || !getAccessToken()) return;

    for (const slice of slicesForEvent(eventType)) {
      pendingRefreshSlices.add(slice);
    }

    if (pendingRefreshSlices.size === 0) return;

    if (refreshTimer) clearTimeout(refreshTimer);

    refreshTimer = setTimeout(() => {
      void flushRefresh();
    }, EVENT_REFRESH_DELAY_MS);
  },
  };
});