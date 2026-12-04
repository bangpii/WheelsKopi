"use client";

import { useEffect } from "react";
import { buildTenantThemeCss } from "@/lib/tenant-theme";
import { useTenant } from "@/lib/use-tenant";

const STYLE_ID = "wheelskopi-tenant-theme";

/**
 * Memasang palet Store sebagai CSS variable di website cabang.
 * Pusat dan cabang tanpa warna tetap memakai tema merah dari globals.css.
 */
export function TenantTheme() {
  const tenant = useTenant();

  const themeColor =
    tenant.kind === "cabang" ? tenant.themeColor : undefined;

  useEffect(() => {
    const existing = document.getElementById(STYLE_ID);

    if (!themeColor) {
      existing?.remove();

      return;
    }

    const style =
      existing instanceof HTMLStyleElement
        ? existing
        : document.createElement("style");

    style.id = STYLE_ID;
    style.textContent = buildTenantThemeCss(themeColor);

    if (!existing) document.head.appendChild(style);

    return () => {
      style.remove();
    };
  }, [themeColor]);

  return null;
}
