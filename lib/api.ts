"use client";

import { readTenantCookie, resolveTenant } from "@/lib/tenant";
import { redirectToServerError } from "@/lib/server-error";
import { announceSessionEnded } from "@/lib/session-idle";

const API_BASE =
  typeof process !== "undefined" && process.env.NEXT_PUBLIC_API_URL
    ? process.env.NEXT_PUBLIC_API_URL
    : "http://localhost:8088";

export type DataMode = "api" | "static";

export const DATA_MODE: DataMode =
  typeof process !== "undefined" && process.env.NEXT_PUBLIC_DATA_MODE === "static"
    ? "static"
    : "api";

export function isApiMode(): boolean {
  return DATA_MODE === "api";
}

export const ACCESS_TOKEN_KEY = "wheelskopi_access_token";
export const REFRESH_TOKEN_KEY = "wheelskopi_refresh_token";
export const DAILY_OPS_UNLOCK_KEY = "wheelskopi_daily_ops_unlock_token";
export const BRANCH_STORE_KEY = "wheelskopi_branch_store";

export function getAccessToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function getRefreshToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAuthTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } catch {
    // Penyimpanan browser diblokir.
  }
}

export function clearAuthTokens(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
    window.localStorage.removeItem(DAILY_OPS_UNLOCK_KEY);
    window.localStorage.removeItem(BRANCH_STORE_KEY);
  } catch {
    // Penyimpanan browser diblokir.
  }
}

/** Cabang yang sedang dibuka admin pusat (kosong berarti kembali ke pusat). */
export function getActiveBranchStoreId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(BRANCH_STORE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setActiveBranchStoreId(storeId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (storeId) {
      window.localStorage.setItem(BRANCH_STORE_KEY, storeId);
    } else {
      window.localStorage.removeItem(BRANCH_STORE_KEY);
    }
  } catch {
    // Penyimpanan browser diblokir.
  }
}

/**
 * Hanya website pusat yang boleh mengirim konteks cabang. Website cabang
 * selalu memakai database cabangnya sendiri, apa pun isi localStorage.
 */
function isPusatTenant(): boolean {
  if (typeof window === "undefined") return false;

  const fromQuery = new URLSearchParams(window.location.search).get("tenant");
  const requested = fromQuery || readTenantCookie(document.cookie);

  return resolveTenant(window.location.hostname, requested).kind === "pusat";
}

export function getDailyOpsUnlockToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(DAILY_OPS_UNLOCK_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveDailyOpsUnlockToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DAILY_OPS_UNLOCK_KEY, token);
  } catch {
    // Penyimpanan browser diblokir.
  }
}

export function getWebSocketUrl(): string {
  return API_BASE.replace(/^http/i, "ws").replace(/\/+$/, "") + "/ws";
}

/**
 * Cek cepat apakah backend hidup. Endpoint /api/v1/ping bersifat publik dan
 * tidak menyentuh database, jadi cocok untuk heartbeat.
 */
export async function pingApi(timeoutMs = 8000): Promise<boolean> {
  if (typeof window === "undefined") return true;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {};
    if (API_BASE.includes("ngrok")) {
      headers["ngrok-skip-browser-warning"] = "1";
    }

    const res = await fetch(`${API_BASE}/api/v1/ping`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
      headers,
    });

    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

type ErrorBody = {
  error?: string;
  code?: string;
  field?: string;
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly field?: string;

  constructor(message: string, code: string, status: number, field?: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

let refreshPromise: Promise<string | null> | null = null;

/** Izin singkat hasil OTP registrasi barang; hanya disimpan di memori. */
let otpGrant = { value: "", expiresAt: 0 };

export function setOtpGrant(value: string, ttlSeconds: number): void {
  otpGrant = { value, expiresAt: Date.now() + ttlSeconds * 1000 };
}

async function tryRefreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refresh = getRefreshToken();
  if (!refresh) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: refresh }),
      });
      if (!res.ok) {
        if (res.status !== 401) return null;
        const body = (await res.json().catch(() => ({}))) as ErrorBody;
        if (body.code !== "session_idle") {
          // Tab lain bisa saja baru merotasi refresh token; beri waktu sebentar.
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (getRefreshToken() !== refresh) return getAccessToken() || null;
        }
        announceSessionEnded(body.code === "session_idle" ? "idle" : "expired");
        return null;
      }
      const data = (await res.json()) as AuthResult;
      if (data.accessToken && data.refreshToken) {
        saveAuthTokens(data.accessToken, data.refreshToken);
        return data.accessToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
  allowRefresh = true,
  conflictRetry = 0,
): Promise<T> {
  const activeToken = token ?? getAccessToken();
  const headersList = new Headers(init.headers);
  if (!headersList.has("Content-Type") && !(init.body instanceof FormData)) {
    headersList.set("Content-Type", "application/json");
  }
  // Lewati halaman warning ngrok (free plan) saat backend diekspos via ngrok.
  if (API_BASE.includes("ngrok")) {
    headersList.set("ngrok-skip-browser-warning", "1");
  }

  // Admin pusat yang sedang membuka cabang mengirim konteks cabang ke backend.
  // Website cabang tidak pernah mengirim header ini.
  const branchStore = isPusatTenant() ? getActiveBranchStoreId() : "";
  if (branchStore) {
    headersList.set("X-Branch-Store", branchStore);
  }

  if (otpGrant.value && Date.now() < otpGrant.expiresAt) {
    headersList.set("X-OTP-Grant", otpGrant.value);
  }

  if (activeToken) {
    headersList.set("Authorization", `Bearer ${activeToken}`);
  }

  let res: Response;

  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: headersList,
    });
  } catch (error) {
    // Fetch bisa gagal karena halaman berpindah/refresh atau request dibatalkan,
    // padahal server hidup. Redirect hanya bila server benar-benar tidak menjawab.
    const aborted = error instanceof DOMException && error.name === "AbortError";

    if (!aborted && !(await pingApi(4000))) {
      // Backend/laptop mati atau tunnel putus: tampilkan halaman Server Error 500.
      redirectToServerError();
    }

    throw error;
  }

  // Ngrok/proxy mengembalikan 502/503/504 saat backend di baliknya tidak hidup.
  // Respons JSON berarti backend kita sendiri yang menjawab (mis. database_unready),
  // itu error aplikasi biasa, bukan server mati.
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    const isAppJson = (res.headers.get("content-type") ?? "").includes("application/json");

    if (!isAppJson && !(await pingApi(4000))) {
      redirectToServerError();
    }
  }

  if (
    res.status === 401 &&
    allowRefresh &&
    !token &&
    !path.startsWith("/api/v1/auth/login") &&
    !path.startsWith("/api/v1/auth/refresh")
  ) {
    const nextToken = await tryRefreshAccessToken();
    if (nextToken) {
      return fetchJson<T>(path, init, nextToken, false);
    }
  }

  if (!res.ok) {
    let body: ErrorBody = {};

    try {
      // SAFETY: response body diharapkan JSON objek; jika bukan, tangkap dan biarkan kosong.
      body = (await res.json()) as ErrorBody;
    } catch {
      // Biarkan body kosong bila response bukan JSON.
    }

    if (body.code === "session_idle") announceSessionEnded("idle");

    // Bentrok tulis bersamaan di database cabang (SQLSTATE 40001): transaksinya
    // sudah dibatalkan PostgreSQL, jadi request yang sama aman dikirim ulang.
    const retryable =
      (init.method ?? "GET") !== "POST" || path.startsWith("/api/v1/transactions/");
    if (conflictRetry < 3 && retryable && body.error?.includes("SQLSTATE 40001")) {
      await new Promise((resolve) => setTimeout(resolve, 200 * (conflictRetry + 1)));
      return fetchJson<T>(path, init, token, allowRefresh, conflictRetry + 1);
    }

    throw new ApiError(
      body.error ?? "Terjadi kesalahan pada server.",
      body.code ?? "request_error",
      res.status,
      body.field,
    );
  }

  if (res.status === 204) {
    // SAFETY: respons 204 tidak ada body; mengembalikan undefined secara aman.
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") ?? "";

  // SAFETY: bila content-type bukan JSON, mengembalikan undefined alih-alih memaksa parse JSON.
  if (!contentType.includes("application/json")) {
    // SAFETY: content-type bukan JSON, tidak ada body yang dapat diparse.
    return undefined as T;
  }

  // SAFETY: content-type sudah diverifikasi di atas sebagai application/json.
  return (await res.json()) as T;
}

export { fetchJson, API_BASE };

interface MediaUploadResponse {
  result?: {
    secure_url?: string;
    url?: string;
  };
}

/** Unggah file ke Cloudinary lewat backend; mengembalikan URL permanen. */
export async function uploadMedia(
  file: File,
  resourceType: "image" | "video" | "raw" | "auto" = "image",
): Promise<string> {
  const body = new FormData();

  body.append("file", file);
  body.append("resource_type", resourceType);

  const data = await fetchJson<MediaUploadResponse>("/api/v1/media/upload", {
    method: "POST",
    body,
  });
  const url = data.result?.secure_url ?? data.result?.url;

  if (!url) {
    throw new ApiError("Upload berhasil tetapi URL file tidak diterima.", "upload_failed", 502);
  }

  return url;
}

export async function revealUserPassword(userId: string, password: string): Promise<string> {
  const data = await fetchJson<{ password?: string }>(`/api/v1/users/${userId}/password/reveal`, {
    method: "POST",
    body: JSON.stringify({ password }),
  });
  if (!data?.password) {
    throw new ApiError("Password tidak tersedia.", "password_unavailable", 409);
  }
  return data.password;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  username: string;
  role: string;
  store?: string;
  tenant?: string;
  photo?: string;
  status: string;
}

export interface AuthResult {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
  /** Detik tanpa aktivitas sebelum auto logout. */
  idleTimeout?: number;
}

export async function postLogin(
  email: string,
  password: string,
  tenant?: string,
): Promise<AuthResult> {
  const payload: { email: string; password: string; tenant?: string } = {
    email,
    password,
  };

  if (tenant) payload.tenant = tenant;

  return fetchJson<AuthResult>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function postLoginOtp(
  email: string,
  code: string,
  tenant: string,
): Promise<AuthResult> {
  return fetchJson<AuthResult>("/api/v1/auth/login/otp", {
    method: "POST",
    body: JSON.stringify({ email, code, tenant }),
  });
}

export async function postResendLoginOtp(email: string): Promise<void> {
  await fetchJson<void>("/api/v1/auth/login/otp/resend", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

/** ID akun yang terblokir (hanya untuk Administrator/Owner). */
export async function getLockedUserIds(): Promise<string[]> {
  const data = await fetchJson<{ ids?: string[] }>("/api/v1/auth/locks");
  return data?.ids ?? [];
}

export async function unlockUser(userId: string): Promise<void> {
  await fetchJson<void>(`/api/v1/auth/locks/${userId}/unlock`, { method: "POST" });
}

export async function postRegisterAdmin(payload: {
  name: string;
  email: string;
  username: string;
  phone: string;
  password: string;
}): Promise<AuthResult> {
  return fetchJson<AuthResult>("/api/v1/auth/register-admin", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function postRefresh(
  refreshToken: string,
): Promise<AuthResult> {
  return fetchJson<AuthResult>("/api/v1/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });
}

export async function postLogout(refreshToken: string): Promise<void> {
  await fetchJson<void>("/api/v1/auth/logout", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });
}

export async function getSetupStatus(): Promise<{
  adminExists: boolean;
  needsSetup: boolean;
}> {
  return fetchJson<{ adminExists: boolean; needsSetup: boolean }>(
    "/api/v1/auth/setup-status",
    { method: "GET" },
  );
}

export async function getMe(
  accessToken: string,
): Promise<{ user: AuthUser }> {
  return fetchJson<{ user: AuthUser }>("/api/v1/auth/me", {
    method: "GET",
  }, accessToken);
}
/** Cek / minta persetujuan Supervisor untuk harga di bawah modal. */
export async function postPriceApproval(body: Record<string, unknown>): Promise<string[]> {
  const res = await fetchJson<{ needed: string[] }>("/api/v1/transactions/sellouts/price-approval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.needed ?? [];
}

export interface AccountCapital {
  store: string;
  account: string;
  amount: number;
}

/** Modal disetor per akun (hanya Owner). */
export async function getAccountCapitals(): Promise<AccountCapital[]> {
  const res = await fetchJson<{ items: AccountCapital[] }>("/api/v1/account-capitals");
  return res.items ?? [];
}

export async function putAccountCapital(entry: AccountCapital): Promise<void> {
  await fetchJson("/api/v1/account-capitals", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  });
}
