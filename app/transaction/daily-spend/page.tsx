"use client";

import { useMemo, useState } from "react";
import { Plus, Wallet, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { rupiah } from "@/lib/dashboard-data";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { dailySpendFinanceEntry, upsertFinanceLedger } from "@/lib/integration";
import { useBranchOptions, useShowBranchFilter, useFormStores } from "@/lib/use-branch-options";
import { isApiMode } from "@/lib/api";
import { parseDisplayDate } from "@/lib/display-date";
import { BONUS_CATEGORY, useBonusSummary, usePayroll, type BonusRow } from "@/lib/payroll";
import {
  displayDate,
  todayInputDate,
  type DailySpendItemRecord,
} from "@/lib/transaction-data";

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
}

const emptyForm: SpendForm = {
  date: "",
  store: "",
  description: "",
  category: "Operasional",
  amount: "0",
  salary: "0",
  employeeId: "",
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
  const { dailySpends: records, setDailySpends: setRecords, financeStores, setFinanceStores } = useData();
  const { employees: allEmployees, deductions } = usePayroll();
  const [bonusDate, setBonusDate] = useState(() => todayInputDate());
  const summary = useBonusSummary(bonusDate);
  const { storeNames, pickStore } = useFormStores();

  const can = useCan();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branchFilter, setBranchFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const { form, setForm, startCreate, preserveDraft, discardDraft } =
    useModalDraft<SpendForm>(emptyForm);
  const [error, setError] = useState("");

  const filtered = useMemo(
    () =>
      records.filter(
        (row) => branchFilter === "All" || row.store === branchFilter,
      ),
    [records, branchFilter],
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
  const spooringRows = summary.spooring.filter((row) => inBranch(row.store));
  const spooringQty = spooringRows.reduce((sum, row) => sum + row.qty, 0);
  const spooringTotal = spooringRows.reduce((sum, row) => sum + row.total, 0);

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
    if (unpaid <= 0) return;
    if (isDayClosed(row.store, bonusDate)) {
      window.alert("Finance Store tanggal ini sudah ditutup.");
      return;
    }
    if (!window.confirm(`Bayar bonus ${row.mechanic} ${rupiah.format(unpaid)}?`)) return;
    addRecord({
      id: `DS-BONUS-${records.length + 1}-${row.mechanic}`,
      date: displayDate(bonusDate),
      dateISO: bonusDate,
      store: row.store,
      description: `Bonus jasa ${row.mechanic} (${row.qty} pengerjaan)`,
      category: BONUS_CATEGORY,
      amount: unpaid,
      spooring: 0,
      salary: 0,
      employeeName: row.mechanic,
      salaryPeriod: bonusDate,
      total: unpaid,
      status: "Approved",
      createdAt: new Date().toLocaleDateString("id-ID"),
    });
  };

  const openCreate = () => {
    startCreate({
      ...emptyForm,
      date: todayInputDate(),
      store: storeNames[0] ?? "",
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

    if (amount <= 0 && salary <= 0) {
      setError("Isi nominal spend atau gaji.");

      return;
    }

    if (salary > 0 && !selectedEmployee) {
      setError("Pilih karyawan dari List Karyawan jika mengisi gaji.");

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
              Input pengeluaran harian toko: belanja, gaji, dan bonus jasa
              mekanik. Total otomatis mengurangi Sisa di Finance Store pada
              tanggal yang sama.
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

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="surface p-4 lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Bonus jasa mekanik</h2>
              <input type="date" value={bonusDate} onChange={(event) => setBonusDate(event.target.value || todayInputDate())} className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm" aria-label="Tanggal bonus" />
            </div>
            {bonusRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">Belum ada jasa berbonus di tanggal ini. Pilih mekanik saat input jasa di Sellout.</p>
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
                      ) : can("daily-spend", "input") ? (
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
            <h2 className="mb-3 text-sm font-semibold">Spooring bulan {bonusDate.slice(0, 7)}</h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Jumlah jasa</dt><dd className="font-mono">{spooringQty}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Total spooring</dt><dd className="font-mono">{rupiah.format(spooringTotal)}</dd></div>
              <div className="flex justify-between gap-2 font-semibold"><dt>Bagian toko 70%</dt><dd className="font-mono">{rupiah.format(spooringTotal * 0.7)}</dd></div>
            </dl>
            <p className="mt-2 text-[11px] text-muted-foreground">Informasi saja, tidak mengurangi kas.</p>
          </div>
        </div>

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
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={hasLegacySpooring ? 9 : 8}
                      className="px-4 py-14 text-center text-sm text-muted-foreground"
                    >
                      Belum ada data daily spend.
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
                      <td className={tdClass}>{row.category}</td>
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
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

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
                    onChange={(event) =>
                      setForm({ ...form, date: event.target.value })
                    }
                    className={fieldClass}
                  />
                </label>
                {pickStore && (
<label className="space-y-1.5 text-sm">
                  <span className="font-medium">Store</span>
                  <select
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
                        {employee.name} - {employee.role}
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
              </div>

              <div className="rounded-2xl border border-border bg-muted/40 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Wallet className="size-4" />
                    Total (spend + gaji)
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
