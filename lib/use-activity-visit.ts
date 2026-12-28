"use client";

import { useEffect } from "react";
import { fetchJson, getAccessToken, isApiMode } from "@/lib/api";
import { NAV_ITEMS } from "@/components/sidebar";

/** AppShell dipasang ulang di tiap halaman; jeda ini mencegah catatan ganda. */
const REPEAT_GAP_MS = 30_000;

let last = { key: "", at: 0 };

function menuLabel(pathname: string): string {
  if (pathname === "/") return "Dashboard";

  for (const item of NAV_ITEMS) {
    if (item.href === pathname) return item.label;

    const child = item.subItems?.find((sub) => sub.href === pathname);

    if (child) return `${item.label} › ${child.label}`;
  }

  return pathname;
}

/** Catat menu yang dibuka ke log aktivitas cabang (server mengabaikan pusat). */
export function useActivityVisit(pathname: string): void {
  useEffect(() => {
    const token = getAccessToken();

    if (!isApiMode() || !token || pathname.startsWith("/login")) return;

    const key = `${token}:${pathname}`;

    if (last.key === key && Date.now() - last.at < REPEAT_GAP_MS) return;

    last = { key, at: Date.now() };
    // Gagal mencatat tidak boleh mengganggu halaman.
    fetchJson("/api/v1/activity-logs/visit", {
      method: "POST",
      body: JSON.stringify({ path: pathname, label: menuLabel(pathname) }),
    }).catch(() => {});
  }, [pathname]);
}
