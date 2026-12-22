"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LoginModal } from "../components/login-modal";
import { DataLoadingOverlay } from "./data-loading-overlay";
import { markDataBoundaryHydrated, useData } from "@/lib/context/data-context";
import {
  clearSession,
  isValidSession,
  parseSessionRole,
  readSessionRaw,
  roleCanUseTenant,
  subscribeSession,
} from "../lib/auth";
import { useTenant } from "@/lib/use-tenant";
import { loginPathFor, tenantIdFromLoginPath } from "@/lib/tenant";

interface AuthGateProps {
  children: ReactNode;
}

/** Halaman yang boleh dibuka tanpa login. */
const PUBLIC_PATHS = ["/handoff", "/pelanggan", "/server-error", "/login", "/cabang-tidak-ditemukan"];



type AuthStatus = "loading" | "guest" | "authed";

export function AuthGate({ children }: AuthGateProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { users } = useData();
  const tenant = useTenant();

  // null = belum hydration (server & render pertama), "" = belum login.
  const rawSession = useSyncExternalStore<string | null>(
    subscribeSession,
    readSessionRaw,
    () => null,
  );

  // Boundary Suspense ini sudah ter-hydrate: data localStorage boleh mulai dipakai.
  useEffect(() => {
    markDataBoundaryHydrated();
  }, []);

  // Sesi milik role yang tidak boleh memakai website ini (mis. non-Administrator
  // di wheelskopi.com, dari localStorage yang diubah manual) dianggap tidak sah.
  const roleBlocked =
    rawSession !== null &&
    isValidSession(rawSession) &&
    !roleCanUseTenant(parseSessionRole(rawSession) ?? "", tenant);

  useEffect(() => {
    if (roleBlocked) {
      clearSession();
    }
  }, [roleBlocked]);

  let status: AuthStatus = "loading";

  if (rawSession !== null) {
    status =
      isValidSession(rawSession) && !roleBlocked ? "authed" : "guest";
  }

  const isLoginPage =
    pathname === "/login" || tenantIdFromLoginPath(pathname) !== null;

  const isPublicPath = isLoginPage || PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  const isGuest = status === "guest" && !isPublicPath;

  // Belum login: arahkan ke /login (login per tenant). /login sendiri public.
  useEffect(() => {
    if (isGuest) {
      router.replace(loginPathFor(tenant.id));
    }
  }, [isGuest, router, tenant.id]);

  const showLogin = false;
  const hideContent = isGuest;

  let wrapperClass: string | undefined;

  if (hideContent) {
    wrapperClass = "invisible";
  }

  return (
    <>
      <div
        inert={isGuest}
        aria-hidden={isGuest ? true : undefined}
        className={wrapperClass}
      >
        {children}
      </div>
      {status === "authed" && <DataLoadingOverlay />}
    </>
  );
}