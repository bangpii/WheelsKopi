/**
 * Catatan aktivitas untuk auto logout. Semua disimpan di localStorage supaya
 * sama di setiap tab: aktif di satu tab berarti semua tab aktif.
 */

const ACTIVITY_KEY = "wheelskopi_last_activity";
const TTL_KEY = "wheelskopi_idle_ttl";
const BEAT_KEY = "wheelskopi_last_beat";
const REASON_KEY = "wheelskopi_logout_reason";

/** Dipakai bila server belum mengirim nilainya. */
const DEFAULT_TTL_SECONDS = 15 * 60;

/** Server menolak sesi ini; detail = alasan logout. */
export const SESSION_ENDED_EVENT = "wheelskopi-session-ended";

export type LogoutReason = "idle" | "expired" | "browse";

export const LOGOUT_MESSAGES: Record<LogoutReason, string> = {
  idle: "Sesi berakhir karena tidak ada aktivitas",
  expired: "Sesi sudah berakhir. Silakan login kembali.",
  browse: "Anda dikeluarkan otomatis dan akun diblokir karena membuka menu berulang kali tanpa aktivitas kerja. Hubungi Administrator atau Owner.",
};

function read(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Penyimpanan browser diblokir.
  }
}

export const readLastActivity = () => Number(read(ACTIVITY_KEY)) || 0;
export const writeLastActivity = (at: number) => write(ACTIVITY_KEY, String(Math.round(at)));
export const readLastBeat = () => Number(read(BEAT_KEY)) || 0;
export const writeLastBeat = (at: number) => write(BEAT_KEY, String(Math.round(at)));
export const readIdleTtlMs = () => (Number(read(TTL_KEY)) || DEFAULT_TTL_SECONDS) * 1000;

export function writeIdleTtl(seconds: number | undefined): void {
  if (seconds && seconds > 0) write(TTL_KEY, String(seconds));
}

/** Dipanggil saat login berhasil: hitungan mulai dari nol. */
export function startIdleSession(ttlSeconds: number | undefined): void {
  writeIdleTtl(ttlSeconds);
  writeLastActivity(Date.now());
  writeLastBeat(Date.now());
  write(REASON_KEY, "");
}

// Alasan blokir tidak boleh tertimpa "expired" dari request lain yang menyusul.
export const setLogoutReason = (reason: LogoutReason) => {
  if (read(REASON_KEY) !== "browse") write(REASON_KEY, reason);
};

export function readLogoutMessage(): string {
  const reason = read(REASON_KEY);

  return reason === "idle" || reason === "expired" || reason === "browse" ? LOGOUT_MESSAGES[reason] : "";
}

export function announceSessionEnded(reason: LogoutReason): void {
  if (typeof window === "undefined") return;

  window.dispatchEvent(new CustomEvent<LogoutReason>(SESSION_ENDED_EVENT, { detail: reason }));
}
