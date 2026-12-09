import { NextResponse } from "next/server";
import { hasFullAccessRole } from "@/lib/auth";
import {
  HANDOFF_TTL_MS,
  getHandoffSecret,
  requestHostname,
  signHandoff,
} from "@/lib/handoff";
import {
  findTenant,
  readTenantCookie,
  resolveTenant,
  slugifyTenantId,
} from "@/lib/tenant";
import type { TenantBrand } from "@/lib/tenant";
import { normalizeThemeColor } from "@/lib/tenant-theme";

interface IssueBody {
  target: string;
  source?: string;
  email: string;
  name: string;
  role: string;
  brand?: {
    name?: string;
    subtitle?: string;
    logo?: string;
    themeColor?: string;
  };
}

function reject(message: string, status: number) {
  return NextResponse.json({ message }, { status });
}

function parseBrand(value: IssueBody["brand"]): TenantBrand | undefined {
  if (!value) return undefined;

  const name = String(value.name ?? "").trim();

  if (!name) return undefined;

  const logo = String(value.logo ?? "");

  return {
    name,
    subtitle: String(value.subtitle ?? "").trim(),
    logo: logo.startsWith("data:image/") && logo.length <= 600_000 ? logo : undefined,
    themeColor: normalizeThemeColor(value.themeColor),
  };
}

/**
 * Administrator/Owner di website A meminta token untuk pindah ke website B.
 * Target boleh website bawaan maupun cabang baru yang sudah live.
 */
export async function POST(request: Request) {
  const secret = getHandoffSecret();

  if (!secret) {
    return reject("Layanan perpindahan website belum dikonfigurasi.", 500);
  }

  let body: Partial<IssueBody>;

  try {
    body = await request.json();
  } catch {
    return reject("Permintaan tidak valid.", 400);
  }

  const email = String(body.email ?? "").trim();
  const role = String(body.role ?? "");

  if (!email || !hasFullAccessRole(role)) {
    return reject("Hanya Administrator atau Owner yang dapat berpindah website.", 403);
  }

  const requested =
    String(body.source ?? "").trim() ||
    new URL(request.url).searchParams.get("tenant") ||
    readTenantCookie(request.headers.get("cookie"));
  const source = resolveTenant(requestHostname(request.headers), requested);
  const rawTarget = String(body.target ?? "").trim();
  const targetId = rawTarget ? slugifyTenantId(rawTarget) : "";
  const knownTarget = targetId ? findTenant(targetId) : undefined;

  if (
    !targetId ||
    targetId === source.id ||
    (knownTarget && knownTarget.status !== "live")
  ) {
    return reject("Website tujuan tidak tersedia.", 409);
  }

  const token = await signHandoff(
    {
      email,
      name: String(body.name ?? ""),
      role,
      from: source.id,
      aud: targetId,
      brand: parseBrand(body.brand),
      exp: Date.now() + HANDOFF_TTL_MS,
    },
    secret,
  );

  return NextResponse.json({ token });
}