import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  normalizeHostname,
  readTenantCookie,
  resolveRequestedTenant,
  resolveTenant,
  tenantIdFromLoginPath,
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

  // Dukungan URL login gaya /<tenant>/login (tanpa dynamic segment root yang konflik).
  const loginTenant = tenantIdFromLoginPath(request.nextUrl.pathname);
  if (loginTenant) {
    const target = request.nextUrl.clone();
    target.pathname = "/login";
    target.searchParams.set("tenant", loginTenant);

    const rewrite = NextResponse.rewrite(target);

    rewrite.headers.set("x-tenant-id", loginTenant);

    // Cookie menjaga cabang tetap terpilih setelah pindah ke halaman lain.
    if (loginTenant === "pusat") {
      rewrite.cookies.set("wk_tenant", "", { path: "/", maxAge: 0, sameSite: "lax" });
    } else {
      rewrite.cookies.set("wk_tenant", loginTenant, { path: "/", sameSite: "lax" });
    }

    return rewrite;
  }

  const requested = request.nextUrl.searchParams.get("tenant");
  const resolved = resolveTenant(
    hostname,
    requested ?? readTenantCookie(request.headers.get("cookie")),
  );

  const response = NextResponse.next();

  response.headers.set("x-tenant-id", resolved.id);

  if (requested && resolveRequestedTenant(requested)) {
    if (resolved.kind === "pusat") {
      // Kembali ke pusat: hapus pilihan cabang supaya URL tanpa ?tenant
      // tidak lagi mewarisi tema/judul cabang sebelumnya.
      response.cookies.set("wk_tenant", "", { path: "/", maxAge: 0, sameSite: "lax" });
    } else {
      response.cookies.set("wk_tenant", resolved.id, {
        path: "/",
        sameSite: "lax",
      });
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)",
  ],
};