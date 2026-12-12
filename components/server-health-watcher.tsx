"use client";

import { useEffect } from "react";
import { isApiMode, pingApi } from "@/lib/api";
import { redirectToServerError, SERVER_ERROR_PATH } from "@/lib/server-error";

const PING_INTERVAL_MS = 25_000;

/**
 * Heartbeat kecil yang memantau backend. Begitu backend (server di laptop)
 * tidak menjawab, pengguna langsung diarahkan ke halaman Server Error 500.
 */
export function ServerHealthWatcher() {
  useEffect(() => {
    if (!isApiMode()) return;

    let cancelled = false;

    const check = async () => {
      if (cancelled) return;
      if (window.location.pathname === SERVER_ERROR_PATH) return;

      if (await pingApi()) return;

      // Satu percobaan ulang cepat agar gangguan sesaat tidak langsung redirect.
      if (cancelled || (await pingApi())) return;
      if (cancelled) return;

      redirectToServerError();
    };

    void check();
    const timer = setInterval(() => {
      void check();
    }, PING_INTERVAL_MS);

    const handleOnline = () => {
      void check();
    };
    window.addEventListener("online", handleOnline);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  return null;
}
