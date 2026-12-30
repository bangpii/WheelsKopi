"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { Kpi, StockItem, Transaction } from "@/lib/dashboard-data";
import type { DistribusiItem } from "@/lib/distribusi-data";
import {
  SELLOUT_STORAGE_KEY,
  MOVEMENT_STORAGE_KEY,
  DAILY_SPEND_STORAGE_KEY,
  TRADE_STORAGE_KEY,
  FINANCE_STORE_STORAGE_KEY,
} from "@/lib/transaction-data";
import type {
  DailySpendItemRecord,
  FinanceStoreDayRecord,
  MovementRecord,
  SelloutRecord,
  TradeRecord,
} from "@/lib/transaction-data";
import { selloutToTransaction } from "@/lib/synced-data";
import {
  DAILY_OPS_STORAGE_KEY,
  parseDailyOpsActivities,
} from "@/lib/daily-ops-data";
import {
  rolePermissions as defaultPermissions,
  roles as defaultRoles,
  seedUsers,
  stores as defaultStores,
} from "@/lib/master-data";
import { ADMIN_ROLE, OWNER_ROLE, SESSION_KEY, STORE_EVENT } from "@/lib/auth";
import { getAccessToken, getWebSocketUrl, isApiMode } from "@/lib/api";
import { type SyncSliceName } from "@/lib/api-sync";
import { useAppStore } from "@/lib/store/app-store";
import { reloadPosSettings } from "@/lib/pos";
import { slugifyTenantId } from "@/lib/tenant";
import { useClientMounted } from "@/lib/use-client-mounted";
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
import type {
  CustomerRecord,
  DiscountRecord,
  ReceiptPORecord,
} from "@/lib/warehouse-data";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";

export type {
  RolePermission,
  SupplierRecord,
  UserRecord,
  StoreRecord,
  PaymentRecord,
  ServiceRecord,
  LibraryCarRecord,
  CommunityRecord,
} from "@/lib/master-data";

export type { CustomerRecord, DiscountRecord, ReceiptPORecord } from "@/lib/warehouse-data";

export type { PurchaseOrderDetail } from "@/lib/purchase-data";

export type { DistribusiItem } from "@/lib/distribusi-data";

/* ------------------------------------------------------------------ */
/*  Product = DistribusiItem + metadata toko                          */
/* ------------------------------------------------------------------ */

export type Product = DistribusiItem & {
  /** Alias kategori untuk kompatibilitas halaman lama. */
  kategoriUtama: "Others" | "Ban" | "Sorted";
  /** Riwayat perubahan (audit log). */
  history: string[];
};

/* ------------------------------------------------------------------ */
/*  Interface context                                                 */
/* ------------------------------------------------------------------ */

interface GlobalData {
  stockItems: StockItem[];
  transactions: Transaction[];
  kpis: Kpi[];
  customers: CustomerRecord[];
  suppliers: SupplierRecord[];
  products: Product[];
  roles: string[];
  rolePermissions: RolePermission[];
  users: UserRecord[];
  sellouts: SelloutRecord[];
  movements: MovementRecord[];
  dailySpends: DailySpendItemRecord[];
  trades: TradeRecord[];
  financeStores: FinanceStoreDayRecord[];
  stores: StoreRecord[];
  storeNames: string[];
  payments: PaymentRecord[];
  services: ServiceRecord[];
  libraryCars: LibraryCarRecord[];
  communities: CommunityRecord[];
  discounts: DiscountRecord[];
  purchaseOrders: PurchaseOrderDetail[];
  receipts: ReceiptPORecord[];
  hydrated: boolean;

  setKpis: Dispatch<SetStateAction<Kpi[]>>;
  setCustomers: Dispatch<SetStateAction<CustomerRecord[]>>;
  setSuppliers: Dispatch<SetStateAction<SupplierRecord[]>>;
  setProducts: Dispatch<SetStateAction<Product[]>>;
  setRoles: Dispatch<SetStateAction<string[]>>;
  setRolePermissions: Dispatch<SetStateAction<RolePermission[]>>;
  setUsers: Dispatch<SetStateAction<UserRecord[]>>;
  setSellouts: Dispatch<SetStateAction<SelloutRecord[]>>;
  setMovements: Dispatch<SetStateAction<MovementRecord[]>>;
  setDailySpends: Dispatch<SetStateAction<DailySpendItemRecord[]>>;
  setTrades: Dispatch<SetStateAction<TradeRecord[]>>;
  setFinanceStores: Dispatch<SetStateAction<FinanceStoreDayRecord[]>>;
  setStores: Dispatch<SetStateAction<StoreRecord[]>>;
  setPayments: Dispatch<SetStateAction<PaymentRecord[]>>;
  setServices: Dispatch<SetStateAction<ServiceRecord[]>>;
  setLibraryCars: Dispatch<SetStateAction<LibraryCarRecord[]>>;
  setCommunities: Dispatch<SetStateAction<CommunityRecord[]>>;
  setDiscounts: Dispatch<SetStateAction<DiscountRecord[]>>;
  setPurchaseOrders: Dispatch<SetStateAction<PurchaseOrderDetail[]>>;
  setReceipts: Dispatch<SetStateAction<ReceiptPORecord[]>>;
}

/* ------------------------------------------------------------------ */
/*  Konversi DistribusiItem ↔ Product                                 */
/* ------------------------------------------------------------------ */

/** DistribusiItem → Product (untuk disimpan di state global). */
export function toProduct(
  item: DistribusiItem,
  historyEntry = "Ditambahkan dari halaman Distribusi",
): Product {
  return {
    ...item,
    kategoriUtama: item.kategori,
    history: [`[${new Date().toLocaleString("id-ID")}] ${historyEntry}`],
  };
}

/** Product → DistribusiItem (untuk render di halaman distribusi). */
export function toDistribusiItem(product: Product): DistribusiItem {
  const item: Partial<Product> = { ...product };
  delete item.kategoriUtama;
  delete item.history;

  // SAFETY: after removing the two Product-only fields, the remaining shape
  // matches DistribusiItem exactly (Product extends DistribusiItem).
  return item as DistribusiItem;
}

/* ------------------------------------------------------------------ */
/*  Data awal (sengaja kosong agar CRUD dimulai dari nol)             */
/* ------------------------------------------------------------------ */

const EMPTY_KPIS: Kpi[] = [];

const EMPTY_CUSTOMERS: CustomerRecord[] = [];

const EMPTY_SUPPLIERS: SupplierRecord[] = [];

const EMPTY_PRODUCTS: Product[] = [];

const EMPTY_SELLOUTS: SelloutRecord[] = [];

const EMPTY_MOVEMENTS: MovementRecord[] = [];

const EMPTY_DAILY_SPENDS: DailySpendItemRecord[] = [];

const EMPTY_TRADES: TradeRecord[] = [];

const EMPTY_FINANCE_STORES: FinanceStoreDayRecord[] = [];

const EMPTY_PAYMENTS: PaymentRecord[] = [];

const EMPTY_SERVICES: ServiceRecord[] = [];

const EMPTY_LIBRARY_CARS: LibraryCarRecord[] = [];

const EMPTY_COMMUNITIES: CommunityRecord[] = [];

const EMPTY_DISCOUNTS: DiscountRecord[] = [];

const EMPTY_PURCHASE_ORDERS: PurchaseOrderDetail[] = [];

const EMPTY_RECEIPTS: ReceiptPORecord[] = [];

const EMPTY_ROLES: string[] = [];

const EMPTY_ROLE_PERMISSIONS: RolePermission[] = [];

const EMPTY_USERS: UserRecord[] = [];

const EMPTY_STORES: StoreRecord[] = [];

/* ------------------------------------------------------------------ */
/*  localStorage helper                                               */
/* ------------------------------------------------------------------ */

const STORAGE_KEYS = {
  kpis: "wheelskopi_v5_kpis",
  customers: "wheelskopi_v5_customers",
  suppliers: "wheelskopi_v5_suppliers",
  products: "wheelskopi_v5_products",
  roles: "wheelskopi_v5_roles",
  permissions: "wheelskopi_v5_permissions",
  users: "wheelskopi_v5_users",
  sellouts: SELLOUT_STORAGE_KEY,
  movements: MOVEMENT_STORAGE_KEY,
  dailySpends: DAILY_SPEND_STORAGE_KEY,
  trades: TRADE_STORAGE_KEY,
  financeStores: FINANCE_STORE_STORAGE_KEY,
  stores: "wheelskopi_v5_stores",
  payments: "wheelskopi_v5_payments",
  services: "wheelskopi_v5_services",
  libraryCars: "wheelskopi_v5_library_cars",
  communities: "wheelskopi_v5_communities",
  discounts: "wheelskopi_v5_discounts",
  purchaseOrders: "wheelskopi_v5_purchase_orders",
  receipts: "wheelskopi_v5_receipts",
} as const;

const TRANSACTION_REPORT_STORAGE_KEYS = [
  SELLOUT_STORAGE_KEY,
  MOVEMENT_STORAGE_KEY,
  DAILY_SPEND_STORAGE_KEY,
  TRADE_STORAGE_KEY,
  FINANCE_STORE_STORAGE_KEY,
  STORAGE_KEYS.purchaseOrders,
  STORAGE_KEYS.receipts,
];

const TRANSACTION_REPORT_CLEAR_KEY = "wheelskopi_v5_transaction_report_cleared";

function clearTransactionReportDataOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(TRANSACTION_REPORT_CLEAR_KEY) === "1") return;

    for (const key of TRANSACTION_REPORT_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }

    localStorage.setItem(TRANSACTION_REPORT_CLEAR_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) clearTransactionReportDataOnce();

const SEED_DATA_MIGRATION_KEY = "wheelskopi_v5_seed_data_migrated_v1";

function migrateSeedDataOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(SEED_DATA_MIGRATION_KEY) === "1") return;

    const storedRolesRaw = localStorage.getItem(STORAGE_KEYS.roles);

    if (storedRolesRaw) {
      const storedRoles = JSON.parse(storedRolesRaw) as string[];

      const nextRoles = Array.from(
        new Set(
          storedRoles.map((role) =>
            role === "Administrator" ? ADMIN_ROLE : role,
          ),
        ),
      );

      localStorage.setItem(STORAGE_KEYS.roles, JSON.stringify(nextRoles));
    }

    const storedPermissionsRaw = localStorage.getItem(STORAGE_KEYS.permissions);

    if (storedPermissionsRaw) {
      const storedPermissions = JSON.parse(
        storedPermissionsRaw,
      ) as RolePermission[];

      const byRole = new Map<string, string[]>();

      for (const entry of storedPermissions) {
        const roleName =
          entry.roleName === "Administrator" ? ADMIN_ROLE : entry.roleName;

        if (roleName === ADMIN_ROLE) {
          byRole.set(roleName, []);
        } else if (!byRole.has(roleName)) {
          byRole.set(roleName, entry.permissions);
        }
      }

      const nextPermissions = Array.from(
        byRole,
        ([roleName, permissions]) => ({ roleName, permissions }),
      );

      localStorage.setItem(
        STORAGE_KEYS.permissions,
        JSON.stringify(nextPermissions),
      );
    }

    const storedUsersRaw = localStorage.getItem(STORAGE_KEYS.users);

    const storedUsers = storedUsersRaw
      ? (JSON.parse(storedUsersRaw) as UserRecord[])
      : [];

    const seedByEmail = new Map(
      seedUsers.map((user) => [user.email.toLowerCase(), user]),
    );

    const mergedUsers = storedUsers.map((user) => {
      const seed = seedByEmail.get(user.email.toLowerCase());

      if (seed) return { ...seed };

      return user.role === "Administrator"
        ? { ...user, role: ADMIN_ROLE }
        : user;
    });

    const mergedEmails = new Set(
      mergedUsers.map((user) => user.email.toLowerCase()),
    );

    for (const seed of seedUsers) {
      if (!mergedEmails.has(seed.email.toLowerCase())) {
        mergedUsers.push(seed);
        mergedEmails.add(seed.email.toLowerCase());
      }
    }

    localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(mergedUsers));

    const sessionRaw = localStorage.getItem(SESSION_KEY);

    if (sessionRaw) {
      const session = JSON.parse(sessionRaw) as { role?: string };

      if (session.role === "Administrator") {
        localStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ ...session, role: ADMIN_ROLE }),
        );
      }
    }

    localStorage.setItem(SEED_DATA_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateSeedDataOnce();

const MECHANIC_PERMISSION_MIGRATION_KEY =
  "wheelskopi_v5_mechanic_permissions_v1";

function migrateMechanicPermissionsOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(MECHANIC_PERMISSION_MIGRATION_KEY) === "1") {
      return;
    }

    const rawPermissions = localStorage.getItem(STORAGE_KEYS.permissions);

    if (rawPermissions) {
      const storedPermissions = JSON.parse(rawPermissions) as RolePermission[];

      const nextPermissions = storedPermissions.map((entry) => {
        if (entry.roleName !== "Mekanik") return entry;

        return {
          ...entry,
          permissions: Array.from(
            new Set([...entry.permissions, "mekanik_view", "mekanik_edit"]),
          ),
        };
      });

      localStorage.setItem(
        STORAGE_KEYS.permissions,
        JSON.stringify(nextPermissions),
      );
    }

    localStorage.setItem(MECHANIC_PERMISSION_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateMechanicPermissionsOnce();

const ADMIN_SPLIT_MIGRATION_KEY = "wheelskopi_v6_admin_split_v1";

function migrateAdminRoleSplitOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(ADMIN_SPLIT_MIGRATION_KEY) === "1") return;

    const storedRolesRaw = localStorage.getItem(STORAGE_KEYS.roles);

    if (storedRolesRaw) {
      // SAFETY: the roles collection is always persisted as string[].
      const storedRoles = JSON.parse(storedRolesRaw) as string[];
      const nextRoles = Array.from(new Set([ADMIN_ROLE, ...storedRoles]));

      localStorage.setItem(STORAGE_KEYS.roles, JSON.stringify(nextRoles));
    }

    const storedPermissionsRaw = localStorage.getItem(STORAGE_KEYS.permissions);

    if (storedPermissionsRaw) {
      // SAFETY: the permissions collection is always persisted as RolePermission[].
      const storedPermissions = JSON.parse(
        storedPermissionsRaw,
      ) as RolePermission[];

      const kepalaTokoDefault = defaultPermissions.find(
        (entry) => entry.roleName === "Kepala Toko",
      );

      const byRole = new Map<string, string[]>();

      for (const entry of storedPermissions) {
        if (entry.roleName === ADMIN_ROLE) {
          byRole.set(entry.roleName, []);
          continue;
        }

        if (
          entry.roleName === "Kepala Toko" &&
          entry.permissions.length === 0 &&
          kepalaTokoDefault
        ) {
          byRole.set(entry.roleName, [...kepalaTokoDefault.permissions]);
          continue;
        }

        if (!byRole.has(entry.roleName)) {
          byRole.set(entry.roleName, entry.permissions);
        }
      }

      if (!byRole.has(ADMIN_ROLE)) {
        byRole.set(ADMIN_ROLE, []);
      }

      const nextPermissions = Array.from(
        byRole,
        ([roleName, permissions]) => ({ roleName, permissions }),
      );

      localStorage.setItem(
        STORAGE_KEYS.permissions,
        JSON.stringify(nextPermissions),
      );
    }

    const adminSeed = seedUsers.find((user) => user.role === ADMIN_ROLE);
    const storedUsersRaw = localStorage.getItem(STORAGE_KEYS.users);

    // SAFETY: the users collection is always persisted as UserRecord[].
    const storedUsers = storedUsersRaw
      ? (JSON.parse(storedUsersRaw) as UserRecord[])
      : [];

    let knownUsers: UserRecord[] = seedUsers;

    if (adminSeed && storedUsersRaw) {
      const adminEmail = adminSeed.email.toLowerCase();

      const nextUsers = storedUsers.map((user) => {
        if (user.email.toLowerCase() === adminEmail) {
          return { ...user, role: ADMIN_ROLE, status: "Aktif" as const };
        }

        if (user.role === ADMIN_ROLE) {
          return { ...user, role: "Kepala Toko" };
        }

        return user;
      });

      if (!nextUsers.some((user) => user.email.toLowerCase() === adminEmail)) {
        nextUsers.push({ ...adminSeed });
      }

      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
      knownUsers = nextUsers;
    }

    const sessionRaw = localStorage.getItem(SESSION_KEY);

    if (sessionRaw) {
      // SAFETY: the session is written by saveSession(); every field is optional.
      const session = JSON.parse(sessionRaw) as {
        email?: string;
        name?: string;
        role?: string;
        photo?: string;
      };

      const sessionEmail = (session.email ?? "").toLowerCase();

      const matched = knownUsers.find(
        (user) => user.email.toLowerCase() === sessionEmail,
      );

      if (matched) {
        localStorage.setItem(
          SESSION_KEY,
          JSON.stringify({
            ...session,
            name: matched.name,
            role: matched.role,
            photo: matched.fotoProfile ?? "",
          }),
        );
      }
    }

    localStorage.setItem(ADMIN_SPLIT_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateAdminRoleSplitOnce();

const STORE_SEED_MIGRATION_KEY = "wheelskopi_v6_store_seed_v1";

function migrateStoreSeedOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(STORE_SEED_MIGRATION_KEY) === "1") return;

    const raw = localStorage.getItem(STORAGE_KEYS.stores);

    // SAFETY: the stores collection is always persisted as StoreRecord[].
    const stored = raw ? (JSON.parse(raw) as StoreRecord[]) : [];

    if (stored.length === 0) {
      localStorage.setItem(STORAGE_KEYS.stores, JSON.stringify(defaultStores));
    }

    localStorage.setItem(STORE_SEED_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateStoreSeedOnce();

const STORE_TENANT_MIGRATION_KEY = "wheelskopi_v7_store_tenant_v1";

function legacyTenantId(store: StoreRecord): string {
  if (store.tenantId?.trim()) return slugifyTenantId(store.tenantId);

  const name = store.storeName.trim().toLowerCase();

  if (name.includes("koko wheels")) return "koko-wheels";

  if (name === "wheels pusat" || name.includes("wheels pusat")) {
    return "pusat";
  }

  if (name.includes("golden")) return "golden";

  return slugifyTenantId(store.storeName);
}

function migrateStoreTenantsOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(STORE_TENANT_MIGRATION_KEY) === "1") return;

    const raw = localStorage.getItem(STORAGE_KEYS.stores);

    if (raw) {
      // SAFETY: the stores collection is always persisted as StoreRecord[].
      const stored = JSON.parse(raw) as StoreRecord[];

      const nextStores = stored.map((store) => {
        const tenantId = legacyTenantId(store);

        return {
          ...store,
          tenantId,
          websiteStatus: store.websiteStatus ?? ("live" as const),
          logoFile: store.logoFile ?? "",
        };
      });

      localStorage.setItem(STORAGE_KEYS.stores, JSON.stringify(nextStores));
    }

    localStorage.setItem(STORE_TENANT_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateStoreTenantsOnce();

const OWNER_USER_STORE_MIGRATION_KEY = "wheelskopi_v7_owner_user_store_v1";

function migrateOwnerAndUserStoresOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(OWNER_USER_STORE_MIGRATION_KEY) === "1") {
      return;
    }

    const rolesRaw = localStorage.getItem(STORAGE_KEYS.roles);

    if (rolesRaw) {
      // SAFETY: the roles collection is always persisted as string[].
      const storedRoles = JSON.parse(rolesRaw) as string[];
      const withoutOwner = storedRoles.filter((role) => role !== OWNER_ROLE);
      const adminIndex = withoutOwner.indexOf(ADMIN_ROLE);
      const nextRoles = [...withoutOwner];

      nextRoles.splice(adminIndex >= 0 ? adminIndex + 1 : 0, 0, OWNER_ROLE);
      localStorage.setItem(STORAGE_KEYS.roles, JSON.stringify(nextRoles));
    }

    const permissionsRaw = localStorage.getItem(STORAGE_KEYS.permissions);

    if (permissionsRaw) {
      // SAFETY: the permissions collection is always persisted as RolePermission[].
      const storedPermissions = JSON.parse(
        permissionsRaw,
      ) as RolePermission[];

      if (!storedPermissions.some((entry) => entry.roleName === OWNER_ROLE)) {
        localStorage.setItem(
          STORAGE_KEYS.permissions,
          JSON.stringify([
            ...storedPermissions,
            { roleName: OWNER_ROLE, permissions: [] },
          ]),
        );
      }
    }

    const storesRaw = localStorage.getItem(STORAGE_KEYS.stores);

    // SAFETY: read after migrateStoreTenantsOnce() so every store has tenantId.
    const currentStores = storesRaw
      ? (JSON.parse(storesRaw) as StoreRecord[])
      : defaultStores;

    const branchStore = currentStores.find(
      (store) => store.tenantId === "koko-wheels",
    );

    const targetBranch = branchStore?.storeName ?? "Koko Wheels";

    const pusatNames = new Set(
      currentStores
        .filter((store) => store.tenantId === "pusat")
        .map((store) => store.storeName.toLowerCase()),
    );

    pusatNames.add("wheels pusat");
    pusatNames.add("wheelskopi pusat");

    const usersRaw = localStorage.getItem(STORAGE_KEYS.users);

    if (usersRaw) {
      // SAFETY: the users collection is always persisted as UserRecord[].
      const storedUsers = JSON.parse(usersRaw) as UserRecord[];

      const nextUsers = storedUsers.map((user) => {
        if (user.role === ADMIN_ROLE || user.role === OWNER_ROLE) return user;

        return pusatNames.has(user.store.trim().toLowerCase())
          ? { ...user, store: targetBranch }
          : user;
      });

      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
    }

    localStorage.setItem(OWNER_USER_STORE_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateOwnerAndUserStoresOnce();

const STORE_WEBSITE_LIVE_MIGRATION_KEY =
  "wheelskopi_v8_store_website_live_v1";

function migrateStoreWebsitesLiveOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(STORE_WEBSITE_LIVE_MIGRATION_KEY) === "1") {
      return;
    }

    const raw = localStorage.getItem(STORAGE_KEYS.stores);

    if (raw) {
      // SAFETY: the stores collection is always persisted as StoreRecord[].
      const stored = JSON.parse(raw) as StoreRecord[];

      const nextStores = stored.map((store) => ({
        ...store,
        tenantId: legacyTenantId(store),
        websiteStatus: "live" as const,
      }));

      localStorage.setItem(
        STORAGE_KEYS.stores,
        JSON.stringify(nextStores),
      );
    }

    localStorage.setItem(STORE_WEBSITE_LIVE_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateStoreWebsitesLiveOnce();

const ADMIN_PUSAT_MIGRATION_KEY = "wheelskopi_v9_admin_pusat_v1";

function migrateFullAccessUsersToPusatOnce() {
  if (typeof window === "undefined") return;

  try {
    if (localStorage.getItem(ADMIN_PUSAT_MIGRATION_KEY) === "1") return;

    const storesRaw = localStorage.getItem(STORAGE_KEYS.stores);

    // SAFETY: the stores collection is always persisted as StoreRecord[].
    const currentStores = storesRaw
      ? (JSON.parse(storesRaw) as StoreRecord[])
      : defaultStores;

    const pusatStore = currentStores.find(
      (store) => legacyTenantId(store) === "pusat",
    );
    const pusatName = pusatStore?.storeName.trim() || "Wheels Pusat";

    const usersRaw = localStorage.getItem(STORAGE_KEYS.users);

    if (usersRaw) {
      // SAFETY: the users collection is always persisted as UserRecord[].
      const storedUsers = JSON.parse(usersRaw) as UserRecord[];

      const nextUsers = storedUsers.map((user) =>
        user.role === ADMIN_ROLE || user.role === OWNER_ROLE
          ? { ...user, store: pusatName }
          : user,
      );

      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
    }

    localStorage.setItem(ADMIN_PUSAT_MIGRATION_KEY, "1");
  } catch {
    return;
  }
}

if (!isApiMode()) migrateFullAccessUsersToPusatOnce();

function readStored<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;

  const raw = localStorage.getItem(key);

  if (!raw) return fallback;

  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ */
/*  Sinkron nama store (rename di Master Store -> semua data ikut)    */
/* ------------------------------------------------------------------ */

const STORE_NAME_INDEX_KEY = "wheelskopi_v6_store_name_index";

/**
 * Nama store pada seed lama. Dipakai sebagai acuan awal supaya rename yang
 * terjadi sebelum fitur sinkron ini ada tetap ikut terupdate di modul lain.
 */
const LEGACY_STORE_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["STR-001", "WheelsKopi Pusat"],
  ["STR-002", "WheelsKopi Binjai"],
  ["STR-003", "WheelsKopi Deli Serdang"],
  ["STR-004", "WheelsKopi Showroom"],
];

/** Peta id store -> nama store terakhir yang diketahui. */
function readStoreNameIndex(): Map<string, string> {
  const fallback = new Map<string, string>(LEGACY_STORE_NAMES);

  if (typeof window === "undefined") return fallback;

  try {
    const raw = localStorage.getItem(STORE_NAME_INDEX_KEY);

    if (!raw) return fallback;

    // SAFETY: the index is always persisted by writeStoreNameIndex() as [id, name][].
    const parsed = JSON.parse(raw) as Array<[string, string]>;

    return Array.isArray(parsed) ? new Map<string, string>(parsed) : fallback;
  } catch {
    return fallback;
  }
}

function writeStoreNameIndex(stores: StoreRecord[]) {
  try {
    localStorage.setItem(
      STORE_NAME_INDEX_KEY,
      JSON.stringify(stores.map((store) => [store.id, store.storeName])),
    );
  } catch {
    return;
  }
}

/** Nama lama -> nama baru, untuk store yang namanya berubah (dicocokkan lewat id). */
function collectStoreRenames(
  stores: StoreRecord[],
  index: Map<string, string>,
): Map<string, string> {
  const renames = new Map<string, string>();

  for (const store of stores) {
    const previous = index.get(store.id);

    if (previous && previous !== store.storeName) {
      renames.set(previous, store.storeName);
    }
  }

  return renames;
}

/** Sama seperti map(), tapi mengembalikan array asli bila tidak ada yang berubah. */
function mapIfChanged<T>(items: T[], change: (item: T) => T): T[] {
  let changed = false;

  const next = items.map((item) => {
    const updated = change(item);

    if (updated !== item) changed = true;

    return updated;
  });

  return changed ? next : items;
}

function renameDailyOpsStores(renames: Map<string, string>) {
  try {
    const raw = localStorage.getItem(DAILY_OPS_STORAGE_KEY);

    if (!raw) return;

    const items = parseDailyOpsActivities(raw);

    const next = mapIfChanged(items, (item) => {
      const renamed = renames.get(item.storeName);

      return renamed ? { ...item, storeName: renamed } : item;
    });

    if (next === items) return;

    localStorage.setItem(DAILY_OPS_STORAGE_KEY, JSON.stringify(next));

    window.dispatchEvent(
      new CustomEvent("wheelskopi-store-change", {
        detail: DAILY_OPS_STORAGE_KEY,
      }),
    );
  } catch {
    return;
  }
}

/**
 * Penanda bahwa seluruh pohon halaman (termasuk boundary Suspense di layout)
 * sudah selesai hydration. Data dari localStorage baru boleh dipakai SETELAH
 * ini; kalau lebih awal, boundary yang hydrate belakangan membaca data
 * localStorage sementara HTML dari server berisi data seed -> hydration mismatch.
 */
let boundaryHydrated = false;

const boundaryListeners = new Set<() => void>();

const subscribeToClient = (listener: () => void) => {
  boundaryListeners.add(listener);

  return () => {
    boundaryListeners.delete(listener);
  };
};

const getClientSnapshot = () => boundaryHydrated;

const getServerSnapshot = () => false;

/** Dipanggil dari dalam boundary Suspense (AuthGate) saat sudah ter-commit di client. */
export function markDataBoundaryHydrated() {
  if (boundaryHydrated) return;

  boundaryHydrated = true;

  for (const listener of boundaryListeners) {
    listener();
  }
}

export function useClientReady() {
  const store = useMemo(() => {
    const state = { ready: false };
    const listeners = new Set<() => void>();

    return {
      subscribe: (callback: () => void) => {
        listeners.add(callback);
        state.ready = true;
        queueMicrotask(() => callback());

        return () => {
          listeners.delete(callback);
        };
      },
      getSnapshot: () => state.ready,
      getServerSnapshot: () => false,
    };
  }, []);

  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
}

/**
 * State yang membaca localStorage setelah hydration selesai. Render pertama
 * memakai fallback yang sama dengan server agar tidak memicu hydration mismatch.
 */
function usePersistentCollection<T>(
  key: string,
  fallback: T,
): [T, Dispatch<SetStateAction<T>>, boolean] {
  const isClient = useSyncExternalStore(
    subscribeToClient,
    getClientSnapshot,
    getServerSnapshot,
  );

  const stored = useMemo(() => {
    if (!isClient) return fallback;
    if (isApiMode()) return fallback;
    return readStored(key, fallback);
  }, [fallback, isClient, key]);

  const [override, setOverride] = useState<T | null>(null);
  const value = override ?? stored;
  const storedRef = useRef(stored);
  useEffect(() => {
    storedRef.current = stored;
  }, [stored]);

  const setValue = useCallback<Dispatch<SetStateAction<T>>>(
    (action) => {
      setOverride((current) => {
        const base = current ?? storedRef.current;

        return typeof action === "function"
          ? (action as (previous: T) => T)(base)
          : action;
      });
    },
    [],
  );

  return [value, setValue, isClient];
}

/* ------------------------------------------------------------------ */
/*  Turunan stok dari master produk                                   */
/* ------------------------------------------------------------------ */

function productToStockItem(product: Product): StockItem {
  const category: StockItem["category"] =
    product.kategori === "Ban"
      ? "Mobil"
      : product.subKategori === "Velg"
        ? "Velg"
        : "Aksesori";

  const size =
    product.kategori === "Ban"
      ? [product.ukuranTapak, product.ukuranTinggi, product.ring]
          .filter(Boolean)
          .join(" ")
      : [product.ukuran, product.ring].filter(Boolean).join(" ");

  return {
    id: product.id,
    name: product.namaBarang,
    brand: product.merekBan || product.merekProduk || product.supplier,
    size: size || "-",
    category,
    price: product.standarPrice || product.hargaModalToko || 0,
    stock: product.stok,
    minStock: 4,
    sold: 0,
  };
}

/* ------------------------------------------------------------------ */
/*  Context & Provider                                                */
/* ------------------------------------------------------------------ */

const DataContext = createContext<GlobalData | undefined>(undefined);

export function DataProvider({ children }: { children: ReactNode }) {
  const [kpis, setKpis, clientKpis] = usePersistentCollection(
    STORAGE_KEYS.kpis,
    EMPTY_KPIS,
  );

  const [customersRaw, setCustomersRaw, clientCustomers] = usePersistentCollection(
    STORAGE_KEYS.customers,
    EMPTY_CUSTOMERS,
  );

  const [suppliersRaw, setSuppliersRaw, clientSuppliers] = usePersistentCollection(
    STORAGE_KEYS.suppliers,
    EMPTY_SUPPLIERS,
  );

  const [productsRaw, setProductsRaw, clientProducts] = usePersistentCollection(
    STORAGE_KEYS.products,
    EMPTY_PRODUCTS,
  );

  const apiMode = isApiMode();

  const [rolesRaw, setRolesRaw, clientRoles] = usePersistentCollection(
    STORAGE_KEYS.roles,
    apiMode ? EMPTY_ROLES : defaultRoles,
  );

  const [rolePermissionsRaw, setRolePermissionsRaw, clientPermissions] =
    usePersistentCollection(
      STORAGE_KEYS.permissions,
      apiMode ? EMPTY_ROLE_PERMISSIONS : defaultPermissions,
    );

  const [usersRaw, setUsersRaw, clientUsers] = usePersistentCollection(
    STORAGE_KEYS.users,
    apiMode ? EMPTY_USERS : seedUsers,
  );

  const [selloutsRaw, setSelloutsRaw, clientSellouts] = usePersistentCollection(
    STORAGE_KEYS.sellouts,
    EMPTY_SELLOUTS,
  );

  const [movementsRaw, setMovementsRaw, clientMovements] = usePersistentCollection(
    STORAGE_KEYS.movements,
    EMPTY_MOVEMENTS,
  );

  const [dailySpendsRaw, setDailySpendsRaw, clientDailySpends] =
    usePersistentCollection(STORAGE_KEYS.dailySpends, EMPTY_DAILY_SPENDS);

  const [tradesRaw, setTradesRaw, clientTrades] = usePersistentCollection(
    STORAGE_KEYS.trades,
    EMPTY_TRADES,
  );

  const [financeStoresRaw, setFinanceStoresRaw, clientFinanceStores] =
    usePersistentCollection(STORAGE_KEYS.financeStores, EMPTY_FINANCE_STORES);

  const [storesRaw, setStoresRaw, clientStores] = usePersistentCollection(
    STORAGE_KEYS.stores,
    apiMode ? EMPTY_STORES : defaultStores,
  );

  const [paymentsRaw, setPaymentsRaw, clientPayments] = usePersistentCollection(
    STORAGE_KEYS.payments,
    EMPTY_PAYMENTS,
  );

  const [servicesRaw, setServicesRaw, clientServices] = usePersistentCollection(
    STORAGE_KEYS.services,
    EMPTY_SERVICES,
  );

  const [libraryCarsRaw, setLibraryCarsRaw, clientLibraryCars] =
    usePersistentCollection(STORAGE_KEYS.libraryCars, EMPTY_LIBRARY_CARS);

  const [communitiesRaw, setCommunitiesRaw, clientCommunities] =
    usePersistentCollection(STORAGE_KEYS.communities, EMPTY_COMMUNITIES);

  const [discountsRaw, setDiscountsRaw, clientDiscounts] = usePersistentCollection(
    STORAGE_KEYS.discounts,
    EMPTY_DISCOUNTS,
  );

  const [purchaseOrdersRaw, setPurchaseOrdersRaw, clientPurchaseOrders] =
    usePersistentCollection(
      STORAGE_KEYS.purchaseOrders,
      EMPTY_PURCHASE_ORDERS,
    );

  const [receiptsRaw, setReceiptsRaw, clientReceipts] = usePersistentCollection(
    STORAGE_KEYS.receipts,
    EMPTY_RECEIPTS,
  );

  const apiStore = useAppStore();

  const makeApiSetter = useCallback(
    <K extends SyncSliceName>(
      slice: K,
      staticSetter: Dispatch<SetStateAction<typeof apiStore[K]>>,
    ): Dispatch<SetStateAction<typeof apiStore[K]>> =>
      (action) => {
        if (apiMode) {
          useAppStore.getState().setSlice(slice, action);
          return;
        }
        staticSetter(action);
      },
    [apiMode],
  );

  const setCustomers = useMemo(() => makeApiSetter("customers", setCustomersRaw), [makeApiSetter, setCustomersRaw]);
  const setSuppliers = useMemo(() => makeApiSetter("suppliers", setSuppliersRaw), [makeApiSetter, setSuppliersRaw]);
  const setProducts = useMemo(() => makeApiSetter("products", setProductsRaw), [makeApiSetter, setProductsRaw]);
  const setUsers = useMemo(() => makeApiSetter("users", setUsersRaw), [makeApiSetter, setUsersRaw]);
  const setSellouts = useMemo(() => makeApiSetter("sellouts", setSelloutsRaw), [makeApiSetter, setSelloutsRaw]);
  const setMovements = useMemo(() => makeApiSetter("movements", setMovementsRaw), [makeApiSetter, setMovementsRaw]);
  const setDailySpends = useMemo(() => makeApiSetter("dailySpends", setDailySpendsRaw), [makeApiSetter, setDailySpendsRaw]);
  const setTrades = useMemo(() => makeApiSetter("trades", setTradesRaw), [makeApiSetter, setTradesRaw]);
  const setFinanceStores = useMemo(() => makeApiSetter("financeStores", setFinanceStoresRaw), [makeApiSetter, setFinanceStoresRaw]);
  const setStores = useMemo(() => makeApiSetter("stores", setStoresRaw), [makeApiSetter, setStoresRaw]);
  const setPayments = useMemo(() => makeApiSetter("payments", setPaymentsRaw), [makeApiSetter, setPaymentsRaw]);
  const setServices = useMemo(() => makeApiSetter("services", setServicesRaw), [makeApiSetter, setServicesRaw]);
  const setLibraryCars = useMemo(() => makeApiSetter("libraryCars", setLibraryCarsRaw), [makeApiSetter, setLibraryCarsRaw]);
  const setCommunities = useMemo(() => makeApiSetter("communities", setCommunitiesRaw), [makeApiSetter, setCommunitiesRaw]);
  const setDiscounts = useMemo(() => makeApiSetter("discounts", setDiscountsRaw), [makeApiSetter, setDiscountsRaw]);
  const setPurchaseOrders = useMemo(() => makeApiSetter("purchaseOrders", setPurchaseOrdersRaw), [makeApiSetter, setPurchaseOrdersRaw]);
  const setReceipts = useMemo(() => makeApiSetter("receipts", setReceiptsRaw), [makeApiSetter, setReceiptsRaw]);

  const setRoles = useCallback<Dispatch<SetStateAction<string[]>>>(
    (action) => {
      if (apiMode) {
        useAppStore.getState().setRoles(action);
        return;
      }
      setRolesRaw(action);
    },
    [apiMode, setRolesRaw],
  );

  const setRolePermissions = useCallback<Dispatch<SetStateAction<RolePermission[]>>>(
    (action) => {
      if (apiMode) {
        useAppStore.getState().setRolePermissions(action);
        return;
      }
      setRolePermissionsRaw(action);
    },
    [apiMode, setRolePermissionsRaw],
  );

  const customers = apiMode ? apiStore.customers : customersRaw;
  const suppliers = apiMode ? apiStore.suppliers : suppliersRaw;
  const products = apiMode ? apiStore.products : productsRaw;
  const roles = apiMode ? apiStore.roles : rolesRaw;
  const rolePermissions = apiMode ? apiStore.rolePermissions : rolePermissionsRaw;
  const users = apiMode ? apiStore.users : usersRaw;
  const sellouts = apiMode ? apiStore.sellouts : selloutsRaw;
  const movements = apiMode ? apiStore.movements : movementsRaw;
  const dailySpends = apiMode ? apiStore.dailySpends : dailySpendsRaw;
  const trades = apiMode ? apiStore.trades : tradesRaw;
  const financeStores = apiMode ? apiStore.financeStores : financeStoresRaw;
  const stores = apiMode ? apiStore.stores : storesRaw;
  const payments = apiMode ? apiStore.payments : paymentsRaw;
  const services = apiMode ? apiStore.services : servicesRaw;
  const libraryCars = apiMode ? apiStore.libraryCars : libraryCarsRaw;
  const communities = apiMode ? apiStore.communities : communitiesRaw;
  const discounts = apiMode ? apiStore.discounts : discountsRaw;
  const purchaseOrders = apiMode ? apiStore.purchaseOrders : purchaseOrdersRaw;
  const receipts = apiMode ? apiStore.receipts : receiptsRaw;
  const apiLoaded = apiMode ? apiStore.apiLoaded : true;

  useEffect(() => {
    if (!apiMode) return;
    void useAppStore.getState().loadFromApi();

    const onStoreEvent = () => {
      void useAppStore.getState().loadFromApi();
    };
    window.addEventListener(STORE_EVENT, onStoreEvent);
    return () => {
      window.removeEventListener(STORE_EVENT, onStoreEvent);
    };
  }, [apiMode]);

  useEffect(() => {
    if (!apiMode || typeof window === "undefined") return;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let needsCatchUp = false;

    // Sambung otomatis: saat baru login, server restart, atau koneksi putus.
    const connect = () => {
      if (closed) return;
      if (!getAccessToken()) {
        needsCatchUp = true;
        retry = setTimeout(connect, 2000);
        return;
      }
      try {
        ws = new WebSocket(getWebSocketUrl());
      } catch {
        retry = setTimeout(connect, 5000);
        return;
      }
      ws.onopen = () => {
        // Event yang terlewat selama terputus diambil ulang.
        if (needsCatchUp) {
          useAppStore.getState().refreshFromEvent("");
          reloadPosSettings(true).catch(() => {});
        }
        needsCatchUp = false;
      };
      ws.onmessage = (message) => {
        if (closed) return;
        // Ambil ulang hanya data yang terpengaruh event ini (bukan semua endpoint).
        let eventType = "";
        try {
          const parsed: { type?: string } = JSON.parse(String(message.data));
          eventType = typeof parsed.type === "string" ? parsed.type : "";
        } catch {
          eventType = "";
        }
        if (eventType === "connected") return;
        if (eventType === "store-pos") {
          reloadPosSettings(true).catch(() => {});
          return;
        }
        useAppStore.getState().refreshFromEvent(eventType);
      };
      ws.onclose = () => {
        if (closed) return;
        needsCatchUp = true;
        retry = setTimeout(connect, 3000);
      };
    };

    connect();

    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, [apiMode]);

  const transactions = useMemo(
    () => sellouts.map(selloutToTransaction),
    [sellouts],
  );

  const stockItems = useMemo(
    () => products.map(productToStockItem),
    [products],
  );

  const storeNames = useMemo(
    () => stores.map((store) => store.storeName),
    [stores],
  );

  const clientReady = useClientReady();

  const hydrated =
    clientReady &&
    apiLoaded &&
    clientKpis &&
    clientCustomers &&
    clientSuppliers &&
    clientProducts &&
    clientRoles &&
    clientPermissions &&
    clientUsers &&
    clientSellouts &&
    clientMovements &&
    clientDailySpends &&
    clientTrades &&
    clientFinanceStores &&
    clientStores &&
    clientPayments &&
    clientServices &&
    clientLibraryCars &&
    clientCommunities &&
    clientDiscounts &&
    clientPurchaseOrders &&
    clientReceipts;

  const storeNameIndexRef = useRef(new Map<string, string>());

  /* Sinkron rename store: nama store berubah -> semua data yang memakainya ikut berubah */
  useEffect(() => {
    if (!hydrated) return;

    // Mode API: nama lama diingat di memori saja (bukan cache browser), supaya
    // data usang di browser tidak pernah menulis ulang data di database.
    let renames: Map<string, string>;

    if (apiMode) {
      renames = collectStoreRenames(stores, storeNameIndexRef.current);

      for (const store of stores) {
        storeNameIndexRef.current.set(store.id, store.storeName);
      }
    } else {
      renames = collectStoreRenames(stores, readStoreNameIndex());
      writeStoreNameIndex(stores);
    }

    if (renames.size === 0) return;

    setUsers((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.store);

        return renamed ? { ...item, store: renamed } : item;
      }),
    );

    setSellouts((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.store);

        return renamed ? { ...item, store: renamed } : item;
      }),
    );

    setMovements((previous) =>
      mapIfChanged(previous, (item) => {
        const source = renames.get(item.sourceStore);
        const destination = renames.get(item.destinationStore);

        if (!source && !destination) return item;

        return {
          ...item,
          sourceStore: source ?? item.sourceStore,
          destinationStore: destination ?? item.destinationStore,
        };
      }),
    );

    setDailySpends((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.store);

        return renamed ? { ...item, store: renamed } : item;
      }),
    );

    setTrades((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.store);

        return renamed ? { ...item, store: renamed } : item;
      }),
    );

    setFinanceStores((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.store);

        return renamed ? { ...item, store: renamed } : item;
      }),
    );

    setPurchaseOrders((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.deliverTo);

        return renamed ? { ...item, deliverTo: renamed } : item;
      }),
    );

    setDiscounts((previous) =>
      mapIfChanged(previous, (item) => {
        const renamed = renames.get(item.store);

        return renamed ? { ...item, store: renamed } : item;
      }),
    );

    if (!apiMode) renameDailyOpsStores(renames);
  }, [
    apiMode,
    hydrated,
    stores,
    setUsers,
    setSellouts,
    setMovements,
    setDailySpends,
    setTrades,
    setFinanceStores,
    setPurchaseOrders,
    setDiscounts,
  ]);

  /* Persist ke localStorage (hanya saat mode static) */
  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.kpis, JSON.stringify(kpis));
  }, [apiMode, hydrated, kpis]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.customers, JSON.stringify(customers));
  }, [apiMode, customers, hydrated]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.suppliers, JSON.stringify(suppliers));
  }, [apiMode, hydrated, suppliers]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.products, JSON.stringify(products));
  }, [apiMode, hydrated, products]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.roles, JSON.stringify(roles));
  }, [apiMode, hydrated, roles]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(
      STORAGE_KEYS.permissions,
      JSON.stringify(rolePermissions),
    );
  }, [apiMode, hydrated, rolePermissions]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(users));
  }, [apiMode, hydrated, users]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.sellouts, JSON.stringify(sellouts));
  }, [apiMode, hydrated, sellouts]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.movements, JSON.stringify(movements));
  }, [apiMode, hydrated, movements]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.dailySpends, JSON.stringify(dailySpends));
  }, [apiMode, dailySpends, hydrated]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.trades, JSON.stringify(trades));
  }, [apiMode, hydrated, trades]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(
      STORAGE_KEYS.financeStores,
      JSON.stringify(financeStores),
    );
  }, [apiMode, financeStores, hydrated]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.stores, JSON.stringify(stores));
  }, [apiMode, hydrated, stores]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.payments, JSON.stringify(payments));
  }, [apiMode, hydrated, payments]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.services, JSON.stringify(services));
  }, [apiMode, hydrated, services]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(
      STORAGE_KEYS.libraryCars,
      JSON.stringify(libraryCars),
    );
  }, [apiMode, hydrated, libraryCars]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(
      STORAGE_KEYS.communities,
      JSON.stringify(communities),
    );
  }, [apiMode, communities, hydrated]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.discounts, JSON.stringify(discounts));
  }, [apiMode, discounts, hydrated]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(
      STORAGE_KEYS.purchaseOrders,
      JSON.stringify(purchaseOrders),
    );
  }, [apiMode, hydrated, purchaseOrders]);

  useEffect(() => {
    if (!hydrated || apiMode) return;
    localStorage.setItem(STORAGE_KEYS.receipts, JSON.stringify(receipts));
  }, [apiMode, hydrated, receipts]);

  return (
    <DataContext.Provider
      value={{
        stockItems,
        transactions,
        kpis,
        setKpis,
        customers,
        setCustomers,
        suppliers,
        setSuppliers,
        products,
        setProducts,
        roles,
        setRoles,
        rolePermissions,
        setRolePermissions,
        users,
        setUsers,
        sellouts,
        setSellouts,
        movements,
        setMovements,
        dailySpends,
        setDailySpends,
        trades,
        setTrades,
        financeStores,
        setFinanceStores,
        stores,
        setStores,
        storeNames,
        payments,
        setPayments,
        services,
        setServices,
        libraryCars,
        setLibraryCars,
        communities,
        setCommunities,
        discounts,
        setDiscounts,
        purchaseOrders,
        setPurchaseOrders,
        receipts,
        setReceipts,
        hydrated,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  const mounted = useClientMounted();

  if (!context) {
    throw new Error("useData harus digunakan di dalam DataProvider");
  }

  // Mode API: HTML dari server selalu kosong, sedangkan store di browser bisa
  // sudah terisi saat bagian halaman ini baru di-hydrate. Render pertama harus
  // sama dengan server agar tidak "Hydration failed".
  return useMemo<GlobalData>(() => {
    if (mounted || !isApiMode()) return context;

    return {
      ...context,
      stockItems: [],
      transactions: [],
      kpis: EMPTY_KPIS,
      customers: EMPTY_CUSTOMERS,
      suppliers: EMPTY_SUPPLIERS,
      products: EMPTY_PRODUCTS,
      roles: EMPTY_ROLES,
      rolePermissions: EMPTY_ROLE_PERMISSIONS,
      users: EMPTY_USERS,
      sellouts: EMPTY_SELLOUTS,
      movements: EMPTY_MOVEMENTS,
      dailySpends: EMPTY_DAILY_SPENDS,
      trades: EMPTY_TRADES,
      financeStores: EMPTY_FINANCE_STORES,
      stores: EMPTY_STORES,
      storeNames: [],
      payments: EMPTY_PAYMENTS,
      services: EMPTY_SERVICES,
      libraryCars: EMPTY_LIBRARY_CARS,
      communities: EMPTY_COMMUNITIES,
      discounts: EMPTY_DISCOUNTS,
      purchaseOrders: EMPTY_PURCHASE_ORDERS,
      receipts: EMPTY_RECEIPTS,
      hydrated: false,
    };
  }, [context, mounted]);
}