"use client";

import { useEffect, useMemo, useState } from "react";
import {
  fetchJson,
  getDailyOpsUnlockToken,
  getWebSocketUrl,
  isApiMode,
} from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import {
  dayStartIso,
  jobsFromApi,
  jobsFromSellouts,
  localDateKey,
  sortJobs,
  type LiveJobsResponse,
  type ServiceJob,
} from "@/lib/live-service-ops";

/** Cadangan bila WebSocket putus: ambil ulang data tiap sekian milidetik. */
const POLL_INTERVAL_MS = 15_000;

/** Jeda agar beberapa event beruntun hanya memicu satu pengambilan data. */
const DEBOUNCE_MS = 300;

const RECONNECT_MS = 3_000;

export type LiveLoadState = "loading" | "ready" | "error";

export interface LiveServiceOps {
  jobs: ServiceJob[];
  /** yyyy-mm-dd hari ini (kosong sebelum client siap). */
  today: string;
  ready: boolean;
  loadState: LiveLoadState;
  /** true bila koneksi realtime (WebSocket) sedang tersambung. */
  connected: boolean;
  /** Jam terakhir data diperbarui, mis. "14:32:05". */
  lastSync: string;
}

function clockNow(): string {
  return new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/**
 * Data papan Daily Ops dari kegiatan service (pekerjaan mekanik) yang asli.
 *
 * - Mode API    : GET /api/v1/daily-ops/live (butuh token unlock OTP), diperbarui
 *                 lewat event WebSocket backend + polling cadangan.
 * - Mode static : diturunkan langsung dari sellout di DataContext (browser).
 *
 * @param enabled false selama gerbang OTP masih terkunci.
 */
export function useLiveServiceOps(enabled: boolean): LiveServiceOps {
  const apiMode = isApiMode();
  const { sellouts } = useData();

  const [today, setToday] = useState("");
  const [apiJobs, setApiJobs] = useState<ServiceJob[]>([]);
  const [loadState, setLoadState] = useState<LiveLoadState>("loading");
  const [connected, setConnected] = useState(false);
  const [lastSync, setLastSync] = useState("");

  // Tanggal hari ini; dicek tiap menit supaya papan ikut ganti hari.
  useEffect(() => {
    const update = () => setToday(localDateKey(new Date()));

    update();

    const timer = window.setInterval(update, 60_000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!apiMode || !enabled || !today) return;

    let cancelled = false;
    let socket: WebSocket | null = null;
    let debounceTimer: number | undefined;
    let reconnectTimer: number | undefined;

    const load = async () => {
      const token = getDailyOpsUnlockToken();

      if (!token) return;

      try {
        const response = await fetchJson<LiveJobsResponse>(
          `/api/v1/daily-ops/live?since=${encodeURIComponent(dayStartIso())}`,
          { method: "GET" },
          token,
        );

        if (cancelled) return;

        setApiJobs(jobsFromApi(response));
        setLoadState("ready");
        setLastSync(clockNow());
      } catch (error) {
        console.error("Gagal memuat Daily Ops live:", error);

        if (!cancelled) setLoadState("error");
      }
    };

    const scheduleLoad = () => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => void load(), DEBOUNCE_MS);
    };

    const connect = () => {
      if (cancelled) return;

      try {
        socket = new WebSocket(getWebSocketUrl());
      } catch {
        reconnectTimer = window.setTimeout(connect, RECONNECT_MS);

        return;
      }

      socket.onopen = () => {
        if (!cancelled) setConnected(true);
      };

      socket.onmessage = scheduleLoad;

      socket.onclose = () => {
        if (cancelled) return;

        setConnected(false);
        reconnectTimer = window.setTimeout(connect, RECONNECT_MS);
      };
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };

    void load();
    connect();

    const pollTimer = window.setInterval(() => void load(), POLL_INTERVAL_MS);

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
      window.clearTimeout(reconnectTimer);
      window.clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", onVisible);

      if (socket) {
        socket.onclose = null;
        socket.onmessage = null;
        socket.close();
      }

      setConnected(false);
    };
  }, [apiMode, enabled, today]);

  const staticJobs = useMemo(
    () => (apiMode || !today ? [] : jobsFromSellouts(sellouts, today)),
    [apiMode, sellouts, today],
  );

  const jobs = useMemo(
    () => sortJobs(apiMode ? apiJobs : staticJobs),
    [apiJobs, apiMode, staticJobs],
  );

  return {
    jobs,
    today,
    ready: Boolean(today),
    loadState: apiMode ? loadState : "ready",
    connected: apiMode ? connected : true,
    lastSync: apiMode ? lastSync : "",
  };
}