"use client";

import { displayRole } from "@/lib/auth";
import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, Wallet, X } from "lucide-react";
import { useCurrentUser } from "@/lib/use-current-user";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { rupiah } from "@/lib/dashboard-data";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { dailySpendFinanceEntry, upsertFinanceLedger } from "@/lib/integration";
import { useBranchOptions, useShowBranchFilter, useFormStores, usePusatStores } from "@/lib/use-branch-options";
import { isApiMode } from "@/lib/api";
import { parseDisplayDate } from "@/lib/display-date";
import {
  BONUS_CATEGORY,
  KEPALA_CATEGORY,
  KEPALA_SHARE,
  isSaturday,
  lastDayOfMonth,
  saturdayOf,
  useBonusSummary,
  usePayroll,
  weekStartOf,
  type BonusRow,
  type RandomRow,
} from "@/lib/payroll";
import {
  displayDate,
  todayInputDate,
  type DailySpendItemRecord,
} from "@/lib/transaction-data";
import { POS_KEYS, posLabel, usePosSettings, type PosKey } from "@/lib/pos";
import { purchaseSpendRows } from "@/lib/purchase-spend";
import { useSeesAllSpend } from "@/lib/role-limits";

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";

const PAGE_SIZE = 8;

const categories = [
  "Operasional",
  "Gaji",
  BONUS_CATEGORY,
  "Listrik & Air",
  "Sewa",
  "Marketing",
  "Lain-lain",
];

interface SpendForm {
  date: string;
  store: string;
  description: string;
  category: string;
  amount: string;
  salary: string;
  employeeId: string;
  pos: string;
}

const emptyForm: SpendForm = {
  date: "",
  store: "",
  description: "",
  category: "Operasional",
  amount: "0",
  salary: "0",
  employeeId: "",
  pos: "",
};

function isoWeekKey(value: string) {
  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) return value;

  const target = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );

  const dayNumber = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNumber);

  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));

  const weekNumber = Math.ceil(
    ((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );

  return `${target.getUTCFullYear()}-W${String(weekNumber).padStart(2, "0")}`;
}

export default function DailySpendPage() {
  const { dailySpends: records, setDailySpends: setRecords, financeStores, setFinanceStores, purchaseOrders, products } = useData();
  const seesAll = useSeesAllSpend();
  const { employees: allEmployees, deductions } = usePayroll();
  const [bonusMonth, setBonusMonth] = useState(() => todayInputDate().slice(0, 7));
  const [week, setWeek] = useState(() => saturdayOf(todayInputDate()));
  const summary = useBonusSummary(bonusMonth, week);
  const { storeNames, pickStore } = useFormStores();

  const can = useCan();
  const pusat = usePusatStores();
  // Revisi/hapus daily spend hanya untuk Administrator.
  const isAdmin = useCurrentUser().role.toLowerCase() === "administrator";
  const [revising, setRevising] = useState<DailySpendItemRecord | null>(null);
  const [revision, setRevision] = useState({ number: "", date: "", store: "", total: 0 });
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branchFilter, setBranchFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const { form, setForm, startCreate, preserveDraft, discardDraft } =
    useModalDraft<SpendForm>(emptyForm);
  const [error, setError] = useState("");

  // Tanggal hari ini diperbarui sendiri, jadi halaman yang dibiarkan terbuka ikut ganti hari.
  const [today, setToday] = useState(() => todayInputDate());
  useEffect(() => {
    const timer = setInterval(() => setToday(todayInputDate()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // null = ikut hari ini (seperti Finance Store), "" = semua tanggal.
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const date = pickedDate ?? today;
  const selectDate = (value: string) => {
    setPickedDate(value === todayInputDate() ? null : value);
    setPage(1);
  };

  usePosSettings();
  const [posFilter, setPosFilter] = useState<"" | PosKey>("");
  // Backoffice melihat input semua orang ditambah pembayaran supplier; penjual hanya input penjual (disaring server).
  const listed = useMemo(
    () => (seesAll ? [...records, ...purchaseSpendRows(purchaseOrders, products)].sort((a, b) => (b.dateISO ?? "").localeCompare(a.dateISO ?? "")) : records),
    [seesAll, records, purchaseOrders, products],
  );
  const scoped = useMemo(
    () =>
      listed.filter(
        (row) =>
          !pusat.has(row.store) &&
          (branchFilter === "All" || row.store === branchFilter) &&
          (!date || (row.dateISO ?? parseDisplayDate(row.date)) === date),
      ),
    [listed, branchFilter, date, pusat],
  );
  const filtered = posFilter ? scoped.filter((row) => row.pos === posFilter) : scoped;
  const labelStore = branchFilter === "All" ? (storeNames.length === 1 ? storeNames[0] : "") : branchFilter;

  // Total dari semua baris yang lolos filter (bukan hanya halaman tabel yang tampil).
  const totals = filtered.reduce(
    (sum, row) => ({
      amount: sum.amount + row.amount,
      salary: sum.salary + row.salary,
      total: sum.total + row.total,
    }),
    { amount: 0, salary: 0, total: 0 },
  );

  const { page: currentPage, rows: pagedRecords } = paginateRows(filtered, page, PAGE_SIZE);

  const employees = allEmployees.filter((user) => user.store === form.store);

  const selectedEmployee = allEmployees.find((user) => user.id === form.employeeId);

  const periodKey = (value: string, periode: "Mingguan" | "Bulanan") =>
    periode === "Mingguan" ? isoWeekKey(value) : value.slice(0, 7);

  const salaryPeriod = selectedEmployee ? periodKey(form.date, selectedEmployee.periodeGaji) : "";

  const salaryPeriodLabel = selectedEmployee
    ? `${selectedEmployee.periodeGaji} ${salaryPeriod}`
    : "";

  // Potongan gaji pada periode yang sama (diisi di menu Gaji Karyawan).
  const deductionFor = (employeeId: string, date: string, periode: "Mingguan" | "Bulanan") =>
    deductions
      .filter((row) => row.userId === employeeId && periodKey(row.date, periode) === periodKey(date, periode))
      .reduce((sum, row) => sum + row.amount, 0);

  const deductionTotal = selectedEmployee
    ? deductionFor(selectedEmployee.id, form.date, selectedEmployee.periodeGaji)
    : 0;

  const salary = Number(form.salary) || 0;
  const amount = Number(form.amount) || 0;
  const total = amount + salary;

  const inBranch = (store: string) => branchFilter === "All" || store === branchFilter;
  const bonusRows = summary.bonus.filter((row) => inBranch(row.store));
  const randomRows = summary.random.filter((row) => inBranch(row.store));
  // Bonus bulanan dibayar akhir bulan; jasa random hanya hari Sabtu.
  const bonusDue = today >= lastDayOfMonth(bonusMonth);
  const weekPayable = isSaturday(today) && week <= today;
  const headOf = (store: string) =>
    allEmployees.find((user) => user.store === store && user.role.trim().toLowerCase() === "kepala toko");

  // Data lama masih menyimpan potongan spooring; kolomnya hanya tampil bila ada.
  const hasLegacySpooring = filtered.some((row) => row.spooring > 0);

  const isDayClosed = (store: string, date: string) =>
    financeStores.some(
      (row) => row.store === store && parseDisplayDate(row.date) === date && row.status === "Closed",
    );

  const addRecord = (record: DailySpendItemRecord) => {
    setRecords([record, ...records]);
    // Mode API: server yang mencatat ke Finance Store.
    if (isApiMode()) return;
    setFinanceStores((current) =>
      upsertFinanceLedger(current, {
        store: record.store,
        date: record.date,
        entries: [dailySpendFinanceEntry(record.id, record.description, record.total)],
      }),
    );
  };

  const payBonus = (row: BonusRow) => {
    const unpaid = row.earned - row.paid;
    if (unpaid <= 0 || !bonusDue) return;
    if (isDayClosed(row.store, today)) {
      window.alert("Finance Store hari ini sudah ditutup.");
      return;
    }
    if (!window.confirm(`Bayar bonus ${row.mechanic} bulan ${bonusMonth} ${rupiah.format(unpaid)}?`)) return;
    addRecord({
      id: `DS-BONUS-${records.length + 1}-${row.mechanic}`,
      date: displayDate(today),
      dateISO: today,
      store: row.store,
      description: `Bonus jasa ${row.mechanic} ${bonusMonth} (${row.qty} pengerjaan)`,
      category: BONUS_CATEGORY,
      pos: "sorted",
      amount: unpaid,
      spooring: 0,
      salary: 0,
      employeeName: row.mechanic,
      salaryPeriod: bonusMonth,
      salaryPeriodType: "Bulanan",
      total: unpaid,
      status: "Approved",
      createdAt: new Date().toLocaleDateString("id-ID"),
    });
  };

  const payHead = (row: RandomRow) => {
    const head = headOf(row.store);
    const unpaid = Math.round(row.total * KEPALA_SHARE) - row.paid;
    if (!head || unpaid <= 0 || !weekPayable) return;
    if (isDayClosed(row.store, today)) {
      window.alert("Finance Store hari ini sudah ditutup.");
      return;
    }
    if (!window.confirm(`Bayar jasa Kepala Toko ${head.name} ${rupiah.format(unpaid)}?`)) return;
    addRecord({
      id: `DS-KEPALA-${records.length + 1}-${head.name}`,
      date: displayDate(today),
      dateISO: today,
      store: row.store,
      description: `Jasa random 30% ${displayDate(weekStartOf(week))} - ${displayDate(week)}`,
      category: KEPALA_CATEGORY,
      pos: "sorted",
      amount: unpaid,
      spooring: 0,
      salary: 0,
      employeeId: head.id,
      employeeName: head.name,
      salaryPeriod: week,
      salaryPeriodType: "Mingguan",
      total: unpaid,
      status: "Approved",
      createdAt: new Date().toLocaleDateString("id-ID"),
    });
  };

  // Baris pembayaran supplier berasal dari PO, bukan data Daily Spend.
  const isEditable = (row: DailySpendItemRecord) => records.some((entry) => entry.id === row.id);

  const openRevision = (row: DailySpendItemRecord) => {
    setRevising(row);
    setRevision({ number: row.number ?? "", date: row.dateISO ?? row.date, store: row.store, total: row.total });
  };

  const saveRevision = (event: React.FormEvent) => {
    event.preventDefault();
    if (!revising) return;
    const amount = Math.max(0, revision.total - revising.salary + revising.spooring * 0.3);
    setRecords(records.map((row) =>
      row.id === revising.id
        ? {
            ...row,
            number: revision.number.trim() || row.number,
            date: displayDate(revision.date),
            dateISO: revision.date,
            store: revision.store,
            amount,
            total: revision.total,
            history: [...(row.history ?? []), `Direvisi pada ${new Date().toLocaleDateString("id-ID")}`],
          }
        : row,
    ));
    setRevising(null);
  };

  const removeSpend = (row: DailySpendItemRecord) => {
    if (window.confirm(`Hapus daily spend ${row.number ?? ""} (${rupiah.format(row.total)})?`)) {
      setRecords(records.filter((entry) => entry.id !== row.id));
    }
  };

  const openCreate = () => {
    startCreate({
      ...emptyForm,
      date: todayInputDate(),
      store: pickStore ? (branchFilter === "All" ? "" : branchFilter) : (storeNames[0] ?? ""),
      // Kartu pos yang sedang dipilih langsung terisi di form.
      pos: posFilter,
    });
    setError("");
    setIsOpen(true);
  };

  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!form.description.trim()) {
      setError("Description wajib diisi.");

      return;
    }

    if (!form.pos) {
      setError("Pilih pos pengeluaran.");

      return;
    }

    if (amount <= 0 && salary <= 0) {
      setError("Isi nominal spend atau gaji.");

      return;
    }

    if (salary > 0 && !selectedEmployee) {
      setError("Pilih karyawan dari List Karyawan jika mengisi gaji.");

      return;
    }

    if (salary > 0 && selectedEmployee?.periodeGaji === "Mingguan" && !isSaturday(form.date)) {
      setError("Gaji mingguan keluar di hari Sabtu. Pilih tanggal Sabtu.");

      return;
    }

    if (
      salary > 0 &&
      selectedEmployee &&
      records.some(
        (row) =>
          row.salary > 0 &&
          (row.employeeId === selectedEmployee.id ||
            row.employeeName === selectedEmployee.name) &&
          row.salaryPeriod === salaryPeriod,
      )
    ) {
      setError(
        `Gaji ${selectedEmployee.name} untuk periode ${salaryPeriodLabel} sudah diinput.`,
      );

      return;
    }

    const record: DailySpendItemRecord = {
      id: `DS-${records.length + 1}-${form.description}`,
      date: displayDate(form.date),
      dateISO: form.date,
      store: form.store,
      description: form.description,
      category: form.category,
      pos: form.pos,
      amount,
      spooring: 0,
      salary,
      employeeId: salary > 0 ? selectedEmployee?.id : undefined,
      employeeName: salary > 0 ? selectedEmployee?.name : undefined,
      salaryPeriod: salary > 0 ? salaryPeriod : undefined,
      salaryPeriodType:
        salary > 0 ? selectedEmployee?.periodeGaji ?? "Bulanan" : undefined,
      total,
      status: "Approved",
      createdAt: new Date().toLocaleDateString("id-ID"),
    };

    if (isDayClosed(record.store, form.date)) {
      setError("Finance Store tanggal ini sudah ditutup.");
      return;
    }

    addRecord(record);
    selectDate(form.date);
    discardDraft();
    setIsOpen(false);
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">
              Transaction
            </p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Daily Spend
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {seesAll
                ? "Semua pengeluaran harian: input penjual, Backoffice, dan pembayaran ke supplier (cicil / lunas). Total mengurangi Sisa di Finance Store pada tanggal yang sama."
                : "Input pengeluaran harian toko. Yang tampil hanya input penjual di toko ini."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showBranchFilter && (
              <select
                value={branchFilter}
                onChange={(event) => {
                  setBranchFilter(event.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm outline-none focus:border-primary/50"
                aria-label="Filter cabang"
              >
                <option value="All">Semua Cabang</option>
                {branchOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}
            {can("daily-spend", "input") && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
              >
                <Plus className="size-4" />
                Tambah Daily Spend
              </button>
            )}
          </div>
        </header>

        <div className="surface flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(event) => selectDate(event.target.value)}
              className="rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50"
              aria-label="Filter tanggal"
            />
            {date !== today && (
              <button
                type="button"
                onClick={() => selectDate(today)}
                className="rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground"
              >
                Hari ini
              </button>
            )}
            {date && (
              <button
                type="button"
                onClick={() => selectDate("")}
                className="rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground"
              >
                Semua tanggal
              </button>
            )}
          </div>
          <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
            {date ? displayDate(date) : "Semua tanggal"} • {filtered.length} transaksi
          </p>
        </div>

        {seesAll && (<>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label="Filter pos">
          {POS_KEYS.map((key) => (
            <button key={key} type="button" aria-pressed={posFilter === key} onClick={() => { setPosFilter(posFilter === key ? "" : key); setPage(1); }} className={`surface p-4 text-left ${posFilter === key ? "ring-2 ring-primary" : ""}`}>
              <span className="block text-xs text-muted-foreground">{posLabel(key, labelStore)}</span>
              <span className="mt-1 block font-semibold tabular-nums">{rupiah.format(scoped.reduce((sum, row) => sum + (row.pos === key ? row.total : 0), 0))}</span>
            </button>
          ))}
        </div>

        <div className="surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Bonus spooring mekanik (bulanan)</h2>
              <p className="text-xs text-muted-foreground">Dibayar akhir bulan, mulai {displayDate(lastDayOfMonth(bonusMonth))}.</p>
            </div>
            <input type="month" value={bonusMonth} onChange={(event) => setBonusMonth(event.target.value || today.slice(0, 7))} className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm" aria-label="Bulan bonus" />
          </div>
          {bonusRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada bonus di bulan ini. Pilih mekanik saat input Spooring di Sellout.</p>
          ) : (
            <ul className="space-y-2">
              {bonusRows.map((row) => (
                <li key={`${row.store}-${row.mechanic}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">{row.mechanic}</span>
                    <span className="text-muted-foreground"> · {row.store} · {row.qty} jasa</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-mono font-semibold">{rupiah.format(row.earned)}</span>
                    {row.earned - row.paid <= 0 ? (
                      <span className="rounded-full bg-success-soft px-2.5 py-1 text-[10px] font-semibold text-success">Sudah dibayar</span>
                    ) : can("daily-spend", "input") && bonusDue ? (
                      <button type="button" onClick={() => payBonus(row)} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
                        Bayar {rupiah.format(row.earned - row.paid)}
                      </button>
                    ) : (
                      <span className="text-xs text-muted-foreground">Belum dibayar</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Jasa random: 30% Kepala Toko (mingguan)</h2>
              <p className="text-xs text-muted-foreground">
                Periode {displayDate(weekStartOf(week))} - {displayDate(week)}. Pembayaran hanya hari Sabtu.
              </p>
            </div>
            <input type="date" value={week} onChange={(event) => setWeek(saturdayOf(event.target.value || today))} className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm" aria-label="Minggu jasa random" />
          </div>
          {randomRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada jasa random di minggu ini.</p>
          ) : (
            <ul className="space-y-2">
              {randomRows.map((row) => {
                const share = Math.round(row.total * KEPALA_SHARE);
                const unpaid = share - row.paid;
                const head = headOf(row.store);
                return (
                  <li key={row.store} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2 text-sm">
                    <span>
                      <span className="font-medium">{row.store}</span>
                      <span className="text-muted-foreground"> · {head ? head.name : "Belum ada Kepala Toko"}</span>
                      <span className="block text-xs text-muted-foreground">
                        Total jasa {rupiah.format(row.total)} · Kepala Toko 30% {rupiah.format(share)} · Bagian toko 70% {rupiah.format(row.total - share)}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="font-mono font-semibold">{rupiah.format(share)}</span>
                      {unpaid <= 0 ? (
                        <span className="rounded-full bg-success-soft px-2.5 py-1 text-[10px] font-semibold text-success">Sudah dibayar</span>
                      ) : can("daily-spend", "input") && weekPayable && head ? (
                        <button type="button" onClick={() => payHead(row)} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
                          Bayar {rupiah.format(unpaid)}
                        </button>
                      ) : (
                        <span className="text-xs text-muted-foreground">Belum dibayar</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        </>)}

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Tanggal</th>
                  <th className={thClass}>Store</th>
                  <th className={thClass}>Description</th>
                  <th className={thClass}>Category</th>
                  <th className={thClass}>Karyawan</th>
                  <th className={`${thClass} text-right`}>Spend</th>
                  {hasLegacySpooring && <th className={`${thClass} text-right`}>30% Spooring (lama)</th>}
                  <th className={`${thClass} text-right`}>Gaji</th>
                  <th className={`${thClass} text-right`}>Total</th>
                  {isAdmin && <th className={`${thClass} text-center`}>Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={(hasLegacySpooring ? 9 : 8) + Number(isAdmin)}
                      className="px-4 py-14 text-center text-sm text-muted-foreground"
                    >
                      {date ? `Belum ada daily spend pada ${displayDate(date)}.` : "Belum ada data daily spend."}
                    </td>
                  </tr>
                ) : (
                  pagedRecords.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className={tdClass}>{displayDate(row.date)}</td>
                      <td className={tdClass}>{row.store}</td>
                      <td className={`${tdClass} font-medium`}>
                        {row.description}
                      </td>
                      <td className={tdClass}>
                        {row.category}
                        {row.pos && <span className="block text-[10px] text-muted-foreground">{posLabel(row.pos as PosKey, row.store)}</span>}
                      </td>
                      <td className={tdClass}>
                        {row.employeeName ? (
                          <div>
                            <p className="font-medium">{row.employeeName}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {row.salaryPeriodType
                                ? `${row.salaryPeriodType} · `
                                : ""}
                              {row.salaryPeriod}
                            </p>
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className={`${tdClass} text-right font-mono`}>
                        {rupiah.format(row.amount)}
                      </td>
                      {hasLegacySpooring && (
                        <td className={`${tdClass} text-right font-mono`}>
                          {rupiah.format(row.spooring * 0.3)}
                        </td>
                      )}
                      <td className={`${tdClass} text-right font-mono`}>
                        {rupiah.format(row.salary)}
                      </td>
                      <td
                        className={`${tdClass} text-right font-mono font-semibold`}
                      >
                        {rupiah.format(row.total)}
                      </td>
                      {isAdmin && (
                        <td className={`${tdClass} text-center`}>
                          {row.category === "Tukar Tambah" ? (
                            <span className="text-xs text-muted-foreground">Ubah di Tukar Tambah</span>
                          ) : isEditable(row) && (
                            <div className="flex justify-center gap-2">
                              <button type="button" onClick={() => openRevision(row)} className="rounded-lg bg-primary p-2 text-primary-foreground hover:bg-primary/90" title="Revisi"><Pencil className="size-4" /></button>
                              <button type="button" onClick={() => removeSpend(row)} className="rounded-lg bg-red-600 p-2 text-white hover:bg-red-700" title="Hapus"><Trash2 className="size-4" /></button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              {seesAll && filtered.length > 0 && (
                <tfoot className="border-t-2 border-border bg-muted/50 font-semibold">
                  <tr>
                    <td className={tdClass} colSpan={5}>Total Keseluruhan</td>
                    <td className={`${tdClass} text-right font-mono`}>{rupiah.format(totals.amount)}</td>
                    {hasLegacySpooring && <td />}
                    <td className={`${tdClass} text-right font-mono`}>{rupiah.format(totals.salary)}</td>
                    <td className={`${tdClass} text-right font-mono`}>{rupiah.format(totals.total)}</td>
                    {isAdmin && <td />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

      {revising && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setRevising(null))}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Revisi Daily Spend</h2>
              <button type="button" onClick={() => setRevising(null)} className="text-muted-foreground hover:text-danger"><X className="size-5" /></button>
            </div>
            <form onSubmit={saveRevision} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Number Daily (kosong = tetap)</span>
                  <input value={revision.number} onChange={(event) => setRevision({ ...revision, number: event.target.value })} className={fieldClass} />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Tanggal</span>
                  <input type="date" required value={revision.date} onChange={(event) => setRevision({ ...revision, date: event.target.value })} className={fieldClass} />
                </label>
                {pickStore && (
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Store</span>
                    <select value={revision.store} onChange={(event) => setRevision({ ...revision, store: event.target.value })} className={fieldClass}>
                      {storeNames.map((store) => (<option key={store}>{store}</option>))}
                    </select>
                  </label>
                )}
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Total</span>
                  <input type="number" min={0} required value={revision.total} onChange={(event) => setRevision({ ...revision, total: Number(event.target.value) })} className={fieldClass} />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRevising(null)} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Batal</button>
                <button type="submit" className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">Simpan Revisi</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsOpen(false); })}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                Tambah Daily Spend
              </h2>
              <button
                type="button"
                onClick={() => { discardDraft(); setIsOpen(false); }}
                className="text-muted-foreground hover:text-danger"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Tanggal Spend</span>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(event) => {
                      const date = event.target.value;
                      setForm({
                        ...form,
                        date,
                        salary: selectedEmployee
                          ? String(Math.max(0, selectedEmployee.gajiPokok - deductionFor(selectedEmployee.id, date, selectedEmployee.periodeGaji)))
                          : form.salary,
                      });
                    }}
                    className={fieldClass}
                  />
                </label>
                {pickStore && (
<label className="space-y-1.5 text-sm">
                  <span className="font-medium">Store</span>
                  <select
                    required
                    value={form.store}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        store: event.target.value,
                        employeeId: "",
                        salary: "0",
                      })
                    }
                    className={fieldClass}
                  >
                    <option value="">Pilih cabang dulu</option>
                    {storeNames.map((store) => (
                      <option key={store}>{store}</option>
                    ))}
                  </select>
                </label>
)}
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Description</span>
                  <input
                    required
                    value={form.description}
                    onChange={(event) =>
                      setForm({ ...form, description: event.target.value })
                    }
                    placeholder="Pembelian perlengkapan toko"
                    className={fieldClass}
                  />
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Pos Pengeluaran</span>
                  <select required value={form.pos} onChange={(event) => setForm({ ...form, pos: event.target.value })} className={fieldClass}>
                    <option value="">Pilih pos</option>
                    {POS_KEYS.map((key) => (<option key={key} value={key}>{posLabel(key, form.store)}</option>))}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Category</span>
                  <select
                    value={form.category}
                    onChange={(event) =>
                      setForm({ ...form, category: event.target.value })
                    }
                    className={fieldClass}
                  >
                    {categories.map((category) => (
                      <option key={category}>{category}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Spend (Rp)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.amount}
                    onChange={(event) =>
                      setForm({ ...form, amount: event.target.value })
                    }
                    className={fieldClass}
                  />
                </label>
                {seesAll && (<>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Karyawan (List Karyawan)</span>
                  <select
                    value={form.employeeId}
                    onChange={(event) => {
                      const employee = allEmployees.find(
                        (user) => user.id === event.target.value,
                      );

                      setForm({
                        ...form,
                        employeeId: event.target.value,
                        salary: employee
                          ? String(Math.max(0, employee.gajiPokok - deductionFor(employee.id, form.date, employee.periodeGaji)))
                          : "0",
                      });
                    }}
                    className={fieldClass}
                  >
                    <option value="">Tanpa gaji / pilih karyawan</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name} - {displayRole(employee.role)}
                      </option>
                    ))}
                  </select>
                  {selectedEmployee && (
                    <span className="block text-[11px] text-muted-foreground">
                      Periode {salaryPeriodLabel} · Gaji pokok {rupiah.format(selectedEmployee.gajiPokok)}
                      {deductionTotal > 0 ? ` · Potongan ${rupiah.format(deductionTotal)}` : ""}
                    </span>
                  )}
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Gaji (Rp)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.salary}
                    onChange={(event) =>
                      setForm({ ...form, salary: event.target.value })
                    }
                    className={fieldClass}
                  />
                </label>
                </>)}
              </div>

              <div className="rounded-2xl border border-border bg-muted/40 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Wallet className="size-4" />
                    {seesAll ? "Total (spend + gaji)" : "Total"}
                  </span>
                  <span className="font-mono text-lg font-semibold">
                    {rupiah.format(total)}
                  </span>
                </div>
              </div>

              {error && (
                <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { discardDraft(); setIsOpen(false); }}
                  className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
