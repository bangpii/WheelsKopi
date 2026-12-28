"use client";

import { useState, useSyncExternalStore } from "react";
import {
  Eye,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Store as StoreIcon,
  Trash2,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  useActivityLogs,
  type ActivityAction,
  type ActivityFilter,
  type ActivityLog,
} from "@/lib/use-activity-logs";

const ACTIONS: { id: ActivityAction; label: string; icon: LucideIcon; tone: string }[] = [
  { id: "create", label: "Tambah", icon: Plus, tone: "bg-success-soft text-success" },
  { id: "update", label: "Edit", icon: Pencil, tone: "bg-primary-soft text-primary" },
  { id: "delete", label: "Hapus", icon: Trash2, tone: "bg-danger-soft text-danger" },
  { id: "visit", label: "Buka menu", icon: Eye, tone: "bg-muted text-muted-foreground" },
  { id: "blocked", label: "Ditolak", icon: ShieldAlert, tone: "bg-warning-soft text-warning" },
];

const FIELD_LABELS: Record<string, string> = {
  number: "Nomor",
  name: "Nama",
  total: "Total",
  subtotal: "Subtotal",
  amount: "Jumlah",
  price: "Harga",
  qty: "Qty",
  status: "Status",
  items: "Barang",
  services: "Jasa",
  description: "Keterangan",
  notes: "Catatan",
  license_plate: "Plat",
  car_text: "Mobil",
  discount_amount: "Diskon",
  mechanic_status: "Status mekanik",
  sellout_date: "Tanggal",
  sellout_time: "Jam",
};

const MONEY_FIELDS = new Set(["total", "subtotal", "amount", "price", "discount_amount", "cost"]);

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field.replaceAll("_", " ");
}

function fieldValue(field: string, value: string): string {
  if (!value) return "kosong";

  if (MONEY_FIELDS.has(field) && Number.isFinite(Number(value))) {
    return `Rp ${Number(value).toLocaleString("id-ID")}`;
  }

  return value;
}

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

// Tanggal hari ini (waktu perangkat), dicek berkala supaya ganti sendiri lewat tengah malam.
function subscribeClock(onChange: () => void): () => void {
  const timer = window.setInterval(onChange, 10_000);

  return () => window.clearInterval(timer);
}

function readToday(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const serverToday = () => "";

function LogRow({ log }: { log: ActivityLog }) {
  const meta = ACTIONS.find((action) => action.id === log.action) ?? ACTIONS[1];
  const Icon = meta.icon;

  return (
    <li className="flex gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40 sm:gap-4 sm:px-5">
      <time dateTime={log.at} className="w-16 shrink-0 pt-1.5 font-mono text-xs text-muted-foreground tabular-nums">
        {timeLabel(log.at)}
      </time>
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${meta.tone}`}>
        <Icon className="size-4" aria-label={meta.label} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm break-words">
          <span className="font-semibold">{log.user}</span>
          {log.role && <span className="text-muted-foreground"> · {log.role}</span>}
        </p>
        <p className="mt-0.5 text-sm break-words">
          {log.title}
          {log.ref && log.action !== "visit" && <span className="ml-1.5 font-mono text-xs font-semibold">{log.ref}</span>}
        </p>
        {log.changes.length > 0 && (
          <details className="mt-1.5" open={log.action === "update" && log.changes.length <= 3}>
            <summary className="cursor-pointer text-xs font-medium text-primary">
              Rincian ({log.changes.length})
            </summary>
            <dl className="mt-1.5 space-y-1 rounded-xl border border-border bg-background/60 p-3 text-xs">
              {log.changes.map((item) => (
                <div key={item.field} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                  <dt className="shrink-0 text-muted-foreground capitalize sm:w-32">{fieldLabel(item.field)}</dt>
                  <dd className="min-w-0 break-words">
                    {log.action === "update" && (
                      <>
                        <span className="text-muted-foreground line-through">{fieldValue(item.field, item.from)}</span>
                        <span aria-label="menjadi"> → </span>
                      </>
                    )}
                    <span className="font-medium">{fieldValue(item.field, item.to)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <StoreIcon className="size-3" />
            {log.store}
          </span>
          <span>{log.module}</span>
          {log.ip && <span className="font-mono">IP {log.ip}</span>}
        </div>
      </div>
    </li>
  );
}

export default function DailyOpsPage() {
  const today = useSyncExternalStore(subscribeClock, readToday, serverToday);
  // date null = ikut hari ini; "" = semua tanggal.
  const [picked, setFilter] = useState<Omit<ActivityFilter, "date"> & { date: string | null }>({
    store: "",
    action: "",
    date: null,
    q: "",
  });
  const filter: ActivityFilter = { ...picked, date: picked.date ?? today };
  const { logs, more, counts, branches, loading, loadingMore, loadMore, error, connected } =
    useActivityLogs(filter);
  const change = (patch: Partial<typeof picked>) => setFilter((current) => ({ ...current, ...patch }));

  const days: { label: string; rows: ActivityLog[] }[] = [];

  for (const log of logs) {
    const label = dayLabel(log.at);
    const day = days.at(-1);

    if (day?.label === label) day.rows.push(log);
    else days.push({ label, rows: [log] });
  }

  return (
    <AppShell>
      <div className="w-full space-y-5">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Operations / Log Cabang</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">On Going Daily Ops</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Semua aktivitas cabang secara langsung: siapa, melakukan apa, di cabang mana, dan kapan.
            </p>
          </div>
          {connected ? (
            <p className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-muted-foreground sm:self-auto">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-success" />
              </span>
              Live
            </p>
          ) : (
            <p className="inline-flex items-center gap-2 self-start rounded-full border border-warning/30 bg-warning-soft px-4 py-2 text-xs font-medium text-warning sm:self-auto">
              <WifiOff className="size-3.5" />
              Menyambung...
            </p>
          )}
        </header>

        <nav aria-label="Filter cabang" className="flex gap-2 overflow-x-auto pb-1">
          {[{ id: "", name: "Semua Cabang" }, ...branches].map((branch) => (
            <button
              key={branch.id}
              type="button"
              onClick={() => change({ store: branch.id })}
              aria-pressed={filter.store === branch.id}
              className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                filter.store === branch.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {branch.name}
            </button>
          ))}
        </nav>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {ACTIONS.map((action) => {
            const Icon = action.icon;
            const active = filter.action === action.id;

            return (
              <button
                key={action.id}
                type="button"
                onClick={() => change({ action: active ? "" : action.id })}
                aria-pressed={active}
                className={`surface flex items-center gap-3 rounded-2xl p-4 text-left transition-shadow ${active ? "ring-2 ring-primary" : ""}`}
              >
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${action.tone}`}>
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                    {action.label}
                  </span>
                  <span className="font-display block text-xl font-semibold tabular-nums">{counts[action.id] ?? 0}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={filter.q}
              onChange={(event) => change({ q: event.target.value })}
              placeholder="Cari nama, nomor bon, barang, IP..."
              aria-label="Cari log"
              className="w-full rounded-xl border border-border bg-card py-2.5 pr-3 pl-9 text-sm"
            />
          </label>
          <input
            type="date"
            value={filter.date}
            onChange={(event) => change({ date: event.target.value || null })}
            aria-label="Tanggal"
            className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
          />
          {[
            { label: "Hari ini", value: null, active: filter.date === today },
            { label: "Semua tanggal", value: "", active: picked.date === "" },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => change({ date: option.value })}
              aria-pressed={option.active}
              className={`rounded-xl border px-4 py-2.5 text-sm font-semibold ${
                option.active
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {option.label}
            </button>
          ))}
          {(picked.date !== null || filter.q || filter.action || filter.store) && (
            <button
              type="button"
              onClick={() => setFilter({ store: "", action: "", date: null, q: "" })}
              className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
              Reset
            </button>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {error}
          </p>
        )}

        <section className="surface overflow-hidden rounded-2xl">
          {loading ? (
            <p className="px-5 py-14 text-center text-sm text-muted-foreground">Memuat log aktivitas...</p>
          ) : days.length === 0 ? (
            <p className="px-5 py-14 text-center text-sm text-muted-foreground">
              {filter.date === today ? "Belum ada aktivitas hari ini." : "Tidak ada aktivitas untuk filter ini."}
            </p>
          ) : (
            // Lebih dari 5 data: gulir di dalam tabel, halaman tidak memanjang.
            <div
              data-log-scroll
              tabIndex={0}
              aria-label="Daftar log aktivitas"
              className={logs.length > 5 ? "max-h-[36rem] overflow-y-auto overscroll-contain" : ""}
            >
            {days.map((day) => (
              <div key={day.rows[0].id}>
                <h2 className="sticky top-0 z-10 border-b border-border bg-muted px-5 py-2 text-xs font-semibold text-muted-foreground">
                  {day.label}
                </h2>
                <ul className="divide-y divide-border/70">
                  {day.rows.map((log) => (
                    <LogRow key={log.id} log={log} />
                  ))}
                </ul>
              </div>
            ))}
            </div>
          )}
          {more && (
            <div className="border-t border-border p-3 text-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="rounded-xl border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {loadingMore ? "Memuat..." : "Muat lebih banyak"}
              </button>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}