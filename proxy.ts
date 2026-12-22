import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  normalizeHostname,
  readTenantCookie,
  resolveRequestedTenant,
  resolveTenant,
  tenantIdFromLoginPath,
} from "@/lib/tenant";
import { isBranchDeleted } from "@/lib/tenant-exists";

const BRANCH_NOT_FOUND_PATH = "/cabang-tidak-ditemukan";

/** Arahkan ke halaman 404 radar (components/error/radar-error.tsx). */
function branchNotFound(request: NextRequest) {
  const onErrorPage = request.nextUrl.pathname === BRANCH_NOT_FOUND_PATH;
  let response: NextResponse;

  if (onErrorPage) {
    response = NextResponse.next({ status: 404 });
  } else {
    const target = request.nextUrl.clone();

    target.pathname = BRANCH_NOT_FOUND_PATH;
    target.search = "";
    response = NextResponse.redirect(target, 307);
  }

  response.headers.set("cache-control", "no-store");
  response.cookies.set("wk_tenant", "", { path: "/", maxAge: 0, sameSite: "lax" });

  return response;
}

/**
 * Berjalan di server sebelum halaman dirender.
 * - www.domain.com -> domain.com (satu alamat resmi per website)
 * - menandai tenant yang melayani request lewat header x-tenant-id
 */
export async function proxy(request: NextRequest) {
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

  // Cabang yang sudah dihapus dari pusat tidak boleh punya website lagi.
  // Diperiksa dari subdomain, /<tenant>/login, ?tenant=, lalu cookie.
  if (!/^\/(api|_next)\//.test(request.nextUrl.pathname)) {
    const explicit =
      tenantIdFromLoginPath(request.nextUrl.pathname) ??
      resolveRequestedTenant(request.nextUrl.searchParams.get("tenant"))?.id;
    const candidates = [resolveTenant(hostname).id, explicit];

    for (const id of new Set(candidates)) {
      if (id && (await isBranchDeleted(id))) return branchNotFound(request);
    }

    const saved = resolveRequestedTenant(
      readTenantCookie(request.headers.get("cookie")),
    )?.id;

    // Cookie lama menunjuk cabang terhapus: buang, lalu muat ulang sebagai pusat.
    if (!explicit && saved && (await isBranchDeleted(saved))) {
      const reload = NextResponse.redirect(request.nextUrl);

      reload.cookies.set("wk_tenant", "", { path: "/", maxAge: 0, sameSite: "lax" });

      return reload;
    }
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

  // Halaman stok mekanik hanya ada di website cabang; pusat membalas 404.
  const mechanicOnPusat =
    resolved.kind === "pusat" && request.nextUrl.pathname === "/mekanik";
  const response = mechanicOnPusat
    ? NextResponse.rewrite(new URL("/halaman-tidak-ada", request.url))
    : NextResponse.next();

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