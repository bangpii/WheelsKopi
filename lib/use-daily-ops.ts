"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { fetchJson, getDailyOpsUnlockToken, isApiMode } from "@/lib/api";
import {
  DAILY_OPS_FALLBACK_STORES,
  DAILY_OPS_STORAGE_KEY,
  createDailyOpsActivity,
  dailyOpsDateKey,
  nextDailyOpsStatus,
  parseDailyOpsActivities,
  seedDailyOps,
  type DailyOpsActivity,
} from "@/lib/daily-ops-data";

const EMPTY: DailyOpsActivity[] = [];

let cachedRaw: string | null | undefined;

let cachedItems: DailyOpsActivity[] = EMPTY;

function readSnapshot(): DailyOpsActivity[] {
  const raw = window.localStorage.getItem(DAILY_OPS_STORAGE_KEY);

  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedItems = parseDailyOpsActivities(raw);
  }

  return cachedItems;
}

function getServerSnapshot(): DailyOpsActivity[] {
  return EMPTY;
}

function writeSnapshot(items: DailyOpsActivity[]): void {
  const raw = JSON.stringify(items);

  cachedRaw = raw;
  cachedItems = items;
  window.localStorage.setItem(DAILY_OPS_STORAGE_KEY, raw);
  window.dispatchEvent(
    new CustomEvent("wheelskopi-store-change", {
      detail: DAILY_OPS_STORAGE_KEY,
    }),
  );
}

function subscribe(onChange: () => void): () => void {
  const handleStoreEvent = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;

    if (event.detail !== DAILY_OPS_STORAGE_KEY) return;

    onChange();
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== DAILY_OPS_STORAGE_KEY) return;

    cachedRaw = undefined;
    onChange();
  };

  window.addEventListener("wheelskopi-store-change", handleStoreEvent);
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener("wheelskopi-store-change", handleStoreEvent);
    window.removeEventListener("storage", handleStorage);
  };
}

const dateListeners = new Set<() => void>();

let dateTimer: number | undefined;

let currentDateKey = "";

function subscribeDate(onChange: () => void): () => void {
  currentDateKey = dailyOpsDateKey();
  dateListeners.add(onChange);

  if (dateTimer === undefined) {
    dateTimer = window.setInterval(() => {
      const next = dailyOpsDateKey();

      if (next === currentDateKey) return;

      currentDateKey = next;
      dateListeners.forEach((listener) => listener());
    }, 60_000);
  }

  return () => {
    dateListeners.delete(onChange);

    if (dateListeners.size === 0 && dateTimer !== undefined) {
      window.clearInterval(dateTimer);
      dateTimer = undefined;
    }
  };
}

function readDate(): string {
  if (!currentDateKey) currentDateKey = dailyOpsDateKey();

  return currentDateKey;
}

function getServerDate(): string {
  return "";
}

export function useDailyOps(storeNames: string[]) {
  const apiMode = isApiMode();

  const localActivities = useSyncExternalStore(
    subscribe,
    readSnapshot,
    getServerSnapshot,
  );

  const [apiActivities, setApiActivities] = useState<DailyOpsActivity[]>([]);

  const today = useSyncExternalStore(subscribeDate, readDate, getServerDate);

  useEffect(() => {
    if (!today) return;

    if (apiMode) {
      const unlockToken = getDailyOpsUnlockToken();
      if (!unlockToken) return;
      void fetchJson<{ data?: Array<Record<string, unknown>> }>(
        "/api/v1/daily-ops/activities",
        { method: "GET" },
        unlockToken,
      )
        .then((res) => {
          const mapped: DailyOpsActivity[] = (res?.data ?? []).map((row) => ({
            id: String(row.id ?? ""),
            storeName: String(row.store_name ?? ""),
            date: String(row.activity_date ?? today).slice(0, 10),
            time: String(row.activity_time ?? "00:00").slice(0, 5),
            title: String(row.title ?? ""),
            subtitle: String(row.subtitle ?? ""),
            status: (row.status === "On Going" || row.status === "Selesai"
              ? row.status
              : "Pending") as DailyOpsActivity["status"],
            mechanic: String(row.mechanic ?? ""),
            createdAt: Date.now(),
          }));
          setApiActivities(mapped);
        })
        .catch(() => {});
      return;
    }

    const raw = window.localStorage.getItem(DAILY_OPS_STORAGE_KEY);

    if (raw === null) {
      writeSnapshot(seedDailyOps(storeNames, today));
    } else {
      const parsed = parseDailyOpsActivities(raw);
      const kept = parsed.filter((item) => item.date === today);

      if (kept.length !== parsed.length) writeSnapshot(kept);
    }
  }, [apiMode, storeNames, today]);

  const activities = apiMode ? apiActivities : localActivities;

  const setActivities = useCallback(
    (
      next:
        | DailyOpsActivity[]
        | ((current: DailyOpsActivity[]) => DailyOpsActivity[]),
    ) => {
      if (apiMode) {
        setApiActivities((current) =>
          Array.isArray(next) ? next : next(current),
        );
        return;
      }

      const current = readSnapshot();
      const resolved = Array.isArray(next) ? next : next(current);

      writeSnapshot(resolved);
    },
    [apiMode],
  );

  const updateActivity = useCallback(
    (id: string, patch: Partial<DailyOpsActivity>) => {
      setActivities((current) =>
        current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
      if (apiMode) {
        const unlockToken = getDailyOpsUnlockToken();
        if (unlockToken) {
          void fetchJson(
            `/api/v1/daily-ops/activities/${id}`,
            {
              method: "PUT",
              body: JSON.stringify({
                ...(patch.title !== undefined ? { title: patch.title } : {}),
                ...(patch.subtitle !== undefined ? { subtitle: patch.subtitle } : {}),
                ...(patch.status !== undefined ? { status: patch.status } : {}),
              }),
            },
            unlockToken,
          ).catch(() => {});
        }
      }
    },
    [apiMode, setActivities],
  );

  const advanceStatus = useCallback(
    (id: string) => {
      let nextStatus: DailyOpsActivity["status"] | undefined;
      setActivities((current) =>
        current.map((item) => {
          if (item.id !== id) return item;
          nextStatus = nextDailyOpsStatus(item.status);
          return { ...item, status: nextStatus };
        }),
      );
      if (apiMode && nextStatus) {
        const unlockToken = getDailyOpsUnlockToken();
        if (unlockToken) {
          void fetchJson(
            `/api/v1/daily-ops/activities/${id}`,
            {
              method: "PUT",
              body: JSON.stringify({ status: nextStatus }),
            },
            unlockToken,
          ).catch(() => {});
        }
      }
    },
    [apiMode, setActivities],
  );

  const addActivity = useCallback(
    (storeName: string, title?: string) => {
      const item = createDailyOpsActivity(
        storeName,
        today || dailyOpsDateKey(),
        title,
      );

      setActivities((current) => [item, ...current]);
      if (apiMode) {
        const unlockToken = getDailyOpsUnlockToken();
        if (unlockToken) {
          void fetchJson<{ data?: Record<string, unknown> }>(
            "/api/v1/daily-ops/activities",
            {
              method: "POST",
              body: JSON.stringify({
                title: item.title,
                subtitle: item.subtitle,
                status: item.status,
              }),
            },
            unlockToken,
          )
            .then((res) => {
              const serverId = typeof res?.data?.id === "string" ? res.data.id : "";
              if (serverId) {
                setApiActivities((curr) =>
                  curr.map((x) => (x.id === item.id ? { ...x, id: serverId } : x)),
                );
              }
            })
            .catch(() => {});
        }
      }
    },
    [apiMode, setActivities, today],
  );

  const resetDemo = useCallback(() => {
    if (apiMode) return;
    const stores = storeNames.length ? storeNames : DAILY_OPS_FALLBACK_STORES;

    writeSnapshot(seedDailyOps(stores, today || dailyOpsDateKey()));
  }, [apiMode, storeNames, today]);

  return {
    activities,
    ready: Boolean(today),
    today,
    setActivities,
    updateActivity,
    advanceStatus,
    addActivity,
    resetDemo,
  };
}
