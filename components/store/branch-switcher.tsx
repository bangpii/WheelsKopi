"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { RadarErrorPage } from "@/components/error/radar-error";
import { useCurrentUser } from "@/lib/use-current-user";
import { useIsAdministrator } from "@/lib/permissions";
import { isGenericTenantHost, tenantOrigin } from "@/lib/tenant";
import type { Tenant, TenantId } from "@/lib/tenant";
import { useTenant } from "@/lib/use-tenant";

interface IssueResponse {
  message?: string;
  token?: string;
}

/**
 * Logika perpindahan website cabang untuk Administrator/Owner.
 * Token handoff diterbitkan lewat /api/handoff lalu sesi dipulihkan di /handoff.
 */
export function useTenantHandoff() {
  const isAdministrator = useIsAdministrator();
  const currentTenant = useTenant();
  const user = useCurrentUser();
  const [openingId, setOpeningId] = useState<TenantId | null>(null);
  const [unavailable, setUnavailable] = useState<Tenant | null>(null);
  const [error, setError] = useState("");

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

  const openTenant = async (tenant: Tenant) => {
    setError("");

    if (!isAdministrator) return;

    if (tenant.id === currentTenant.id) return;

    if (tenant.status !== "live") {
      setUnavailable(tenant);

      return;
    }

    const { protocol, hostname, port } = window.location;
    const origin = tenantOrigin(tenant, protocol, hostname, port);

    if (!origin) {
      setUnavailable(tenant);

      return;
    }

    setOpeningId(tenant.id);

    try {
      const response = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: tenant.id,
          source: currentTenant.id,
          email: user.email,
          name: user.name,
          role: user.role,
          brand: {
            name: tenant.name,
            subtitle: tenant.subtitle,
            logo: tenant.logo,
            themeColor: tenant.themeColor,
          },
        }),
      });

      const data: IssueResponse = await response.json();

      if (!response.ok || !data.token) {
        setError(data.message ?? "Gagal membuka website cabang.");
        setOpeningId(null);

        return;
      }

      const handoff = new URL("/handoff", origin);

      if (isGenericTenantHost(hostname)) {
        handoff.searchParams.set("tenant", tenant.id);
      }

      handoff.hash = `token=${data.token}`;

      // Pindah ke domain lain (bukan route internal), jadi bukan router.push.
      window.location.assign(handoff.toString());
    } catch {
      setError("Tidak dapat terhubung ke server. Coba lagi.");
      setOpeningId(null);
    }
  };

  return {
    currentTenant,
    openingId,
    unavailable,
    error,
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
