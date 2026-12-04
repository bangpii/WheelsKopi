"use client";

const API_BASE =
  typeof process !== "undefined" && process.env.NEXT_PUBLIC_API_URL
    ? process.env.NEXT_PUBLIC_API_URL
    : "http://localhost:8088";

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

async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<T> {
  const headersList = new Headers();
  headersList.set("Content-Type", "application/json");

  if (token) {
    headersList.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: headersList,
  });

  if (!res.ok) {
    let body: ErrorBody = {};

    try {
      // SAFETY: response body diharapkan JSON objek; jika bukan, tangkap dan biarkan kosong.
      body = (await res.json()) as ErrorBody;
    } catch {
      // Biarkan body kosong bila response bukan JSON.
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
}

export async function postLogin(
  email: string,
  password: string,
): Promise<AuthResult> {
  return fetchJson<AuthResult>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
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
