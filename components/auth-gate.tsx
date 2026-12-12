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

interface AuthGateProps {
  children: ReactNode;
}

/** Halaman yang boleh dibuka tanpa login (menerima sesi Administrator dari website lain). */
// const PUBLIC_PATHS = ["/handoff"];
const PUBLIC_PATHS = ["/handoff", "/pelanggan", "/server-error"];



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

  const isPublicPath = PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  const isGuest = status === "guest" && !isPublicPath;

  // Belum login: semua halaman diarahkan ke dashboard ("/") yang menampilkan form login.
  useEffect(() => {
    if (isGuest && pathname !== "/") {
      router.replace("/");
    }
  }, [isGuest, pathname, router]);

  // Kunci scroll halaman di belakang modal login.
  useEffect(() => {
    if (!isGuest) {
      return;
    }

    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = "";
    };
  }, [isGuest]);

  const showLogin = isGuest && pathname === "/";
  const hideContent = isGuest && pathname !== "/";

  let wrapperClass: string | undefined;

  if (showLogin) {
    wrapperClass = "pointer-events-none max-h-screen overflow-hidden select-none";
  } else if (hideContent) {
    wrapperClass = "invisible";
  }

  // children selalu dirender (termasuk saat server/hydration) agar halaman tetap
  // ikut prerender; saat belum login, isinya dikunci (inert) sebagai latar modal.
  return (
    <>
      <div
        inert={isGuest}
        aria-hidden={isGuest ? true : undefined}
        className={wrapperClass}
      >
        {children}
      </div>
      {showLogin && <LoginModal users={users} />}
      {status === "authed" && <DataLoadingOverlay />}
    </>
  );
}