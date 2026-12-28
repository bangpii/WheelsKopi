"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchJson, getWebSocketUrl, isApiMode } from "@/lib/api";

export type ActivityAction = "create" | "update" | "delete" | "visit" | "blocked";

export interface ActivityLog {
  id: number;
  at: string;
  storeId: string;
  store: string;
  user: string;
  role: string;
  action: ActivityAction;
  module: string;
  title: string;
  ref: string;
  changes: { field: string; from: string; to: string }[];
  ip: string;
}

export interface ActivityFilter {
  store: string;
  action: ActivityAction | "";
  /** yyyy-mm-dd, kosong berarti semua tanggal. */
  date: string;
  q: string;
}

interface ActivityResponse {
  data: ActivityLog[];
  more: boolean;
  branches: { id: string; name: string }[];
  counts: Partial<Record<ActivityAction, number>>;
}

const POLL_MS = 15_000;
const RECONNECT_MS = 3_000;
const DEBOUNCE_MS = 400;

function pathFor(filter: ActivityFilter, before?: number): string {
  const params = new URLSearchParams();

  if (filter.store) params.set("store", filter.store);
  if (filter.action) params.set("action", filter.action);
  if (filter.q.trim()) params.set("q", filter.q.trim());
  if (before) params.set("before", String(before));

  if (filter.date) {
    const start = new Date(`${filter.date}T00:00:00`);
    const end = new Date(start);

    end.setDate(end.getDate() + 1);
    params.set("since", start.toISOString());
    params.set("until", end.toISOString());
  }

  return `/api/v1/activity-logs?${params.toString()}`;
}

/** Log aktivitas cabang: realtime lewat WebSocket, dengan polling cadangan. */
export function useActivityLogs(filter: ActivityFilter) {
  const key = pathFor(filter);
  const [state, setState] = useState<{ key: string; res: ActivityResponse } | null>(null);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const activeKey = useRef(key);

  const refresh = useCallback(async () => {
    try {
      const res = await fetchJson<ActivityResponse>(key);

      if (activeKey.current !== key) return;

      setError("");
      setState((current) => {
        if (current?.key !== key) return { key, res };

        // Pertahankan baris lama yang sudah dimuat lewat "Muat lebih banyak".
        const oldest = res.data.at(-1)?.id ?? 0;
        const older = res.more ? current.res.data.filter((row) => row.id < oldest) : [];

        return {
          key,
          res: { ...res, data: [...res.data, ...older], more: older.length ? current.res.more : res.more },
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat log aktivitas.");
    }
  }, [key]);

  useEffect(() => {
    activeKey.current = key;

    if (!isApiMode()) return;

    let socket: WebSocket | null = null;
    let stopped = false;
    let debounce: number | undefined;
    let reconnect: number | undefined;

    const connect = () => {
      socket = new WebSocket(getWebSocketUrl());
      socket.onopen = () => {
        setConnected(true);
        void refresh();
      };
      socket.onmessage = (message) => {
        try {
          if ((JSON.parse(String(message.data)) as { type?: string }).type !== "activity.logged") return;
        } catch {
          return;
        }

        window.clearTimeout(debounce);
        debounce = window.setTimeout(() => void refresh(), DEBOUNCE_MS);
      };
      socket.onclose = () => {
        setConnected(false);
        if (!stopped) reconnect = window.setTimeout(connect, RECONNECT_MS);
      };
    };

    const first = window.setTimeout(() => void refresh(), 250);
    const poll = window.setInterval(() => void refresh(), POLL_MS);

    connect();

    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearTimeout(debounce);
      window.clearTimeout(reconnect);
      window.clearInterval(poll);
      socket?.close();
    };
  }, [key, refresh]);

  const current = state?.key === key ? state.res : null;

  const loadMore = async () => {
    const before = current?.data.at(-1)?.id;

    if (!before) return;

    setLoadingMore(true);

    try {
      const res = await fetchJson<ActivityResponse>(pathFor(filter, before));

      setState((previous) =>
        previous?.key === key
          ? { key, res: { ...previous.res, data: [...previous.res.data, ...res.data], more: res.more } }
          : previous,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat log aktivitas.");
    } finally {
      setLoadingMore(false);
    }
  };

  return {
    logs: current?.data ?? [],
    more: current?.more ?? false,
    counts: current?.counts ?? {},
    // Daftar cabang tetap tampil selagi filter lain sedang dimuat.
    branches: state?.res.branches ?? [],
    loading: !current && !error,
    loadingMore,
    loadMore,
    error,
    connected,
  };
}
