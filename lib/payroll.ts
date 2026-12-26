"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { parseDisplayDate } from "@/lib/display-date";
import type { DailySpendItemRecord, SelloutRecord } from "@/lib/transaction-data";

export const BONUS_CATEGORY = "Bonus Jasa";
export const KEPALA_CATEGORY = "Jasa Kepala Toko";
/** Bagian Kepala Toko dari jasa random; sisanya omset toko. */
export const KEPALA_SHARE = 0.3;
export const DEDUCTION_KINDS = ["Terlambat", "Tidak Masuk", "Kasbon", "Lainnya"];
export const ATTENDANCE_STATUSES = ["Masuk", "Izin", "Sakit", "Tidak Masuk"] as const;
/** Gaji mingguan dibagi 6 hari kerja (Senin-Sabtu). */
const WORK_DAYS_PER_WEEK = 6;

/** Spooring & Spooring Balancing. Jasa lainnya disebut "jasa random". */
export function isSpooring(name: string): boolean {
  return /spoo?ring/i.test(name);
}

/** Bonus mekanik per jasa: dari master Service, atau nilai bawaan bila kosong. */
export function serviceBonus(services: { name: string; mechanicBonus?: number }[], name: string): number {
  if (!isSpooring(name)) return 0;
  const master = services.find((service) => service.name.trim().toLowerCase() === name.trim().toLowerCase())?.mechanicBonus ?? 0;
  if (master > 0) return master;
  return /balanc/i.test(name) ? 15000 : 7000;
}

const utcDay = (iso: string) => new Date(`${iso}T00:00:00Z`);

function shiftDays(iso: string, days: number): string {
  const date = utcDay(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isSaturday(iso: string): boolean {
  return utcDay(iso).getUTCDay() === 6;
}

/** Sabtu penutup minggu (Minggu s/d Sabtu) dari sebuah tanggal. */
export function saturdayOf(iso: string): string {
  return shiftDays(iso, 6 - utcDay(iso).getUTCDay());
}

export function weekStartOf(saturday: string): string {
  return shiftDays(saturday, -6);
}

export function lastDayOfMonth(month: string): string {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value, 0)).toISOString().slice(0, 10);
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  store: string;
  /** Role bertanda Mekanik, mis. "Kepala Toko (Mekanik)". */
  isMechanic: boolean;
  gajiPokok: number;
  periodeGaji: "Mingguan" | "Bulanan";
}

export interface SalaryDeduction {
  id: string;
  userId: string;
  userName: string;
  store: string;
  date: string;
  kind: string;
  amount: number;
  note: string;
  /** Potongan otomatis dari absensi; dihapus lewat menu Absensi. */
  fromAttendance?: boolean;
}

export interface Attendance {
  id: string;
  userId: string;
  userName: string;
  store: string;
  date: string;
  status: (typeof ATTENDANCE_STATUSES)[number];
  amount: number;
  note: string;
}

export interface RandomRow {
  store: string;
  total: number;
  paid: number;
}

export interface BonusRow {
  store: string;
  mechanic: string;
  qty: number;
  earned: number;
  paid: number;
}

export interface SpooringRow {
  store: string;
  qty: number;
  total: number;
}

type Raw = Record<string, unknown>;

const DEDUCTION_KEY = "wheelskopi_v5_salary_deductions";
const ATTENDANCE_KEY = "wheelskopi_v5_attendances";

function readLocal<T>(key: string): T[] {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
}

const readLocalDeductions = () => readLocal<SalaryDeduction>(DEDUCTION_KEY);
const readLocalAttendances = () => readLocal<Attendance>(ATTENDANCE_KEY);

function toAttendance(row: Raw): Attendance {
  return {
    id: String(row.id ?? ""),
    userId: String(row.user_id ?? ""),
    userName: String(row.user_name ?? ""),
    store: String(row.store_name ?? ""),
    date: String(row.work_date ?? "").slice(0, 10),
    status: String(row.status ?? "Masuk") as Attendance["status"],
    amount: Number(row.amount) || 0,
    note: String(row.note ?? ""),
  };
}

function toDeduction(row: Raw): SalaryDeduction {
  return {
    id: String(row.id ?? ""),
    userId: String(row.user_id ?? ""),
    userName: String(row.user_name ?? ""),
    store: String(row.store_name ?? ""),
    date: String(row.deduct_date ?? "").slice(0, 10),
    kind: String(row.kind ?? ""),
    amount: Number(row.amount) || 0,
    note: String(row.note ?? ""),
  };
}

/** Karyawan aktif (cabang: hanya toko sendiri) dan potongan gajinya. */
export function usePayroll() {
  const { users, setUsers, rolePermissions } = useData();
  const api = isApiMode();
  const [remote, setRemote] = useState<Employee[]>([]);
  const [manualDeductions, setDeductions] = useState<SalaryDeduction[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    if (!isApiMode()) {
      setDeductions(readLocalDeductions());
      setAttendances(readLocalAttendances());
      return;
    }
    try {
      const res = await fetchJson<{ data: Raw[] }>("/api/v1/payroll/employees");
      setRemote(
        (res?.data ?? []).map((row) => ({
          id: String(row.id),
          name: String(row.name ?? ""),
          role: String(row.role ?? ""),
          store: String(row.store ?? ""),
          isMechanic: isMechanicStaff(String(row.role ?? ""), String(row.division ?? "")),
          gajiPokok: Number(row.base_salary) || 0,
          periodeGaji: row.salary_period === "Mingguan" ? "Mingguan" : "Bulanan",
        })),
      );
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat karyawan.");
    }
    try {
      const res = await fetchJson<{ data: Raw[] }>("/api/v1/payroll/deductions");
      setDeductions((res?.data ?? []).map(toDeduction));
    } catch {
      // Tanpa izin gaji: cukup daftar nama untuk memilih mekanik.
      setDeductions([]);
    }
    try {
      const res = await fetchJson<{ data: Raw[] }>("/api/v1/payroll/attendance");
      setAttendances((res?.data ?? []).map(toAttendance));
    } catch {
      setAttendances([]);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  const local = useMemo<Employee[]>(
    () =>
      users
        .filter((user) => user.status === "Aktif")
        .map((user) => ({
          id: user.id,
          name: user.name,
          role: user.role,
          store: user.store,
          isMechanic: isMechanicStaff(user.role, rolePermissions.find((entry) => entry.roleName === user.role)?.division),
          gajiPokok: user.gajiPokok,
          periodeGaji: user.periodeGaji,
        })),
    [users, rolePermissions],
  );

  // Potongan absensi ikut dihitung sebagai potongan gaji.
  const deductions = useMemo<SalaryDeduction[]>(
    () => [
      ...manualDeductions,
      ...attendances
        .filter((row) => row.amount > 0)
        .map((row) => ({
          id: `ABS-${row.id}`,
          userId: row.userId,
          userName: row.userName,
          store: row.store,
          date: row.date,
          kind: row.status,
          amount: row.amount,
          note: row.note,
          fromAttendance: true,
        })),
    ],
    [manualDeductions, attendances],
  );

  const saveAttendance = async (employee: Employee, date: string, status: Attendance["status"], note: string) => {
    if (api) {
      await fetchJson("/api/v1/payroll/attendance", {
        method: "POST",
        body: JSON.stringify({ user_id: employee.id, work_date: date, status, note }),
      });
    } else {
      const absent = status !== "Masuk" && employee.periodeGaji === "Mingguan" && utcDay(date).getUTCDay() !== 0;
      window.localStorage.setItem(
        ATTENDANCE_KEY,
        JSON.stringify([
          {
            id: `${employee.id}-${date}`,
            userId: employee.id,
            userName: employee.name,
            store: employee.store,
            date,
            status,
            amount: absent ? Math.round(employee.gajiPokok / WORK_DAYS_PER_WEEK) : 0,
            note,
          },
          ...readLocalAttendances().filter((row) => !(row.userId === employee.id && row.date === date)),
        ]),
      );
    }
    await reload();
  };

  const removeAttendance = async (id: string) => {
    if (api) {
      await fetchJson(`/api/v1/payroll/attendance/${id}`, { method: "DELETE" });
    } else {
      window.localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(readLocalAttendances().filter((row) => row.id !== id)));
    }
    await reload();
  };

  const addDeduction = async (row: Omit<SalaryDeduction, "id">) => {
    if (api) {
      await fetchJson("/api/v1/payroll/deductions", {
        method: "POST",
        body: JSON.stringify({
          user_id: row.userId,
          deduct_date: row.date,
          kind: row.kind,
          amount: row.amount,
          note: row.note,
        }),
      });
    } else {
      window.localStorage.setItem(
        DEDUCTION_KEY,
        JSON.stringify([{ ...row, id: `POT-${Date.now()}` }, ...readLocalDeductions()]),
      );
    }
    await reload();
  };

  const removeDeduction = async (id: string) => {
    if (api) {
      await fetchJson(`/api/v1/payroll/deductions/${id}`, { method: "DELETE" });
    } else {
      window.localStorage.setItem(
        DEDUCTION_KEY,
        JSON.stringify(readLocalDeductions().filter((row) => row.id !== id)),
      );
    }
    await reload();
  };

  const saveSalary = async (id: string, gajiPokok: number, periodeGaji: Employee["periodeGaji"]) => {
    if (api) {
      await fetchJson(`/api/v1/payroll/employees/${id}`, {
        method: "PUT",
        body: JSON.stringify({ base_salary: gajiPokok, salary_period: periodeGaji }),
      });
    } else {
      setUsers(users.map((user) => (user.id === id ? { ...user, gajiPokok, periodeGaji } : user)));
    }
    await reload();
  };

  return { employees: api ? remote : local, deductions, attendances, error, addDeduction, removeDeduction, saveSalary, saveAttendance, removeAttendance };
}

function isMechanicStaff(role: string, division?: string): boolean {
  return division === "mekanik" || role.trim().toLowerCase() === "mekanik";
}

/** Karyawan toko tersebut yang role-nya Mekanik atau bertanda (Mekanik). */
export function mechanicsOf(employees: Employee[], store: string): Employee[] {
  return employees.filter((employee) => (!store || employee.store === store) && employee.isMechanic);
}

interface Summary {
  bonus: BonusRow[];
  random: RandomRow[];
  spooring: SpooringRow[];
}

const emptySummary: Summary = { bonus: [], random: [], spooring: [] };

function localSummary(month: string, week: string, sellouts: SelloutRecord[], spends: DailySpendItemRecord[]): Summary {
  const bonus = new Map<string, BonusRow>();
  const random = new Map<string, RandomRow>();
  const spooring = new Map<string, SpooringRow>();
  const weekStart = weekStartOf(week);
  for (const sellout of sellouts) {
    const day = sellout.dateISO ?? parseDisplayDate(sellout.date);
    const inMonth = day.slice(0, 7) === month;
    for (const item of sellout.items) {
      if (item.kind !== "jasa") continue;
      if (!isSpooring(item.name) && day >= weekStart && day <= week) {
        const row = random.get(sellout.store) ?? { store: sellout.store, total: 0, paid: 0 };
        row.total += item.qty * item.price;
        random.set(sellout.store, row);
      }
      if (!inMonth) continue;
      if (isSpooring(item.name)) {
        const row = spooring.get(sellout.store) ?? { store: sellout.store, qty: 0, total: 0 };
        row.qty += item.qty;
        row.total += item.qty * item.price;
        spooring.set(sellout.store, row);
      }
      if (!item.mechanicName || !item.bonus) continue;
      const key = `${sellout.store}|${item.mechanicName}`;
      const row = bonus.get(key) ?? { store: sellout.store, mechanic: item.mechanicName, qty: 0, earned: 0, paid: 0 };
      row.qty += item.qty;
      row.earned += item.bonus;
      bonus.set(key, row);
    }
  }
  for (const spend of spends) {
    if (spend.category === BONUS_CATEGORY && spend.salaryPeriod?.slice(0, 7) === month) {
      const row = bonus.get(`${spend.store}|${spend.employeeName}`);
      if (row) row.paid += spend.total;
    }
    if (spend.category === KEPALA_CATEGORY && spend.salaryPeriod === week) {
      const row = random.get(spend.store);
      if (row) row.paid += spend.total;
    }
  }
  return { bonus: [...bonus.values()], random: [...random.values()], spooring: [...spooring.values()] };
}

/** Bonus mekanik dan spooring per bulan, serta jasa random per minggu (Sabtu). */
export function useBonusSummary(month: string, week: string) {
  const { sellouts, dailySpends } = useData();
  const [remote, setRemote] = useState<Summary>(emptySummary);

  useEffect(() => {
    if (!isApiMode() || !month || !week) return;
    let cancelled = false;
    fetchJson<{ data: { bonus: Raw[]; random: Raw[]; spooring: Raw[] } }>(`/api/v1/payroll/bonus?month=${month}&week=${week}`)
      .then((res) => {
        if (cancelled || !res?.data) return;
        setRemote({
          bonus: res.data.bonus.map((row) => ({
            store: String(row.store ?? ""),
            mechanic: String(row.mechanic ?? ""),
            qty: Number(row.qty) || 0,
            earned: Number(row.earned) || 0,
            paid: Number(row.paid) || 0,
          })),
          random: res.data.random.map((row) => ({
            store: String(row.store ?? ""),
            total: Number(row.total) || 0,
            paid: Number(row.paid) || 0,
          })),
          spooring: res.data.spooring.map((row) => ({
            store: String(row.store ?? ""),
            qty: Number(row.qty) || 0,
            total: Number(row.total) || 0,
          })),
        });
      })
      .catch(() => {
        if (!cancelled) setRemote(emptySummary);
      });
    return () => {
      cancelled = true;
    };
    // Muat ulang setiap daftar sellout / daily spend berubah.
  }, [month, week, sellouts, dailySpends]);

  const local = useMemo(
    () => (isApiMode() ? null : localSummary(month, week, sellouts, dailySpends)),
    [month, week, sellouts, dailySpends],
  );

  return local ?? remote;
}
