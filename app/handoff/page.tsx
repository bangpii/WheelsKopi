"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, TriangleAlert } from "lucide-react";
import { landingPathForRole, saveSession } from "@/lib/auth";
import type { AuthSession } from "@/lib/auth";
import { saveTenantBrand } from "@/lib/tenant-brand";
import { useTenant } from "@/lib/use-tenant";
import {
  clearTenantCookie,
  readTenantCookie,
  resolveTenant,
  writeTenantCookie,
} from "@/lib/tenant";
import type { TenantBrand } from "@/lib/tenant";

interface VerifyResponse {
  message?: string;
  session?: AuthSession;
  brand?: TenantBrand;
}

/**
 * Halaman penerima: Administrator yang datang dari website lain membawa token
 * di fragment URL (#token=...), ditukar menjadi sesi di website ini.
 */
export default function HandoffPage() {
  const router = useRouter();
  const tenant = useTenant();
  const started = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;

    started.current = true;

    const exchange = async () => {
      const token = new URLSearchParams(window.location.hash.slice(1)).get(
        "token",
      );

      if (!token) {
        setError("Tautan masuk tidak valid.");

        return;
      }

      const requestedTenant =
        new URLSearchParams(window.location.search).get("tenant") ??
        readTenantCookie(document.cookie);
      const targetTenant = resolveTenant(
        window.location.hostname,
        requestedTenant,
      );

      try {
        const response = await fetch("/api/handoff/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, tenant: targetTenant.id }),
        });

        const data: VerifyResponse = await response.json();

        if (!response.ok || !data.session) {
          setError(data.message ?? "Tautan masuk tidak valid.");

          return;
        }

        window.history.replaceState(null, "", window.location.pathname);

        // Sinkronkan konteks tenant sebelum redirect client-side: cabang disimpan,
        // pusat menghapus cookie agar tidak mewarisi tema cabang sebelumnya.
        if (targetTenant.kind === "pusat") {
          clearTenantCookie();
        } else {
          writeTenantCookie(targetTenant.id);
        }

        if (data.brand) saveTenantBrand(targetTenant.id, data.brand);

        saveSession(data.session);
        router.replace(landingPathForRole(data.session.role));
      } catch {
        setError("Tidak dapat terhubung ke server. Coba lagi.");
      }
    };

    void exchange();
  }, [router]);

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-background px-5 py-12">
      <div className="liquid-glass rise-in w-full max-w-md rounded-3xl p-8 text-center">
        {error ? (
          <>
            <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
              <TriangleAlert className="size-7" />
            </span>
            <h1 className="font-display mt-5 text-xl font-semibold tracking-tight">
              Gagal membuka {tenant.name}
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {error}
            </p>
            <button
              type="button"
              onClick={() => router.replace("/")}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
            >
              Ke halaman login
            </button>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto size-8 animate-spin text-primary" />
            <h1 className="font-display mt-5 text-xl font-semibold tracking-tight">
              Membuka {tenant.name}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Menyiapkan sesi Administrator...
            </p>
          </>
        )}
      </div>
    </main>
  );
}