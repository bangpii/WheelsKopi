"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { ApiError, fetchJson, getAccessToken, isApiMode } from "@/lib/api";

interface SecurityAlert {
  id: number;
  name: string;
  role: string;
  store: string;
  reasons: string;
  menus: string;
  time: string;
}

const HEARD_KEY = "wheelskopi_alert_heard";
let audio: AudioContext | null = null;

/** Browser baru mengizinkan suara setelah ada klik, jadi disiapkan saat klik pertama. */
function unlockAudio(): void {
  audio ??= new AudioContext();
  void audio.resume();
}

/** Nada "ding-dong" dua kali, dibuat langsung tanpa file audio. */
function chime(): void {
  if (!audio || audio.state !== "running") return;
  const ctx = audio;
  [880, 660, 880, 660].forEach((frequency, index) => {
    const start = ctx.currentTime + index * 0.22 + (index > 1 ? 0.25 : 0);
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.25, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    tone.connect(gain).connect(ctx.destination);
    tone.start(start);
    tone.stop(start + 0.4);
  });
}

/** Bubble peringatan untuk Administrator/Owner (server menolak role lain). */
export function SecurityAlerts() {
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);

  useEffect(() => {
    if (!isApiMode() || !getAccessToken()) return;
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = () => {
      fetchJson<{ alerts: SecurityAlert[] }>("/api/v1/auth/alerts")
        .then((data) => {
          if (!active) return;
          setAlerts(data.alerts);
          const newest = Math.max(0, ...data.alerts.map((item) => item.id));
          if (newest > Number(window.sessionStorage.getItem(HEARD_KEY) ?? 0) && audio?.state === "running") {
            chime();
            window.sessionStorage.setItem(HEARD_KEY, String(newest));
          }
        })
        .catch((err) => {
          if (err instanceof ApiError && err.status === 403) clearInterval(timer);
        });
    };

    document.addEventListener("pointerdown", unlockAudio);
    load();
    timer = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("pointerdown", unlockAudio);
    };
  }, []);

  const act = (id: number, action: "seen" | "block") => {
    fetchJson(`/api/v1/auth/alerts/${id}/${action}`, { method: "POST" })
      .then(() => setAlerts((list) => list.filter((item) => item.id !== id)))
      .catch((err) => alert(err instanceof ApiError ? err.message : "Gagal memproses peringatan."));
  };

  if (alerts.length === 0) return null;

  return (
    <div className="fixed right-4 bottom-4 z-[90] flex max-h-[70vh] w-[min(22rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto">
      {alerts.map((item) => (
        <div key={item.id} role="alert" className="rise-in shrink-0 rounded-2xl border border-primary/50 bg-card p-4 shadow-2xl">
          <p className="flex items-center gap-2 text-sm font-semibold text-primary">
            <BellRing className="size-4 shrink-0" />
            Aktivitas mencurigakan
          </p>
          <p className="mt-2 text-sm font-semibold text-foreground">{item.name}</p>
          <p className="text-xs text-muted-foreground">
            {[item.role, item.store, item.time].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-2 text-[13px] text-foreground">{item.reasons}</p>
          {item.menus && <p className="mt-1 text-xs break-words text-muted-foreground">{item.menus}</p>}
          <div className="mt-3 flex justify-end gap-2 text-xs font-semibold">
            <button type="button" onClick={() => act(item.id, "seen")} className="rounded-lg border border-border px-3 py-1.5 text-foreground hover:bg-muted">
              Sudah dicek
            </button>
            <button type="button" onClick={() => act(item.id, "block")} className="rounded-lg bg-primary px-3 py-1.5 text-primary-foreground">
              Blokir akun
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
