"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { parseDisplayDate } from "@/lib/display-date";
import type { DailySpendItemRecord, SelloutRecord } from "@/lib/transaction-data";

export const BONUS_CATEGORY = "Bonus Jasa";
export const DEDUCTION_KINDS = ["Terlambat", "Tidak Masuk", "Kasbon", "Lainnya"];

export interface Employee {
  id: string;
  name: string;
  role: string;
  store: string;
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

function readLocalDeductions(): SalaryDeduction[] {
  try {
    return JSON.parse(window.localStorage.getItem(DEDUCTION_KEY) ?? "[]");
  } catch {
    return [];
  }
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
  const { users, setUsers } = useData();
  const api = isApiMode();
  const [remote, setRemote] = useState<Employee[]>([]);
  const [deductions, setDeductions] = useState<SalaryDeduction[]>([]);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    if (!isApiMode()) {
      setDeductions(readLocalDeductions());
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
          gajiPokok: user.gajiPokok,
          periodeGaji: user.periodeGaji,
        })),
    [users],
  );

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

  return { employees: api ? remote : local, deductions, error, addDeduction, removeDeduction, saveSalary };
}

/** Mekanik toko tersebut; bila tidak ada role Mekanik, semua karyawan toko. */
export function mechanicsOf(employees: Employee[], store: string): Employee[] {
  const inStore = employees.filter((employee) => !store || employee.store === store);
  const mechanics = inStore.filter((employee) => employee.role.trim().toLowerCase() === "mekanik");
  return mechanics.length > 0 ? mechanics : inStore;
}

function localSummary(date: string, sellouts: SelloutRecord[], spends: DailySpendItemRecord[]) {
  const bonus = new Map<string, BonusRow>();
  const spooring = new Map<string, SpooringRow>();
  for (const sellout of sellouts) {
    const day = sellout.dateISO ?? parseDisplayDate(sellout.date);
    if (day.slice(0, 7) !== date.slice(0, 7)) continue;
    for (const item of sellout.items) {
      if (item.kind !== "jasa") continue;
      if (/spooring/i.test(item.name)) {
        const row = spooring.get(sellout.store) ?? { store: sellout.store, qty: 0, total: 0 };
        row.qty += item.qty;
        row.total += item.qty * item.price;
        spooring.set(sellout.store, row);
      }
      if (day !== date || !item.mechanicName || !item.bonus) continue;
      const key = `${sellout.store}|${item.mechanicName}`;
      const row = bonus.get(key) ?? { store: sellout.store, mechanic: item.mechanicName, qty: 0, earned: 0, paid: 0 };
      row.qty += item.qty;
      row.earned += item.bonus;
      bonus.set(key, row);
    }
  }
  for (const spend of spends) {
    if (spend.category !== BONUS_CATEGORY || spend.salaryPeriod !== date) continue;
    const row = bonus.get(`${spend.store}|${spend.employeeName}`);
    if (row) row.paid += spend.total;
  }
  return { bonus: [...bonus.values()], spooring: [...spooring.values()] };
}

/** Bonus mekanik pada satu tanggal dan jasa spooring pada bulan tersebut. */
export function useBonusSummary(date: string) {
  const { sellouts, dailySpends } = useData();
  const [remote, setRemote] = useState<{ bonus: BonusRow[]; spooring: SpooringRow[] }>({ bonus: [], spooring: [] });

  useEffect(() => {
    if (!isApiMode() || !date) return;
    let cancelled = false;
    fetchJson<{ data: { bonus: Raw[]; spooring: Raw[] } }>(`/api/v1/payroll/bonus?date=${date}`)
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
          spooring: res.data.spooring.map((row) => ({
            store: String(row.store ?? ""),
            qty: Number(row.qty) || 0,
            total: Number(row.total) || 0,
          })),
        });
      })
      .catch(() => {
        if (!cancelled) setRemote({ bonus: [], spooring: [] });
      });
    return () => {
      cancelled = true;
    };
    // Muat ulang setiap daftar sellout / daily spend berubah.
  }, [date, sellouts, dailySpends]);

  const local = useMemo(
    () => (isApiMode() ? null : localSummary(date, sellouts, dailySpends)),
    [date, sellouts, dailySpends],
  );

  return local ?? remote;
}
