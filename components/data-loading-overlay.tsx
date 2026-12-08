"use client";

import { useEffect } from "react";

import { useAppStore } from "@/lib/store/app-store";

interface DataLoadingOverlayProps {
  message?: string;
}

/**
 * Overlay pemuatan data awal dari backend.
 *
 * Hanya tampil selama `apiLoaded` masih false (pemuatan pertama kali setelah
 * sesi aktif). Setelah data selesai dimuat, overlay tidak muncul lagi walau ada
 * refresh data dari aksi lain.
 */
export function DataLoadingOverlay({
  message = "Mengambil Data",
}: DataLoadingOverlayProps) {
  const apiLoaded = useAppStore((state) => state.apiLoaded);

  useEffect(() => {
    if (apiLoaded) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [apiLoaded]);

  if (apiLoaded) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/60 backdrop-blur-md"
    >
      <div className="flex flex-col items-center gap-4">
        <div
          aria-hidden="true"
          className="morph-square size-10 bg-foreground"
        />
        <p className="text-sm font-medium tracking-wide text-foreground/70">
          {message}
        </p>
      </div>
    </div>
  );
}
