"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { RadarErrorPage } from "@/components/error/radar-error";
import { useIsAdministrator } from "@/lib/permissions";
import { isGenericTenantHost, tenantOrigin } from "@/lib/tenant";
import type { Tenant, TenantId } from "@/lib/tenant";
import { useTenant } from "@/lib/use-tenant";

/**
 * Perpindahan website cabang untuk Administrator/Owner.
 *
 * Setiap website punya sesi login sendiri. Membuka cabang hanya berpindah
 * alamat: akun yang sedang login di website ini TIDAK dibawa ke sana. Bila
 * website tujuan belum punya sesi, AuthGate di sana menampilkan halaman login.
 */
export function useTenantHandoff() {
  const isAdministrator = useIsAdministrator();
  const currentTenant = useTenant();
  const [openingId, setOpeningId] = useState<TenantId | null>(null);
  const [unavailable, setUnavailable] = useState<Tenant | null>(null);

  useEffect(() => {
    if (!unavailable) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUnavailable(null);
    };

    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [unavailable]);

  const openTenant = (tenant: Tenant) => {
    if (!isAdministrator) return;

    if (tenant.id === currentTenant.id) return;

    const { protocol, hostname, port } = window.location;
    const origin = tenantOrigin(tenant, protocol, hostname, port);

    if (!origin) {
      setUnavailable(tenant);

      return;
    }

    setOpeningId(tenant.id);

    const target = new URL("/", origin);

    // Host umum (Vercel/ngrok) tidak punya subdomain cabang.
    if (isGenericTenantHost(hostname)) {
      target.searchParams.set("tenant", tenant.id);
    }

    // Pindah ke domain lain (bukan route internal), jadi bukan router.push.
    window.location.assign(target.toString());
  };

  return {
    currentTenant,
    openingId,
    unavailable,
    error: "",
    openTenant,
    setUnavailable,
  };
}

interface TenantHandoffErrorProps {
  message: string;
}

export function TenantHandoffError({ message }: TenantHandoffErrorProps) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

interface TenantUnavailableOverlayProps {
  tenant: Tenant;
  onClose: () => void;
}

export function TenantUnavailableOverlay({
  tenant,
  onClose,
}: TenantUnavailableOverlayProps) {
  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-background">
      <RadarErrorPage
        code="500"
        title={`Website ${tenant.name} belum tersedia`}
        description="Website cabang ini sedang disiapkan. Silakan kembali ke halaman Store."
        showNavigation={false}
        primaryActionLabel="Kembali ke Store"
        onPrimaryAction={onClose}
      />
    </div>
  );
}
