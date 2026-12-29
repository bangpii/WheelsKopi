"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { fetchJson, getAccessToken } from "@/lib/api";
import { clearSession } from "@/lib/auth";
import {
  readIdleTtlMs,
  readLastActivity,
  readLastBeat,
  SESSION_ENDED_EVENT,
  setLogoutReason,
  writeIdleTtl,
  writeLastActivity,
  writeLastBeat,
  type LogoutReason,
} from "@/lib/session-idle";
import { loginPathFor } from "@/lib/tenant";
import { useTenant } from "@/lib/use-tenant";

/** Peringatan dan jeda tanda "masih aktif": 1 menit (lebih pendek bila TTL uji pendek). */
const MAX_GAP_MS = 60_000;
const CONFIRM_TIMEOUT_MS = 5_000;

/** Hanya interaksi asli; request otomatis tidak pernah menyentuh hitungan. */
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "touchmove", "popstate"];

interface Beat {
  idleTimeout: number;
  remaining: number;
}

const gapFor = (ttl: number) => Math.min(MAX_GAP_MS, ttl / 4);

export function SessionIdleGuard() {
  const router = useRouter();
  const tenant = useTenant();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const stayRef = useRef<() => void>(() => {});

  useEffect(() => {
    let stopped = false;
    let confirming = false;
    let warning = false;
    let sentActivity = 0;
    let pointer = "";

    const logout = (reason: LogoutReason) => {
      // Tab lain mungkin sudah lebih dulu logout.
      if (stopped || !getAccessToken()) return;

      stopped = true;
      setLogoutReason(reason);
      clearSession();
      router.replace(loginPathFor(tenant.id));
    };

    /** Kirim "terakhir aktif N detik lalu"; server menyimpan yang paling baru. */
    const beat = async (): Promise<boolean> => {
      const now = Date.now();
      const activity = readLastActivity();

      writeLastBeat(now);
      sentActivity = activity;

      try {
        const res = await fetchJson<Beat>("/api/v1/auth/activity", {
          method: "POST",
          body: JSON.stringify({ idleSeconds: Math.max(0, (now - activity) / 1000) }),
        });

        writeIdleTtl(res.idleTimeout);

        // Sesi yang sama bisa lebih aktif di tempat lain (mis. website cabang).
        const serverActivity = Date.now() - (res.idleTimeout - res.remaining) * 1000;

        if (res.remaining > 0 && serverActivity > readLastActivity() + 2000) {
          writeLastActivity(serverActivity);
          sentActivity = serverActivity;
        }

        return res.remaining > 0;
      } catch {
        sentActivity = 0;

        return false;
      }
    };

    /** Waktu habis menurut browser: pastikan ke server dulu, lalu logout. */
    const expire = async () => {
      if (confirming) return;

      confirming = true;

      const alive = await Promise.race([
        beat(),
        new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), CONFIRM_TIMEOUT_MS)),
      ]);

      confirming = false;

      const ttl = readIdleTtlMs();

      if (!alive || Date.now() - readLastActivity() >= ttl) logout("idle");
    };

    const tick = () => {
      if (stopped) return;

      const ttl = readIdleTtlMs();
      const now = Date.now();
      const activity = readLastActivity();
      const left = ttl - (now - activity);

      if (left <= 0) {
        void expire();

        return;
      }

      // Aktivitas terakhir yang belum sempat dikirim disusulkan.
      if (activity > sentActivity && now - readLastBeat() >= gapFor(ttl)) void beat();

      warning = left <= gapFor(ttl);
      setSecondsLeft(warning ? Math.ceil(left / 1000) : null);
    };

    const markActive = (urgent: boolean) => {
      if (stopped) return;

      const ttl = readIdleTtlMs();
      const now = Date.now();

      // Sudah lewat batas (mis. laptop baru bangun): gerakan ini tidak menghidupkan sesi.
      if (now - readLastActivity() >= ttl) {
        void expire();

        return;
      }

      if (urgent || warning || now - readLastActivity() >= 1000) writeLastActivity(now);

      if (urgent || warning || now - readLastBeat() >= gapFor(ttl)) {
        warning = false;
        setSecondsLeft(null);
        void beat();
      }
    };

    const onInteraction = (event: Event) => {
      if (!event.isTrusted) return;

      // Kursor diam di atas konten yang bergerak bukan aktivitas.
      if (event instanceof PointerEvent && event.type === "pointermove") {
        const position = `${event.screenX},${event.screenY}`;

        if (position === pointer) return;

        pointer = position;
      }

      markActive(false);
    };

    const onEnded = (event: Event) => logout((event as CustomEvent<LogoutReason>).detail);

    stayRef.current = () => markActive(true);

    // Login lama tanpa catatan: mulai sekarang, server tetap yang memutuskan.
    if (!readLastActivity()) writeLastActivity(Date.now());

    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onInteraction, { capture: true, passive: true }));
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    document.addEventListener("visibilitychange", tick);

    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);

    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onInteraction, { capture: true }));
      window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, tenant.id]);

  if (secondsLeft === null) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-5">
      <div
        role="alertdialog"
        aria-labelledby="idle-title"
        aria-describedby="idle-text"
        className="w-full max-w-sm rounded-3xl border border-border bg-popover p-6 text-center shadow-2xl"
      >
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-warning-soft text-warning">
          <Clock className="size-7" />
        </span>
        <h2 id="idle-title" className="font-display mt-4 text-lg font-semibold">
          Masih di sana?
        </h2>
        <p id="idle-text" className="mt-2 text-sm text-muted-foreground">
          Tidak ada aktivitas. Kamu akan logout otomatis dalam
        </p>
        <p className="font-display mt-2 text-4xl font-semibold tabular-nums">{secondsLeft} detik</p>
        <button
          type="button"
          autoFocus
          onClick={() => stayRef.current()}
          className="mt-5 w-full rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground"
        >
          Tetap masuk
        </button>
      </div>
    </div>
  );
}
