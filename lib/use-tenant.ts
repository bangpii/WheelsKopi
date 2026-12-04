"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useData } from "@/lib/context/data-context";
import {
  DEFAULT_TENANT,
  resolveTenant,
  slugifyTenantId,
  tenantFromStore,
} from "@/lib/tenant";
import {
  parseTenantBrand,
  readTenantBrandRaw,
  subscribeTenantBrand,
} from "@/lib/tenant-brand";
import { normalizeThemeColor } from "@/lib/tenant-theme";

const noopSubscribe = () => () => {};

let cachedHostname = "";

let cachedTenant = DEFAULT_TENANT;

function getClientSnapshot() {
  const hostname = window.location.hostname;

  if (hostname !== cachedHostname) {
    cachedHostname = hostname;
    cachedTenant = resolveTenant(hostname);
  }

  return cachedTenant;
}

const getServerSnapshot = () => DEFAULT_TENANT;

/**
 * Website (tenant) yang sedang dibuka, ditentukan dari hostname browser.
 * Nama/logo diambil dari data Store; cabang baru yang dibuka lewat handoff
 * memakai brand yang tersimpan di origin cabang.
 */
export function useTenant() {
  const hostTenant = useSyncExternalStore(
    noopSubscribe,
    getClientSnapshot,
    getServerSnapshot,
  );

  const { stores } = useData();

  const brandRaw = useSyncExternalStore(
    subscribeTenantBrand,
    () => readTenantBrandRaw(hostTenant.id),
    () => "",
  );

  return useMemo(() => {
    const store = stores.find(
      (entry) =>
        slugifyTenantId(entry.tenantId?.trim() || entry.storeName) ===
        hostTenant.id,
    );

    const tenant = store ? tenantFromStore(store) : hostTenant;
    const brand = parseTenantBrand(brandRaw);

    if (!brand) return tenant;

    return {
      ...tenant,
      name: brand.name || tenant.name,
      subtitle: brand.subtitle || tenant.subtitle,
      logo: brand.logo || tenant.logo,
      themeColor:
        tenant.kind === "cabang"
          ? normalizeThemeColor(brand.themeColor) ?? tenant.themeColor
          : undefined,
    };
  }, [brandRaw, hostTenant, stores]);
}
