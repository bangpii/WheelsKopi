/**
 * Cek di server apakah website cabang masih punya toko di database pusat.
 * Dipakai oleh proxy.ts.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8088";

/**
 * true hanya bila backend memastikan cabang tidak ada. Mode static, backend
 * mati, atau respons error dianggap "masih ada" supaya website tidak ikut
 * tertutup saat ada gangguan.
 */
export async function isBranchDeleted(tenantId: string): Promise<boolean> {
  if (tenantId === "pusat" || process.env.NEXT_PUBLIC_DATA_MODE === "static") {
    return false;
  }

  try {
    const response = await fetch(
      `${API_BASE}/api/v1/public/tenant?slug=${encodeURIComponent(tenantId)}`,
      {
        cache: "no-store",
        headers: { "ngrok-skip-browser-warning": "true" },
        signal: AbortSignal.timeout(3000),
      },
    );

    if (!response.ok) return false;

    const body: { tenant?: object | null } = await response.json();

    return body.tenant === null;
  } catch {
    return false;
  }
}
