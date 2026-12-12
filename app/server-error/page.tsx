"use client";

import { useEffect } from "react";
import { RadarErrorPage } from "@/components/error/radar-error";
import { isApiMode, pingApi } from "@/lib/api";
import { consumeServerErrorReturnPath } from "@/lib/server-error";

const RECOVERY_INTERVAL_MS = 10_000;

export default function ServerErrorPage() {
  useEffect(() => {
    if (!isApiMode()) return;

    let cancelled = false;

    const timer = setInterval(async () => {
      if (cancelled) return;

      if (await pingApi()) {
        window.location.replace(consumeServerErrorReturnPath());
      }
    }, RECOVERY_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const handleRetry = async () => {
    if (await pingApi()) {
      window.location.replace(consumeServerErrorReturnPath());
      return;
    }

    window.location.reload();
  };

  return (
    <RadarErrorPage
      code="500"
      title="Terjadi kesalahan server"
      description="Server WheelsKopi tidak dapat dihubungi. Pastikan backend di laptop sudah menyala dan koneksi internet stabil. Halaman ini akan terbuka otomatis setelah server kembali hidup."
      onRetry={handleRetry}
      showReload
    />
  );
}
