import type { UserRecord } from "@/lib/master-data";
import type { Tenant } from "@/lib/tenant";
import {
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  isApiMode,
  postLogout,
} from "@/lib/api";

/** Key sesi yang sama dengan yang dibaca ProfileMenu & checkPermission. */
export const SESSION_KEY = "wheelskopi_logged_in_user";

/** Nama event yang sama dengan writeStored() di header-tools.tsx. */
export const STORE_EVENT = "wheelskopi-store-change";

/** Role Administrator: akses penuh dan dapat mengelola Utility. */
export const ADMIN_ROLE = "Administrator";

/** Role Owner: akses penuh dan boleh masuk website pusat. */
export const OWNER_ROLE = "Owner";

export const FULL_ACCESS_ROLES = [ADMIN_ROLE, OWNER_ROLE] as const;

export function hasFullAccessRole(role: string | undefined): boolean {
  return FULL_ACCESS_ROLES.some((entry) => entry === role);
}

/** "Owner" dan "Owner <NAMA TOKO>" berdiri sendiri, bukan divisi Penjualan/Backoffice. */
export function isOwnerRole(role: string | undefined): boolean {
  return /^owner(\s|$)/i.test(role?.trim() ?? "");
}

/** Nama role untuk ditampilkan: semua Owner cukup "Owner". */
export function displayRole(role: string): string {
  return isOwnerRole(role) ? OWNER_ROLE : role;
}

/** Role Owner sesuai penempatan: pusat = "Owner", cabang = "Owner <NAMA TOKO>". */
export function ownerRoleFor(store: string, pusatStore: string): string {
  return store === pusatStore ? OWNER_ROLE : `${OWNER_ROLE} ${store.trim().replace(/\s+/g, " ").toUpperCase()}`;
}

/** Role mekanik memakai halaman kerja terpisah. */
export const MECHANIC_ROLE = "Mekanik";

/** Halaman stok khusus mekanik (hanya website cabang). */
export const MECHANIC_PATH = "/mekanik";

export function isMechanicRole(role: string | undefined): boolean {
  return role?.trim().toLowerCase() === MECHANIC_ROLE.toLowerCase();
}

export function landingPathForRole(role: string) {
  return isMechanicRole(role) ? MECHANIC_PATH : "/";
}

export interface AuthSession {
  name: string;
  email: string;
  role: string;
  photo: string;
}

export type AuthResult =
  | { ok: true; session: AuthSession }
  | { ok: false; message: string };

/** Website pusat hanya menerima Administrator, Owner, dan Owner cabang (datanya tetap dibatasi server). */
export function roleCanUseTenant(role: string, tenant: Tenant): boolean {
  return !tenant.adminOnly || hasFullAccessRole(role) || isOwnerRole(role);
}

export function authenticate(
  email: string,
  password: string,
  users: UserRecord[],
  tenant: Tenant,
): AuthResult {
  const inputEmail = email.trim().toLowerCase();

  if (!inputEmail || !password) {
    return { ok: false, message: "Email dan password wajib diisi." };
  }

  const user = users.find(
    (entry) =>
      entry.email.trim().toLowerCase() === inputEmail ||
      entry.username.trim().toLowerCase() === inputEmail,
  );

  if (!user) {
    return { ok: false, message: "Email Anda salah." };
  }

  if (!user.password || user.password !== password) {
    return { ok: false, message: "Password anda salah." };
  }

  if (!roleCanUseTenant(user.role, tenant)) {
    return { ok: false, message: tenant.kind === "pusat" ? "Anda bukan Administrator." : `Anda bukan Karyawan ${tenant.name}.` };
  }

  if (
    !hasFullAccessRole(user.role) &&
    tenant.kind === "cabang" &&
    user.store?.trim() &&
    user.store.trim() !== tenant.name.trim()
  ) {
    return { ok: false, message: `Anda bukan Karyawan ${tenant.name}.` };
  }

  if (user.status !== "Aktif") {
    return { ok: false, message: "Akun ini tidak aktif. Hubungi Administrator." };
  }

  return {
    ok: true,
    session: {
      name: user.name,
      email: user.email,
      role: user.role,
      photo: user.fotoProfile ?? "",
    },
  };
}

export function saveSession(session: AuthSession) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Penyimpanan browser diblokir; sesi tidak dapat disimpan.
  }

  window.dispatchEvent(new Event(STORE_EVENT));
}

export function clearSession() {
  if (isApiMode()) {
    const refresh = getRefreshToken();
    if (refresh) {
      void postLogout(refresh).catch(() => {});
    }
    clearAuthTokens();
  }

  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Penyimpanan browser diblokir; sesi tidak dapat dihapus.
  }

  window.dispatchEvent(new Event(STORE_EVENT));
}

/** Berlangganan perubahan sesi (login/logout, termasuk dari tab lain). */
export function subscribeSession(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(STORE_EVENT, callback);

  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORE_EVENT, callback);
  };
}

/** Isi mentah sesi di localStorage; string kosong jika tidak ada. */
export function readSessionRaw(): string {
  try {
    return localStorage.getItem(SESSION_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Email pemilik access token; string kosong bila tidak bisa dibaca. */
function tokenEmail(token: string): string {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    // SAFETY: payload JWT dari backend sendiri; hanya dipakai untuk pencocokan di UI.
    const claims = JSON.parse(atob(payload)) as { email?: string };

    return (claims.email ?? "").trim().toLowerCase();
  } catch {
    return "";
  }
}

export function isValidSession(raw: string): boolean {
  if (!raw) {
    return false;
  }

  if (isApiMode() && !getAccessToken()) {
    return false;
  }

  try {
    // SAFETY: the value is written by saveSession(); every field is optional here.
    const session = JSON.parse(raw) as { email?: string };

    if (!session.email) return false;

    if (isApiMode()) {
      const owner = tokenEmail(getAccessToken());

      // Identitas sesi dan token milik akun berbeda: minta login ulang.
      if (owner && owner !== session.email.trim().toLowerCase()) return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function parseSessionRole(raw: string | null): string | undefined {
  if (!raw) return undefined;

  try {
    // SAFETY: the value is written by saveSession(); role is optional here.
    const session = JSON.parse(raw) as { role?: string };

    return session.role;
  } catch {
    return undefined;
  }
}