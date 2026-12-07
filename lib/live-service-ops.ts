import { fetchJson, isApiMode } from "@/lib/api";
import type { DailyOpsStatus } from "@/lib/daily-ops-data";
import type { SelloutRecord } from "@/lib/transaction-data";

/**
 * Model papan Daily Ops "live".
 *
 * Satu baris = satu pekerjaan service (sellout) yang dikerjakan mekanik.
 * Status mengikuti halaman Mekanik:
 *   Menunggu   -> Pending
 *   Dikerjakan -> On Going
 *   Selesai    -> Selesai
 */

export type MechanicStatusLabel = "Menunggu" | "Dikerjakan" | "Selesai";

export interface ServiceJob {
  id: string;
  number: string;
  storeName: string;
  customer: string;
  vehicle: string;
  title: string;
  subtitle: string;
  mechanic: string;
  status: DailyOpsStatus;
  /** yyyy-mm-dd; kosong bila tidak diketahui. */
  date: string;
  /** Jam kendaraan masuk (HH:mm). */
  time: string;
  /** ISO waktu mulai dikerjakan; kosong bila belum dimulai. */
  startedAt: string;
  /** ISO waktu selesai; kosong bila belum selesai. */
  finishedAt: string;
}

export interface RawNamedLine {
  name?: string | null;
  qty?: number | string | null;
}

export interface RawLiveJob {
  id?: string | null;
  number?: string | null;
  sellout_date?: string | null;
  sellout_time?: string | null;
  description?: string | null;
  car_text?: string | null;
  license_plate?: string | null;
  mechanic_status?: string | null;
  mechanic_started_at?: string | null;
  mechanic_finished_at?: string | null;
  created_at?: string | null;
  store_name?: string | null;
  customer_name?: string | null;
  mechanic_name?: string | null;
  services?: RawNamedLine[] | null;
  items?: RawNamedLine[] | null;
}

export interface LiveJobsResponse {
  data?: RawLiveJob[] | null;
}

/** Pending lama (belum disentuh mekanik) disembunyikan setelah sekian hari. */
export const LIVE_PENDING_MAX_AGE_DAYS = 7;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

const CLOCK_TIME = /^\d{2}:\d{2}/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Awal hari ini (zona waktu browser) dalam format ISO, dikirim ke backend. */
export function dayStartIso(date = new Date()): string {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).toISOString();
}

function isoDatePart(value: string | null | undefined): string {
  if (!value || !ISO_DATE.test(value)) return "";

  return value.slice(0, 10);
}

function clockPart(value: string | null | undefined): string {
  if (!value) return "";

  if (CLOCK_TIME.test(value)) return value.slice(0, 5);

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) return "";

  return `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

function validIso(value: string | null | undefined): string {
  if (!value) return "";

  return Number.isNaN(new Date(value).getTime()) ? "" : value;
}

export function statusFromMechanic(
  value: string | null | undefined,
): DailyOpsStatus {
  if (value === "Dikerjakan") return "On Going";

  if (value === "Selesai") return "Selesai";

  return "Pending";
}

function describeLines(lines: RawNamedLine[] | null | undefined): string {
  if (!lines) return "";

  const parts: string[] = [];

  for (const line of lines) {
    const name = (line.name ?? "").trim();

    if (!name) continue;

    const qty = Number(line.qty ?? 1);

    parts.push(qty > 1 ? `${name} ×${qty}` : name);
  }

  return parts.join(", ");
}

function joinVehicle(car: string, plate: string): string {
  return [car.trim(), plate.trim()].filter(Boolean).join(" · ");
}

/* ------------------------------------------------------------------ */
/*  Mode API: baris dari GET /api/v1/daily-ops/live                    */
/* ------------------------------------------------------------------ */

export function jobFromApi(row: RawLiveJob): ServiceJob {
  const services = describeLines(row.services);
  const items = describeLines(row.items);
  const description = (row.description ?? "").trim();
  const title = services || items || description || "Pekerjaan service";
  const vehicle = joinVehicle(row.car_text ?? "", row.license_plate ?? "");
  const customer = (row.customer_name ?? "").trim();

  // Bila ada jasa, produk yang dipasang ikut tampil sebagai keterangan.
  const subtitle = services && items ? items : description;

  return {
    id: row.id ?? "",
    number: row.number ?? "",
    storeName: (row.store_name ?? "").trim(),
    customer,
    vehicle,
    title,
    subtitle: subtitle === title ? "" : subtitle,
    mechanic: (row.mechanic_name ?? "").trim(),
    status: statusFromMechanic(row.mechanic_status),
    date: isoDatePart(row.sellout_date) || isoDatePart(row.created_at),
    time: clockPart(row.sellout_time) || clockPart(row.created_at),
    startedAt: validIso(row.mechanic_started_at),
    finishedAt: validIso(row.mechanic_finished_at),
  };
}

export function jobsFromApi(response: LiveJobsResponse | undefined): ServiceJob[] {
  const rows = response?.data ?? [];
  const jobs: ServiceJob[] = [];

  for (const row of rows) {
    const job = jobFromApi(row);

    if (job.id) jobs.push(job);
  }

  return jobs;
}

/* ------------------------------------------------------------------ */
/*  Mode static: baris dari data sellout di DataContext                */
/* ------------------------------------------------------------------ */

function selloutDateKey(row: SelloutRecord): string {
  return (
    isoDatePart(row.dateISO) ||
    isoDatePart(row.date) ||
    isoDatePart(row.createdAt)
  );
}

export function jobFromSellout(row: SelloutRecord): ServiceJob {
  const items: RawNamedLine[] = row.items.map((item) => ({
    name: item.name,
    qty: item.qty,
  }));

  const title =
    describeLines(items) ||
    (row.description ?? "").trim() ||
    "Pekerjaan service";

  const description = (row.description ?? "").trim();
  const mechanicStatus = row.mechanicStatus ?? "Menunggu";

  return {
    id: row.id,
    number: row.number,
    storeName: row.store.trim(),
    customer: row.customer.trim(),
    vehicle: joinVehicle(row.car, row.licensePlate),
    title,
    subtitle: description === title ? "" : description,
    mechanic: "",
    status: statusFromMechanic(mechanicStatus),
    date: selloutDateKey(row),
    time: clockPart(row.time),
    startedAt: validIso(row.mechanicStartedAt),
    finishedAt: validIso(row.mechanicFinishedAt),
  };
}

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);

  return localDateKey(new Date(year, month - 1, day + days));
}

/**
 * Aturan tampil (sama dengan filter backend):
 * - Dikerjakan  : selalu tampil, walau dimulai di hari sebelumnya.
 * - Menunggu    : tampil bila sellout-nya masih dalam 7 hari terakhir.
 * - Selesai     : hanya yang selesai hari ini.
 */
export function jobsFromSellouts(
  sellouts: SelloutRecord[],
  today: string,
): ServiceJob[] {
  const pendingFrom = addDays(today, -LIVE_PENDING_MAX_AGE_DAYS);
  const jobs: ServiceJob[] = [];

  for (const row of sellouts) {
    const job = jobFromSellout(row);

    if (job.status === "On Going") {
      jobs.push(job);
      continue;
    }

    if (job.status === "Pending") {
      if (!job.date || job.date >= pendingFrom) jobs.push(job);
      continue;
    }

    const finishedDay = job.finishedAt
      ? localDateKey(new Date(job.finishedAt))
      : job.date;

    if (!finishedDay || finishedDay === today) jobs.push(job);
  }

  return jobs;
}

/* ------------------------------------------------------------------ */
/*  Pengurutan & durasi                                                */
/* ------------------------------------------------------------------ */

const STATUS_RANK: Record<DailyOpsStatus, number> = {
  "On Going": 0,
  Pending: 1,
  Selesai: 2,
};

function sortKey(job: ServiceJob): string {
  return `${job.date} ${job.time}`;
}

/** On Going dulu, lalu Pending, lalu Selesai; di dalamnya yang terbaru di atas. */
export function sortJobs(jobs: ServiceJob[]): ServiceJob[] {
  return [...jobs].sort((a, b) => {
    const byStatus = STATUS_RANK[a.status] - STATUS_RANK[b.status];

    if (byStatus !== 0) return byStatus;

    return sortKey(b).localeCompare(sortKey(a));
  });
}

/** Contoh hasil: "8 mnt", "1j 05m". Kosong bila waktu mulai tidak valid. */
export function formatElapsed(fromIso: string, nowMs: number): string {
  const from = new Date(fromIso).getTime();

  if (!fromIso || Number.isNaN(from)) return "";

  const minutes = Math.max(0, Math.floor((nowMs - from) / 60_000));

  if (minutes < 60) return `${minutes} mnt`;

  return `${Math.floor(minutes / 60)}j ${pad(minutes % 60)}m`;
}

/** Durasi pengerjaan yang sudah selesai (mulai -> selesai). */
export function formatDuration(startIso: string, endIso: string): string {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();

  if (Number.isNaN(start) || Number.isNaN(end)) return "";

  return formatElapsed(startIso, end);
}

/* ------------------------------------------------------------------ */
/*  Kirim status mekanik ke backend (dipakai halaman Mekanik)          */
/* ------------------------------------------------------------------ */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Menyimpan perubahan status mekanik ke database sehingga papan Daily Ops
 * Administrator ikut berubah. Mode static tidak punya backend: tidak ada
 * yang dikirim (data sudah tersimpan di browser).
 */
export async function pushMechanicStatus(
  id: string,
  status: MechanicStatusLabel,
): Promise<boolean> {
  if (!isApiMode() || !UUID_PATTERN.test(id)) return false;

  try {
    await fetchJson<{ id?: string }>(`/api/v1/mechanic/jobs/${id}`, {
      method: "PUT",
      body: JSON.stringify({ mechanic_status: status }),
    });

    return true;
  } catch (error) {
    console.error("Gagal menyimpan status mekanik:", error);

    return false;
  }
}