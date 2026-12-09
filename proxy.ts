import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  normalizeHostname,
  readTenantCookie,
  resolveRequestedTenant,
  resolveTenant,
} from "@/lib/tenant";

/**
 * Berjalan di server sebelum halaman dirender.
 * - www.domain.com -> domain.com (satu alamat resmi per website)
 * - menandai tenant yang melayani request lewat header x-tenant-id
 */
export function proxy(request: NextRequest) {
  const rawHost =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "";

  const hostname = normalizeHostname(rawHost);

  if (rawHost.trim().toLowerCase().startsWith("www.")) {
    const target = request.nextUrl.clone();

    target.hostname = hostname;

    return NextResponse.redirect(target, 308);
  }

  const requested = request.nextUrl.searchParams.get("tenant");
  const resolved = resolveTenant(
    hostname,
    requested ?? readTenantCookie(request.headers.get("cookie")),
  );

  const response = NextResponse.next();

  response.headers.set("x-tenant-id", resolved.id);

  if (requested && resolveRequestedTenant(requested)) {
    response.cookies.set("wk_tenant", resolved.id, {
      path: "/",
      sameSite: "lax",
    });
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)",
  ],
};