/**
 * Username usulan dari email: bagian sebelum "@", hanya karakter yang
 * diterima backend (a-z, 0-9, titik, garis bawah, strip), 3-32 karakter.
 * Bila sudah dipakai, diberi angka: budi, budi2, budi3, ...
 */
export function usernameFromEmail(email: string, taken: string[] = []): string {
  const local = email
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 28);

  if (!local) return "";

  const base = local.length < 3 ? `${local}user` : local;
  const used = new Set(taken.map((value) => value.trim().toLowerCase()));
  let candidate = base;

  for (let index = 2; used.has(candidate); index += 1) {
    candidate = `${base}${index}`;
  }

  return candidate;
}
