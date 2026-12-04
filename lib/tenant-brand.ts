import type { TenantBrand } from "@/lib/tenant";
import { normalizeThemeColor } from "@/lib/tenant-theme";

const BRAND_KEY_PREFIX = "wheelskopi_v7_tenant_brand:";

const BRAND_EVENT = "wheelskopi-tenant-brand-change";

function brandKey(tenantId: string) {
  return `${BRAND_KEY_PREFIX}${tenantId}`;
}

/** Simpan identitas website cabang yang dibawa lewat handoff. */
export function saveTenantBrand(tenantId: string, brand: TenantBrand) {
  try {
    localStorage.setItem(brandKey(tenantId), JSON.stringify(brand));
  } catch {
    return;
  }

  window.dispatchEvent(new Event(BRAND_EVENT));
}

/** String mentah brand; dipakai useSyncExternalStore agar snapshot stabil. */
export function readTenantBrandRaw(tenantId: string): string {
  if (typeof window === "undefined") return "";

  try {
    return localStorage.getItem(brandKey(tenantId)) ?? "";
  } catch {
    return "";
  }
}

export function parseTenantBrand(raw: string): TenantBrand | null {
  if (!raw) return null;

  try {
    // SAFETY: value hanya ditulis oleh saveTenantBrand().
    const parsed = JSON.parse(raw) as Partial<TenantBrand>;

    if (!parsed.name) return null;

    return {
      name: String(parsed.name),
      subtitle: String(parsed.subtitle ?? ""),
      logo: parsed.logo ? String(parsed.logo) : undefined,
      themeColor: normalizeThemeColor(parsed.themeColor),
    };
  } catch {
    return null;
  }
}

export function subscribeTenantBrand(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(BRAND_EVENT, callback);

  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(BRAND_EVENT, callback);
  };
}
