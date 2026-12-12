"use client";

export const SERVER_ERROR_PATH = "/server-error";

const RETURN_PATH_KEY = "wheelskopi_server_error_return";

let redirecting = false;

/**
 * Arahkan pengguna ke halaman Server Error 500 ketika backend tidak dapat
 * dihubungi. Path asal disimpan agar bisa dibuka lagi setelah server hidup.
 */
export function redirectToServerError(): void {
  if (typeof window === "undefined") return;
  if (redirecting) return;
  if (window.location.pathname === SERVER_ERROR_PATH) return;

  redirecting = true;

  try {
    const returnPath = `${window.location.pathname}${window.location.search}`;
    window.sessionStorage.setItem(RETURN_PATH_KEY, returnPath);
  } catch {
    // sessionStorage bisa diblokir; abaikan.
  }

  window.location.replace(SERVER_ERROR_PATH);
}

/** Ambil path asal (sekali pakai) untuk kembali setelah server pulih. */
export function consumeServerErrorReturnPath(): string {
  if (typeof window === "undefined") return "/";

  try {
    const value = window.sessionStorage.getItem(RETURN_PATH_KEY);
    window.sessionStorage.removeItem(RETURN_PATH_KEY);

    if (value && value.startsWith("/") && !value.startsWith(SERVER_ERROR_PATH)) {
      return value;
    }
  } catch {
    // sessionStorage bisa diblokir; abaikan.
  }

  return "/";
}
