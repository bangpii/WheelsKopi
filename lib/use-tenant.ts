"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import {
  DEFAULT_TENANT,
  readTenantCookie,
  resolveTenant,
  slugifyTenantId,
  tenantFromStore,
  tenantIdFromLoginPath,
} from "@/lib/tenant";
import {
  parseTenantBrand,
  readTenantBrandRaw,
  subscribeTenantBrand,
} from "@/lib/tenant-brand";
import { useClientMounted } from "@/lib/use-client-mounted";
import { normalizeThemeColor } from "@/lib/tenant-theme";

const noopSubscribe = () => () => {};

let cachedKey = "";

let cachedTenant = DEFAULT_TENANT;

function getRequestedTenantId() {
  // Alamat /<nama>/login tidak punya ?tenant= di browser.
  const fromPath = tenantIdFromLoginPath(window.location.pathname);

  if (fromPath) return fromPath;

  const fromQuery = new URLSearchParams(window.location.search).get("tenant");

  if (fromQuery) return fromQuery;

  return readTenantCookie(document.cookie);
}

function getClientSnapshot() {
  const hostname = window.location.hostname;
  const requested = getRequestedTenantId();
  const key = `${hostname}|${requested ?? ""}`;

  if (key !== cachedKey) {
    cachedKey = key;
    cachedTenant = resolveTenant(hostname, requested);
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
  const mounted = useClientMounted();
  const apiMode = isApiMode();

  const [publicTenant, setPublicTenant] = useState<{
    store_name?: string;
    logo_file?: string;
    theme_color?: string;
    website_status?: string;
  } | null>(null);

  useEffect(() => {
    if (!apiMode || hostTenant.id === "pusat") return;
    let cancelled = false;
    void fetchJson<{
      tenant?: {
        store_name?: string;
        logo_file?: string;
        theme_color?: string;
        website_status?: string;
      } | null;
    }>(`/api/v1/public/tenant?slug=${encodeURIComponent(hostTenant.id)}`, {
      method: "GET",
    })
      .then((res) => {
        if (!cancelled && res?.tenant) {
          setPublicTenant(res.tenant);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiMode, hostTenant.id]);

  const brandRaw = useSyncExternalStore(
    subscribeTenantBrand,
    () => readTenantBrandRaw(hostTenant.id),
    () => "",
  );

  return useMemo(() => {
    // Samakan dengan server sampai halaman selesai dipasang di browser.
    if (!mounted) return hostTenant;

    const store = stores.find(
      (entry) =>
        slugifyTenantId(entry.tenantId?.trim() || entry.storeName) ===
        hostTenant.id,
    );

    const tenant = store
      ? tenantFromStore(store)
      : publicTenant
        ? {
            ...hostTenant,
            name: publicTenant.store_name || hostTenant.name,
            logo: publicTenant.logo_file || hostTenant.logo,
            themeColor:
              hostTenant.kind === "cabang"
                ? normalizeThemeColor(publicTenant.theme_color) ?? hostTenant.themeColor
                : undefined,
            websiteStatus:
              publicTenant.website_status === "soon" ? ("soon" as const) : ("live" as const),
          }
        : hostTenant;

    const brand = parseTenantBrand(brandRaw);

    if (!brand) return tenant;

    // Saat mode API dan data store/publicTenant sudah ada, utamakan data terbaru dari backend.
    const preferRemoteTheme = apiMode && (Boolean(store) || Boolean(publicTenant?.theme_color));

    return {
      ...tenant,
      name: (store || publicTenant?.store_name) ? tenant.name : brand.name || tenant.name,
      subtitle: brand.subtitle || tenant.subtitle,
      logo: (store || publicTenant?.logo_file) ? tenant.logo : brand.logo || tenant.logo,
      themeColor:
        tenant.kind === "cabang"
          ? preferRemoteTheme
            ? tenant.themeColor ?? normalizeThemeColor(brand.themeColor)
            : normalizeThemeColor(brand.themeColor) ?? tenant.themeColor
          : undefined,
    };
  }, [apiMode, brandRaw, hostTenant, mounted, publicTenant, stores]);
}