import { NextResponse } from "next/server";
import { getHandoffSecret, requestHostname, verifyHandoff } from "@/lib/handoff";
import { readTenantCookie, resolveTenant } from "@/lib/tenant";

interface VerifyBody {
  token: string;
  tenant?: string;
}

function reject(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

/**
 * Website tujuan menukar token menjadi sesi. Token hanya diterima jika
 * ditujukan untuk website ini (aud), belum kedaluwarsa, dan milik Administrator/Owner.
 */
export async function POST(request: Request) {
  const secret = getHandoffSecret();

  if (!secret) {
    return reject("Layanan perpindahan website belum dikonfigurasi.", 500);
  }

  let body: Partial<VerifyBody>;

  try {
    body = await request.json();
  } catch {
    return reject("Permintaan tidak valid.", 400);
  }

  const payload = await verifyHandoff(String(body.token ?? ""), secret);
  const requested =
    String(body.tenant ?? "").trim() ||
    new URL(request.url).searchParams.get("tenant") ||
    readTenantCookie(request.headers.get("cookie"));
  const current = resolveTenant(requestHostname(request.headers), requested);

  if (!payload || payload.aud !== current.id) {
    return reject("Tautan masuk tidak valid atau sudah kedaluwarsa.", 401);
  }

  return NextResponse.json({
    session: {
      name: payload.name,
      email: payload.email,
      role: payload.role,
      photo: "",
    },
    brand: payload.brand,
  });
}