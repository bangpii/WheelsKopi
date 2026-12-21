/**
 * Konfigurasi multi-domain (tenant) WheelsKopi.
 *
 * Satu project melayani beberapa website. Website mana yang sedang dibuka
 * ditentukan dari hostname:
 *
 *   wheelskopi.com  -> pusat (virtual, khusus Administrator)
 *   kokowheels.com  -> cabang Koko Wheels (Medan)
 *   golden (belum)  -> cabang Golden, belum punya website
 *
 * File ini murni (tanpa React / browser API) sehingga dipakai bersama oleh
 * client, proxy.ts, dan route handler server.
 */

import { normalizeThemeColor } from "@/lib/tenant-theme";

export type TenantId = string;

/** "live" = website sudah ada, "soon" = belum ada (klik menampilkan halaman 500). */
export type TenantStatus = "live" | "soon";

export type TenantKind = "pusat" | "cabang";

export interface TenantBrand {
  name: string;
  subtitle: string;
  logo?: string;
  /** Warna tema yang dipilih untuk website cabang. */
  themeColor?: string;
}

export interface Tenant {
  id: TenantId;
  /** Nama tampilan di login, sidebar, dan pemilih cabang. */
  name: string;
  subtitle: string;
  kind: TenantKind;
  status: TenantStatus;
  /** true = hanya role Administrator/Owner yang boleh login dan membuka website ini. */
  adminOnly: boolean;
  /** Logo website dari data Store (data URL) bila ada. */
  logo?: string;
  /** Warna tema cabang; undefined = pakai tema merah bawaan. */
  themeColor?: string;
  /** Domain produksi tanpa "www". null = belum punya domain. */
  productionHost: string | null;
  /** Host untuk development lokal (*.localhost otomatis mengarah ke 127.0.0.1). */
  devHost: string;
}

export const TENANTS: Tenant[] = [
  {
    id: "pusat",
    name: "WheelsKopi",
    subtitle: "Pusat",
    kind: "pusat",
    status: "live",
    adminOnly: true,
    productionHost: "wheelskopi.com",
    devHost: "wheelskopi.localhost",
  },
  {
    id: "koko-wheels",
    name: "Koko Wheels",
    subtitle: "Cabang Medan",
    kind: "cabang",
    status: "live",
    adminOnly: false,
    productionHost: "kokowheels.com",
    devHost: "kokowheels.localhost",
  },
  {
    id: "golden",
    name: "Golden",
    subtitle: "Cabang",
    kind: "cabang",
    status: "live",
    adminOnly: false,
    productionHost: "golden.wheelskopi.com",
    devHost: "golden.localhost",
  },
];

/**
 * Host yang tidak dikenal (localhost polos, preview deployment, dll.) jatuh ke
 * pusat karena itu website paling ketat: hanya Administrator.
 */
export const DEFAULT_TENANT: Tenant = TENANTS[0];

/** Buang port dan "www." lalu huruf kecilkan. */
export function normalizeHostname(host: string): string {
  const withoutPort = host.trim().toLowerCase().split(":")[0];

  return withoutPort.startsWith("www.") ? withoutPort.slice(4) : withoutPort;
}

const DYNAMIC_TENANT_SUFFIXES = [".localhost", ".wheelskopi.com"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const dynamicTenantCache = new Map<string, Tenant>();

/** Buang aksen/spasi lalu jadikan slug subdomain yang aman. */
export function slugifyTenantId(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-") || "cabang"
  );
}

function tenantFromSlug(slug: string): Tenant | null {
  if (!slug || slug.includes(".")) return null;

  const name = slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

  return {
    id: slug,
    name: name || "Cabang",
    subtitle: "Cabang",
    kind: "cabang",
    status: "live",
    adminOnly: false,
    productionHost: `${slug}.wheelskopi.com`,
    devHost: `${slug}.localhost`,
  };
}

/**
 * Tenant dari data Store. Store pusat memakai konfigurasi pusat; cabang yang
 * sudah dikenal mempertahankan domain produksinya, sedangkan cabang baru
 * otomatis memakai subdomain dari tenantId.
 */
export function tenantFromStore(store: {
  id: string;
  storeName: string;
  tenantId?: string;
  websiteStatus?: TenantStatus;
  kota?: string;
  logoFile?: string;
  themeColor?: string;
}): Tenant {
  const rawTenantId = store.tenantId?.trim();
  const usableTenantId =
    rawTenantId && !UUID_PATTERN.test(rawTenantId) ? rawTenantId : "";
  const id = slugifyTenantId(usableTenantId || store.storeName);

  const known = findTenant(id);
  const base = known ?? tenantFromSlug(id) ?? DEFAULT_TENANT;
  const isPusat = base.kind === "pusat";

  return {
    ...base,
    id,
    name: store.storeName.trim() || base.name,
    subtitle:
      store.kota?.trim()
        ? `Cabang ${store.kota.trim()}`
        : isPusat
          ? "Pusat"
          : base.subtitle,
    status: store.websiteStatus ?? base.status,
    adminOnly: isPusat,
    logo: store.logoFile || undefined,
    // Pusat selalu memakai tema merah bawaan, apa pun warna yang tersimpan.
    themeColor: isPusat ? undefined : normalizeThemeColor(store.themeColor),
  };
}

/**
 * Nama di URL login yang berbeda dari ID tenant. ID tenant (dipakai database
 * dan hak akses) tidak berubah; hanya tulisan di alamatnya.
 */
const ID_BY_URL_NAME: Record<string, TenantId> = {
  wheelskopi: "pusat",
  kokowheels: "koko-wheels",
};

export function tenantIdFromUrlName(name: string): TenantId {
  const slug = slugifyTenantId(name);

  return ID_BY_URL_NAME[slug] ?? slug;
}

/** Alamat login sebuah tenant, mis. /kokowheels/login. */
export function loginPathFor(id: TenantId): string {
  const urlName = Object.keys(ID_BY_URL_NAME).find(
    (name) => ID_BY_URL_NAME[name] === id,
  );

  return `/${encodeURIComponent(urlName ?? id)}/login`;
}

/** ID tenant dari path /<nama>/login; null bila path bukan bentuk itu. */
export function tenantIdFromLoginPath(pathname: string): TenantId | null {
  const match = pathname.match(/^\/([^/]+)\/login\/?$/);

  return match ? tenantIdFromUrlName(match[1]) : null;
}

/** Tenant eksplisit dari ?tenant= / cookie; null jika tidak diisi. */
export function resolveRequestedTenant(value?: string | null): Tenant | null {
  const slug = value?.trim() ? slugifyTenantId(value) : "";

  if (!slug) return null;

  return findTenant(slug) ?? tenantFromSlug(slug);
}

export function readTenantCookie(cookieHeader?: string | null): string | null {
  if (!cookieHeader) return null;

  const match = cookieHeader.match(/(?:^|;\s*)wk_tenant=([^;]+)/);

  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Simpan tenant aktif di cookie. Dipakai saat berpindah website pada host
 * generik (mis. *.vercel.app) agar konteks tenant ikut saat navigasi internal.
 */
export function writeTenantCookie(id: string) {
  if (typeof document === "undefined") return;

  document.cookie = `wk_tenant=${encodeURIComponent(id)}; path=/; SameSite=Lax`;
}

/**
 * Hapus pilihan tenant agar host generik kembali ke pusat (default).
 * Mencegah tema/judul cabang "nyangkut" setelah kembali ke pusat.
 */
export function clearTenantCookie() {
  if (typeof document === "undefined") return;

  document.cookie = "wk_tenant=; path=/; Max-Age=0; SameSite=Lax";
}

export function resolveTenant(
  host: string,
  requestedTenant?: string | null,
): Tenant {
  const hostname = normalizeHostname(host);

  const match = TENANTS.find(
    (tenant) =>
      tenant.productionHost === hostname || tenant.devHost === hostname,
  );

  if (match) return match;

  const suffix = DYNAMIC_TENANT_SUFFIXES.find((entry) =>
    hostname.endsWith(entry),
  );

  if (suffix) {
    const cached = dynamicTenantCache.get(hostname);

    if (cached) return cached;

    const tenant =
      tenantFromSlug(hostname.slice(0, -suffix.length)) ?? DEFAULT_TENANT;

    dynamicTenantCache.set(hostname, tenant);

    return tenant;
  }

  // Host umum (Vercel/ngrok/localhost polos) memakai ?tenant= atau cookie.
  return resolveRequestedTenant(requestedTenant) ?? DEFAULT_TENANT;
}

export function findTenant(id: string): Tenant | undefined {
  return TENANTS.find((tenant) => tenant.id === id);
}

export function isDevHostname(host: string): boolean {
  const hostname = normalizeHostname(host);

  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.endsWith(".localhost")
  );
}

/** Host yang tidak punya subdomain tenant (mis. *.vercel.app atau ngrok). */
export function isGenericTenantHost(host: string): boolean {
  const hostname = normalizeHostname(host);

  if (!hostname || isDevHostname(hostname)) return false;

  const known = TENANTS.some(
    (tenant) =>
      tenant.productionHost === hostname || tenant.devHost === hostname,
  );

  if (known) return false;

  return !DYNAMIC_TENANT_SUFFIXES.some((suffix) =>
    hostname.endsWith(suffix),
  );
}

/**
 * Origin website sebuah tenant, mengikuti lingkungan yang sedang dipakai
 * (produksi -> https://kokowheels.com, lokal -> http://kokowheels.localhost:3000).
 * null jika tenant belum punya website.
 */
export function tenantOrigin(
  tenant: Tenant,
  protocol: string,
  currentHost: string,
  port: string,
): string | null {
  if (tenant.status !== "live") return null;

  if (isGenericTenantHost(currentHost)) {
    const suffix = port ? `:${port}` : "";

    return `${protocol}//${normalizeHostname(currentHost)}${suffix}`;
  }

  if (isDevHostname(currentHost)) {
    const suffix = port ? `:${port}` : "";

    return `${protocol}//${tenant.devHost}${suffix}`;
  }

  if (!tenant.productionHost) return null;

  return `${protocol}//${tenant.productionHost}`;
}