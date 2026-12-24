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

  const title = `${tenant.name} | ERP Dashboard`;
  const icon = tenant.logo || "/logo.png";

  // Judul tab dan ikon browser mengikuti nama serta logo toko. Next bisa
  // menulis ulang <head> saat pindah halaman, jadi perubahan diawasi.
  useEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title;

      const links = document.querySelectorAll<HTMLLinkElement>(
        'link[rel~="icon"], link[rel="apple-touch-icon"]',
      );

      for (const link of links) {
        if (link.getAttribute("href") === icon) continue;

        link.removeAttribute("type");
        link.removeAttribute("sizes");
        link.setAttribute("href", icon);
      }
    };

    apply();

    const observer = new MutationObserver(apply);

    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["href"],
    });

    return () => observer.disconnect();
  }, [title, icon]);

  return null;
}
