/**
 * Token serah-terima sesi Administrator antar website (pusat <-> cabang).
 *
 * localStorage tidak dibagi antar domain, jadi Administrator yang pindah dari
 * wheelskopi.com ke kokowheels.com membawa token bertanda tangan (HMAC-SHA256)
 * yang berlaku 60 detik dan hanya valid untuk website tujuan.
 *
 * Hanya dipakai di server (route handler).
 */

import { hasFullAccessRole } from "@/lib/auth";
import { normalizeHostname } from "@/lib/tenant";
import type { TenantBrand, TenantId } from "@/lib/tenant";
import { normalizeThemeColor } from "@/lib/tenant-theme";

export const HANDOFF_TTL_MS = 60_000;

export interface HandoffPayload {
  email: string;
  name: string;
  role: string;
  /** Website asal. */
  from: TenantId;
  /** Website tujuan; token ditolak di website lain. */
  aud: TenantId;
  /** Identitas website tujuan agar cabang baru langsung memakai nama/logo Store. */
  brand?: TenantBrand;
  /** Kedaluwarsa (epoch ms). */
  exp: number;
}

const DEV_SECRET = "wheelskopi-dev-only-handoff-secret";

/** Production wajib mengisi HANDOFF_SECRET; null berarti fitur dimatikan. */
export function getHandoffSecret(): string | null {
  const secret = process.env.HANDOFF_SECRET;

  if (secret) return secret;

  return process.env.NODE_ENV === "production" ? null : DEV_SECRET;
}

/** Hostname website yang menerima request ini (menghormati reverse proxy). */
export function requestHostname(headers: Headers): string {
  const raw = headers.get("x-forwarded-host") ?? headers.get("host") ?? "";

  return normalizeHostname(raw);
}

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(Buffer.from(value, "base64url"));
}

export async function signHandoff(
  payload: HandoffPayload,
  secret: string,
): Promise<string> {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importKey(secret);

  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  );

  return `${body}.${toBase64Url(signature)}`;
}

/** Mengembalikan payload jika tanda tangan valid, belum kedaluwarsa, dan role akses penuh. */
export async function verifyHandoff(
  token: string,
  secret: string,
): Promise<HandoffPayload | null> {
  const [body, signature, extra] = token.split(".");

  if (!body || !signature || extra !== undefined) return null;

  const key = await importKey(secret);

  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromBase64Url(signature),
    new TextEncoder().encode(body),
  );

  if (!valid) return null;

  let decoded: Partial<HandoffPayload>;

  try {
    decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const payload: HandoffPayload = {
    email: String(decoded.email ?? ""),
    name: String(decoded.name ?? ""),
    role: String(decoded.role ?? ""),
    from: decoded.from ?? "pusat",
    aud: decoded.aud ?? "pusat",
    exp: Number(decoded.exp ?? 0),
  };

  if (decoded.brand?.name) {
    payload.brand = {
      name: String(decoded.brand.name),
      subtitle: String(decoded.brand.subtitle ?? ""),
      logo: decoded.brand.logo ? String(decoded.brand.logo) : undefined,
      themeColor: normalizeThemeColor(decoded.brand.themeColor),
    };
  }

  if (!payload.email || payload.exp < Date.now()) return null;

  if (!hasFullAccessRole(payload.role)) return null;

  return payload;
}