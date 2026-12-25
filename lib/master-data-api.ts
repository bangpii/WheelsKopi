"use client";

import { fetchJson, getActiveBranchStoreId } from "@/lib/api";

type TenantKind = "pusat" | "cabang";

type RawStore = {
  id: string;
  tenant_id?: string | null;
  tenant_slug?: string | null;
};

type RawCategory = {
  id: string;
  tenant_id?: string | null;
  name: string;
  slug: string;
  kind?: string | null;
  sort_order?: number | null;
};

type RawBrand = {
  id: string;
  tenant_id?: string | null;
  kind?: string | null;
  name: string;
  sort_order?: number | null;
};

type RawBrandType = {
  id: string;
  brand_id: string;
  name: string;
  sort_order?: number | null;
};

type RawRing = {
  id: string;
  tenant_id?: string | null;
  size: string;
  sort_order?: number | null;
};

type ListResponse<T> = { data: T[]; total: number };
type RowResponse<T> = { data: T };

export type MasterDataBundle = {
  otherCategories: string[];
  sortedCategories: string[];
  banData: Record<string, string[]>;
  ringData: string[];
  brandIds: Record<string, string>;
  typeIds: Record<string, string>;
  ringIds: Record<string, string>;
  otherCategoryIds: Record<string, string>;
  sortedCategoryIds: Record<string, string>;
};

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function order(row: { sort_order?: number | null }): number {
  return typeof row.sort_order === "number" ? row.sort_order : 0;
}

function byOrderThenName<T extends { name: string; sort_order?: number | null }>(a: T, b: T): number {
  return order(a) - order(b) || a.name.localeCompare(b.name);
}

function slugify(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-") || "kategori"
  );
}

/**
 * Menentukan tenant database yang sedang dikelola.
 *
 * - Website pusat tanpa cabang terpilih memakai tenant "pusat".
 * - Website pusat yang sedang membuka cabang memakai tenant cabang tersebut.
 * - Website cabang selalu memakai tenant cabangnya sendiri.
 */
export async function resolveMasterTenantId(siteId: string, kind: TenantKind): Promise<string> {
  const response = await fetchJson<{ stores?: RawStore[] }>("/api/v1/stores?limit=500");
  const stores = response.stores ?? [];

  if (kind === "pusat") {
    const active = getActiveBranchStoreId();
    if (active) {
      const branch = stores.find((store) => store.id === active);
      if (branch?.tenant_id) return branch.tenant_id;
    }
  }

  const match = stores.find((store) => {
    const slug = str(store.tenant_slug);
    return slug === siteId || slug.startsWith(`${siteId}-`);
  });

  return str(match?.tenant_id);
}

/** Buang nama kembar (data lama per tenant yang belum digabung). */
function uniqueBy<T>(rows: T[], key: (row: T) => string): T[] {
  return [...new Map(rows.map((row) => [key(row).trim().toLowerCase(), row])).values()];
}

export async function loadMasterData(): Promise<MasterDataBundle> {
  const [categories, brands, types, rings] = await Promise.all([
    fetchJson<ListResponse<RawCategory>>("/api/v1/product-categories?limit=500"),
    fetchJson<ListResponse<RawBrand>>("/api/v1/product-brands?limit=500"),
    fetchJson<ListResponse<RawBrandType>>("/api/v1/product-brand-types?limit=500"),
    fetchJson<ListResponse<RawRing>>("/api/v1/product-rings?limit=500"),
  ]);

  // Daftar bersama pusat dan semua cabang: tidak disaring per tenant.
  const tenantCategories = categories.data ?? [];
  const tenantBrands = (brands.data ?? []).filter((row) => !row.kind || row.kind === "Ban");
  const tenantRings = uniqueBy(rings.data ?? [], (row) => row.size);

  const others = uniqueBy(
    tenantCategories.filter((row) => (row.kind ?? "Others") === "Others"),
    (row) => row.name,
  ).sort(byOrderThenName);
  const sorted = uniqueBy(
    tenantCategories.filter((row) => row.kind === "Sorted"),
    (row) => row.name,
  ).sort(byOrderThenName);

  tenantBrands.sort(byOrderThenName);

  const typesByBrand = new Map<string, RawBrandType[]>();
  for (const type of types.data ?? []) {
    const list = typesByBrand.get(type.brand_id) ?? [];
    list.push(type);
    typesByBrand.set(type.brand_id, list);
  }

  const banData: Record<string, string[]> = {};
  const brandIds: Record<string, string> = {};
  const typeIds: Record<string, string> = {};

  for (const brand of tenantBrands) {
    const brandTypes = (typesByBrand.get(brand.id) ?? []).sort(byOrderThenName);
    const names = (banData[brand.name] ??= []);
    brandIds[brand.name] ??= brand.id;

    for (const type of brandTypes) {
      if (names.includes(type.name)) continue;
      names.push(type.name);
      typeIds[`${brand.name}::${type.name}`] = type.id;
    }
  }

  const ringList = [...tenantRings].sort(
    (a, b) => order(a) - order(b) || Number(a.size) - Number(b.size) || a.size.localeCompare(b.size),
  );

  return {
    otherCategories: others.map((row) => row.name),
    sortedCategories: sorted.map((row) => row.name),
    banData,
    ringData: ringList.map((row) => row.size),
    brandIds,
    typeIds,
    ringIds: Object.fromEntries(ringList.map((row) => [row.size, row.id])),
    otherCategoryIds: Object.fromEntries(others.map((row) => [row.name, row.id])),
    sortedCategoryIds: Object.fromEntries(sorted.map((row) => [row.name, row.id])),
  };
}

export async function createBrand(tenantId: string, name: string): Promise<string> {
  const response = await fetchJson<RowResponse<RawBrand>>("/api/v1/product-brands", {
    method: "POST",
    body: JSON.stringify({ tenant_id: tenantId, kind: "Ban", name }),
  });

  return response.data.id;
}

export async function createBrandType(brandId: string, name: string): Promise<void> {
  await fetchJson("/api/v1/product-brand-types", {
    method: "POST",
    body: JSON.stringify({ brand_id: brandId, name }),
  });
}

export async function updateBrand(id: string, name: string): Promise<void> {
  await fetchJson(`/api/v1/product-brands/${id}`, {
    method: "PUT",
    body: JSON.stringify({ name }),
  });
}

export async function deleteBrand(id: string): Promise<void> {
  await fetchJson(`/api/v1/product-brands/${id}`, { method: "DELETE" });
}

export async function updateBrandType(id: string, name: string): Promise<void> {
  await fetchJson(`/api/v1/product-brand-types/${id}`, {
    method: "PUT",
    body: JSON.stringify({ name }),
  });
}

export async function deleteBrandType(id: string): Promise<void> {
  await fetchJson(`/api/v1/product-brand-types/${id}`, { method: "DELETE" });
}

export async function createRing(tenantId: string, size: string): Promise<void> {
  await fetchJson("/api/v1/product-rings", {
    method: "POST",
    body: JSON.stringify({ tenant_id: tenantId, size }),
  });
}

export async function updateRing(id: string, size: string): Promise<void> {
  await fetchJson(`/api/v1/product-rings/${id}`, {
    method: "PUT",
    body: JSON.stringify({ size }),
  });
}

export async function deleteRing(id: string): Promise<void> {
  await fetchJson(`/api/v1/product-rings/${id}`, { method: "DELETE" });
}

export async function createCategory(
  tenantId: string,
  kind: "Others" | "Sorted",
  name: string,
): Promise<void> {
  await fetchJson("/api/v1/product-categories", {
    method: "POST",
    body: JSON.stringify({ tenant_id: tenantId, name, slug: slugify(name), kind }),
  });
}

export async function updateCategory(id: string, name: string): Promise<void> {
  await fetchJson(`/api/v1/product-categories/${id}`, {
    method: "PUT",
    body: JSON.stringify({ name, slug: slugify(name) }),
  });
}

export async function deleteCategory(id: string): Promise<void> {
  await fetchJson(`/api/v1/product-categories/${id}`, { method: "DELETE" });
}
