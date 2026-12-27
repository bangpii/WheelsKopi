"use client";

import { useEffect, useState } from "react";
import { fetchJson, getAccessToken, isApiMode } from "@/lib/api";

// Hasil terakhir per sesi, supaya halaman tidak berkedip tiap pindah menu.
let last: { token: string; locked: boolean } | null = null;

/** null = belum diketahui. Dicek ulang tiap 15 detik dan saat tab aktif. */
export function useSelloutLock(): boolean | null {
  const [locked, setLocked] = useState<boolean | null>(null);

  useEffect(() => {
    const check = () => {
      if (!isApiMode()) {
        setLocked(false);
        return;
      }
      const token = getAccessToken();
      if (last?.token === token) setLocked(last.locked);
      fetchJson<{ locked: boolean }>("/api/v1/store-lock/status")
        .then((res) => {
          last = { token, locked: res.locked };
          setLocked(res.locked);
        })
        .catch(() => {
          // Backend tetap menolak perubahan walau status gagal dimuat.
          setLocked((current) => current ?? false);
        });
    };
    check();
    const timer = window.setInterval(check, 15_000);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, []);

  return locked;
}
