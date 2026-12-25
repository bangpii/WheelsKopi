import { fetchJson } from "@/lib/api";

/** Ambil semua baris, per 500, sampai habis. */
export async function fetchAll(path: string): Promise<Record<string, unknown>[]> {
  const rows = new Map<unknown, Record<string, unknown>>();
  for (let offset = 0; ; offset += 500) {
    const res = await fetchJson<{ data?: Record<string, unknown>[] }>(`${path}?limit=500&offset=${offset}`);
    const page = res?.data ?? [];
    const before = rows.size;
    for (const row of page) rows.set(row.id, row);
    if (page.length < 500 || rows.size === before) return Array.from(rows.values());
  }
}
