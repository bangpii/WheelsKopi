"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock3,
  ShieldCheck,
  Store as StoreIcon,
  Wrench,
  WifiOff,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { OtpGate } from "@/components/daily-ops/otp-gate";
import {
  getDailyOpsUnlockToken,
  isApiMode,
  saveDailyOpsUnlockToken,
} from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import {
  DAILY_OPS_UNLOCK_KEY,
  formatDailyOpsDate,
  type DailyOpsStatus,
} from "@/lib/daily-ops-data";
import {
  formatDuration,
  formatElapsed,
  type ServiceJob,
} from "@/lib/live-service-ops";
import { useLiveServiceOps } from "@/lib/use-live-service-ops";
import { TablePagination, paginateRows } from "@/components/table-pagination";

const PAGE_SIZE = 8;

const unlockListeners = new Set<() => void>();

function subscribeUnlock(onChange: () => void): () => void {
  unlockListeners.add(onChange);

  return () => {
    unlockListeners.delete(onChange);
  };
}

function readUnlock(): boolean {
  if (window.sessionStorage.getItem(DAILY_OPS_UNLOCK_KEY) !== "1") return false;

  // Mode API: gerbang hanya terbuka bila token unlock dari backend ada.
  return isApiMode() ? Boolean(getDailyOpsUnlockToken()) : true;
}

function getServerUnlock(): boolean {
  return false;
}

type StatusFilter = "Semua" | DailyOpsStatus;

const STATUS_FILTERS: StatusFilter[] = [
  "Semua",
  "On Going",
  "Pending",
  "Selesai",
];

function statusMeta(status: DailyOpsStatus) {
  if (status === "Selesai") {
    return { className: "bg-success-soft text-success border-success/20", icon: CheckCircle2 };
  }

  if (status === "On Going") {
    return { className: "bg-primary-soft text-primary border-primary/20", icon: Wrench };
  }

  return { className: "bg-warning-soft text-warning border-warning/20", icon: Clock3 };
}

function StatusBadge({ status }: { status: DailyOpsStatus }) {
  const meta = statusMeta(status);
  const Icon = meta.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${meta.className}`}>
      <Icon className="size-3" />
      {status}
    </span>
  );
}

function durationLabel(job: ServiceJob, nowMs: number): string {
  if (job.status === "On Going") {
    const elapsed = formatElapsed(job.startedAt, nowMs);

    return elapsed ? `Berjalan ${elapsed}` : "Sedang dikerjakan";
  }

  if (job.status === "Selesai") {
    const duration = formatDuration(job.startedAt, job.finishedAt);

    return duration ? `Selesai dalam ${duration}` : "Selesai";
  }

  return "Dalam antrian";
}

function shortDate(dateKey: string): string {
  const [, month, day] = dateKey.split("-");

  return day && month ? `${day}/${month}` : "";
}

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase";

const tdClass = "border-b border-border/70 px-4 py-3 text-sm align-middle";

export default function DailyOpsPage() {
  const router = useRouter();
  const { storeNames } = useData();

  const unlocked = useSyncExternalStore(
    subscribeUnlock,
    readUnlock,
    getServerUnlock,
  );

  const { jobs, today, ready, loadState, connected, lastSync } =
    useLiveServiceOps(unlocked);

  const [selectedStore, setSelectedStore] = useState("");

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Semua");

  const [page, setPage] = useState(1);

  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());

    tick();

    const timer = window.setInterval(tick, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const clock = nowMs
    ? new Date(nowMs).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      })
    : "";

  // Toko dari master Store, ditambah toko yang muncul di data pekerjaan.
  const stores = useMemo(() => {
    const names = [...storeNames];

    for (const job of jobs) {
      if (job.storeName && !names.includes(job.storeName)) {
        names.push(job.storeName);
      }
    }

    return names;
  }, [jobs, storeNames]);

  const activeStore = selectedStore || stores[0] || "";

  const kpis = useMemo(() => {
    const runningStores = new Set<string>();
    let pending = 0;
    let ongoing = 0;
    let done = 0;

    for (const job of jobs) {
      if (job.status === "Pending") pending += 1;

      if (job.status === "Selesai") done += 1;

      if (job.status === "On Going") {
        ongoing += 1;
        runningStores.add(job.storeName);
      }
    }

    return {
      stores: runningStores.size,
      total: jobs.length,
      pending,
      ongoing,
      done,
    };
  }, [jobs]);

  const storeSummaries = useMemo(
    () =>
      stores.map((name) => {
        let total = 0;
        let pending = 0;
        let ongoing = 0;
        let done = 0;

        for (const job of jobs) {
          if (job.storeName !== name) continue;

          total += 1;

          if (job.status === "Pending") pending += 1;

          if (job.status === "On Going") ongoing += 1;

          if (job.status === "Selesai") done += 1;
        }

        return { name, total, pending, ongoing, done };
      }),
    [jobs, stores],
  );

  const storeJobs = useMemo(
    () => jobs.filter((job) => job.storeName === activeStore),
    [jobs, activeStore],
  );

  const visibleJobs = useMemo(
    () =>
      statusFilter === "Semua"
        ? storeJobs
        : storeJobs.filter((job) => job.status === statusFilter),
    [storeJobs, statusFilter],
  );

  const filterCount = (filter: StatusFilter): number =>
    filter === "Semua"
      ? storeJobs.length
      : storeJobs.filter((job) => job.status === filter).length;

  const handleUnlock = () => {
    window.sessionStorage.setItem(DAILY_OPS_UNLOCK_KEY, "1");
    unlockListeners.forEach((listener) => listener());
  };

  const handleLock = () => {
    window.sessionStorage.removeItem(DAILY_OPS_UNLOCK_KEY);
    saveDailyOpsUnlockToken("");
    unlockListeners.forEach((listener) => listener());
  };

  if (!ready) {
    return (
      <AppShell>
        <div className="surface flex min-h-64 items-center justify-center rounded-2xl text-sm text-muted-foreground">
          Menyiapkan papan operasional...
        </div>
      </AppShell>
    );
  }

  const apiMode = isApiMode();

  const { page: currentPage, rows: pagedJobs } = paginateRows(visibleJobs, page, PAGE_SIZE);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">
              Operations / Live Board
            </p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              On Going Daily Ops
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Pantau kegiatan service yang sedang berjalan di tiap cabang.
              Status berubah otomatis begitu mekanik menekan Mulai atau Selesai.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {connected ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-muted-foreground">
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                  <span className="relative inline-flex size-2 rounded-full bg-success" />
                </span>
                Live · {clock || "--:--:--"}
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-full border border-warning/30 bg-warning-soft px-4 py-2 text-xs font-medium text-warning">
                <WifiOff className="size-3.5" />
                Menyambung ulang · {clock || "--:--:--"}
              </div>
            )}
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ShieldCheck className="size-3.5" />
              Kunci ulang
            </button>
          </div>
        </header>

        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-xs text-muted-foreground">
            {formatDailyOpsDate(today)}
          </p>
          <p className="text-xs text-muted-foreground">
            Sumber: pekerjaan mekanik (service) per cabang
            {apiMode && lastSync ? ` · diperbarui ${lastSync}` : ""}
          </p>
        </div>

        {loadState === "error" && (
          <div
            role="alert"
            className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            Data live belum bisa dimuat dari server. Sistem mencoba lagi
            otomatis; data di bawah mungkin belum yang terbaru.
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <StoreIcon className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                Toko sedang service
              </p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">
                {kpis.stores}
              </p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-warning-soft text-warning">
              <Clock3 className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                Pending
              </p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">
                {kpis.pending}
              </p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <Wrench className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                On going
              </p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">
                {kpis.ongoing}
              </p>
            </div>
          </div>
          <div className="surface flex items-center gap-4 p-5">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
              <CheckCircle2 className="size-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                Selesai hari ini
              </p>
              <p className="font-display mt-1 text-xl font-semibold tabular-nums">
                {kpis.done}
              </p>
            </div>
          </div>
        </div>

        <section className="surface rounded-2xl p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
                Store monitor
              </p>
              <h2 className="font-display mt-1 text-lg font-semibold">
                Pilih toko
              </h2>
            </div>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {kpis.total} pekerjaan service
            </p>
          </div>

          {stores.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Belum ada toko. Tambahkan toko di menu Store terlebih dahulu.
            </p>
          ) : (
            <div className="mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-4 lg:overflow-visible lg:pb-0">
              {storeSummaries.map((store) => {
                const active = store.name === activeStore;
                const total = Math.max(1, store.total);

                return (
                  <button
                    key={store.name}
                    type="button"
                    onClick={() => { setSelectedStore(store.name); setPage(1); }}
                    aria-pressed={active}
                    className={`snap-start rounded-2xl border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      active
                        ? "border-primary/40 bg-primary-soft"
                        : "border-border bg-background/60 hover:border-primary/30 hover:bg-muted"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-semibold text-foreground">
                        {store.name}
                      </p>
                      <span className="font-mono shrink-0 text-xs text-muted-foreground tabular-nums">
                        {store.total}
                      </span>
                    </div>
                    <p className="font-mono mt-1 text-[10px] tracking-wide text-muted-foreground uppercase">
                      {store.pending} waiting · {store.ongoing} running · {store.done} done
                    </p>
                    <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-muted">
                      <span
                        className="bg-warning transition-all duration-200"
                        style={{ width: `${(store.pending / total) * 100}%` }}
                      />
                      <span
                        className="bg-primary transition-all duration-200"
                        style={{ width: `${(store.ongoing / total) * 100}%` }}
                      />
                      <span
                        className="bg-success transition-all duration-200"
                        style={{ width: `${(store.done / total) * 100}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="surface overflow-hidden rounded-2xl">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-mono text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
                Detail kegiatan service
              </p>
              <h2 className="font-display mt-1 truncate text-lg font-semibold">
                {activeStore || "-"}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {STATUS_FILTERS.map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => { setStatusFilter(filter); setPage(1); }}
                  aria-pressed={statusFilter === filter}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                    statusFilter === filter
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {filter} ({filterCount(filter)})
                </button>
              ))}
            </div>
          </div>

          {apiMode && loadState === "loading" ? (
            <div className="px-5 py-12 text-center text-sm text-muted-foreground">
              Memuat kegiatan service dari server...
            </div>
          ) : visibleJobs.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-muted-foreground">
              {storeJobs.length === 0
                ? "Belum ada kegiatan service untuk toko ini. Pekerjaan akan muncul otomatis setelah ada transaksi sellout yang masuk ke mekanik."
                : "Tidak ada kegiatan dengan status ini."}
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[860px]">
                  <thead>
                    <tr>
                      <th className={thClass}>Masuk</th>
                      <th className={thClass}>Kendaraan</th>
                      <th className={thClass}>Kegiatan</th>
                      <th className={thClass}>Mekanik</th>
                      <th className={thClass}>Status</th>
                      <th className={thClass}>Durasi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedJobs.map((job) => (
                      <tr key={job.id} className="transition-colors hover:bg-muted/40">
                        <td className={`${tdClass} font-mono text-xs text-muted-foreground tabular-nums`}>
                          <p>{job.time || "-"}</p>
                          {job.date && job.date !== today && (
                            <p className="mt-0.5 text-[10px]">{shortDate(job.date)}</p>
                          )}
                        </td>
                        <td className={tdClass}>
                          <p className="font-semibold text-foreground">
                            {job.vehicle || "-"}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {job.customer || "-"}
                            {job.number ? ` · ${job.number}` : ""}
                          </p>
                        </td>
                        <td className={tdClass}>
                          <p className="font-semibold text-foreground">{job.title}</p>
                          {job.subtitle && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {job.subtitle}
                            </p>
                          )}
                        </td>
                        <td className={`${tdClass} text-muted-foreground`}>
                          {job.mechanic || "-"}
                        </td>
                        <td className={tdClass}>
                          <StatusBadge status={job.status} />
                        </td>
                        <td className={`${tdClass} font-mono text-xs text-muted-foreground tabular-nums`}>
                          {durationLabel(job, nowMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-border md:hidden">
                {pagedJobs.map((job) => (
                  <div key={job.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{job.title}</p>
                        {job.subtitle && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {job.subtitle}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {job.vehicle || "-"}
                          {job.customer ? ` · ${job.customer}` : ""}
                        </p>
                      </div>
                      <StatusBadge status={job.status} />
                    </div>
                    <p className="mt-3 font-mono text-xs text-muted-foreground tabular-nums">
                      {job.time || "-"}
                      {job.date && job.date !== today ? ` (${shortDate(job.date)})` : ""}
                      {` · ${job.mechanic || "Belum ada mekanik"} · ${durationLabel(job, nowMs)}`}
                    </p>
                  </div>
                ))}
              </div>

              <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={visibleJobs.length} onPageChange={setPage} />
            </>
          )}
        </section>

        <p className="text-xs leading-5 text-muted-foreground">
          Papan ini hanya untuk memantau. Status diubah oleh mekanik di
          halaman Mekanik, lalu muncul di sini secara realtime. Pekerjaan yang
          sedang dikerjakan tetap tampil walau dimulai di hari sebelumnya;
          yang selesai hanya ditampilkan untuk hari ini.
        </p>
      </div>

      {!unlocked && (
        <OtpGate onUnlock={handleUnlock} onCancel={() => router.push("/")} />
      )}
    </AppShell>
  );
}