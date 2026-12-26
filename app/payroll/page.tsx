"use client";

import { displayRole } from "@/lib/auth";
import { useState } from "react";
import { CalendarCheck, Eye, MinusCircle, Pencil, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { rupiah } from "@/lib/dashboard-data";
import { useData } from "@/lib/context/data-context";
import { parseDisplayDate } from "@/lib/display-date";
import { closeOnBackdrop } from "@/lib/modal";
import { ATTENDANCE_STATUSES, BONUS_CATEGORY, DEDUCTION_KINDS, KEPALA_CATEGORY, usePayroll, type Attendance, type Employee } from "@/lib/payroll";
import { useCan } from "@/lib/permissions";
import { displayDate, todayInputDate } from "@/lib/transaction-data";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";

const PAGE_SIZE = 10;

type Modal = { type: "salary" | "deduction" | "detail" | "attendance"; employee: Employee };

const titles: Record<Modal["type"], string> = {
  salary: "Gaji Pokok",
  deduction: "Tambah Potongan",
  detail: "Rincian Potongan",
  attendance: "Absensi",
};

export default function PayrollPage() {
  const { employees, deductions, attendances, error, addDeduction, removeDeduction, saveSalary, saveAttendance, removeAttendance } = usePayroll();
  const { dailySpends } = useData();
  const can = useCan();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branch, setBranch] = useState("All");
  const [month, setMonth] = useState(() => todayInputDate().slice(0, 7));
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal | null>(null);
  const [salaryForm, setSalaryForm] = useState({ gaji: "0", periode: "Bulanan" as Employee["periodeGaji"] });
  const [form, setForm] = useState({ date: "", kind: DEDUCTION_KINDS[0], amount: "", note: "" });
  const [attendanceForm, setAttendanceForm] = useState({ date: "", status: "Masuk" as Attendance["status"], note: "" });
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const filtered = employees.filter((row) => branch === "All" || row.store === branch);
  const { page: currentPage, rows } = paginateRows(filtered, page, PAGE_SIZE);

  const monthDeductions = (employee: Employee) =>
    deductions.filter((row) => row.userId === employee.id && row.date.slice(0, 7) === month);

  const monthAttendance = (employee: Employee) =>
    attendances.filter((row) => row.userId === employee.id && row.date.slice(0, 7) === month);

  /** Ringkasan izin/sakit/tidak masuk, mis. "Izin 1 · Sakit 2". */
  const absenceSummary = (employee: Employee) =>
    ATTENDANCE_STATUSES.filter((status) => status !== "Masuk")
      .map((status) => ({ status, count: monthAttendance(employee).filter((row) => row.status === status).length }))
      .filter((row) => row.count > 0)
      .map((row) => `${row.status} ${row.count}`)
      .join(" · ") || "-";

  // Gaji & bonus yang sudah dibayar lewat Daily Spend pada bulan terpilih.
  const paid = (employee: Employee) => {
    let salary = 0;
    let bonus = 0;
    for (const row of dailySpends) {
      const day = row.dateISO ?? parseDisplayDate(row.date);
      if (day.slice(0, 7) !== month) continue;
      const same = row.employeeId ? row.employeeId === employee.id : row.employeeName === employee.name && row.store === employee.store;
      if (!same) continue;
      if (row.category === BONUS_CATEGORY || row.category === KEPALA_CATEGORY) bonus += row.total;
      else salary += row.salary;
    }
    return { salary, bonus };
  };

  const open = (type: Modal["type"], employee: Employee) => {
    setSalaryForm({ gaji: String(employee.gajiPokok || 0), periode: employee.periodeGaji });
    setForm({ date: todayInputDate(), kind: DEDUCTION_KINDS[0], amount: "", note: "" });
    setAttendanceForm({ date: todayInputDate(), status: "Masuk", note: "" });
    setFormError("");
    setModal({ type, employee });
  };

  const run = async (action: () => Promise<void>, close = true) => {
    setSaving(true);
    setFormError("");
    try {
      await action();
      if (close) setModal(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!modal) return;
    const { employee } = modal;
    if (modal.type === "salary") {
      const gaji = Number(salaryForm.gaji);
      if (!Number.isFinite(gaji) || gaji < 0) return setFormError("Gaji pokok tidak valid.");
      void run(() => saveSalary(employee.id, gaji, salaryForm.periode));
      return;
    }
    if (modal.type === "attendance") {
      const { date, status, note } = attendanceForm;
      void run(() => saveAttendance(employee, date, status, note.trim()), false);
      return;
    }
    const amount = Number(form.amount);
    if (!(amount > 0)) return setFormError("Nominal potongan wajib diisi.");
    void run(() =>
      addDeduction({
        userId: employee.id,
        userName: employee.name,
        store: employee.store,
        date: form.date,
        kind: form.kind,
        amount,
        note: form.note.trim(),
      }),
    );
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">Transaction</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Gaji Karyawan</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Gaji pokok, absensi, potongan, dan rekap pembayaran per bulan.
              Gaji mingguan dipotong bila izin/sakit/tidak masuk dan keluar hari
              Sabtu; gaji bulanan tidak dipotong karena izin atau sakit.
              Pembayaran dilakukan di Daily Spend.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showBranchFilter && (
              <select value={branch} onChange={(event) => { setBranch(event.target.value); setPage(1); }} className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm" aria-label="Filter cabang">
                <option value="All">Semua Cabang</option>
                {branchOptions.map((name) => (<option key={name} value={name}>{name}</option>))}
              </select>
            )}
            <input type="month" value={month} onChange={(event) => setMonth(event.target.value || todayInputDate().slice(0, 7))} className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm" aria-label="Bulan" />
          </div>
        </header>

        {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Karyawan</th>
                  <th className={thClass}>Store</th>
                  <th className={thClass}>Periode</th>
                  <th className={`${thClass} text-right`}>Gaji Pokok</th>
                  <th className={thClass}>Absensi Bulan Ini</th>
                  <th className={`${thClass} text-right`}>Potongan Bulan Ini</th>
                  <th className={`${thClass} text-right`}>Gaji Dibayar</th>
                  <th className={`${thClass} text-right`}>Bonus Dibayar</th>
                  <th className={`${thClass} text-center`}>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-14 text-center text-sm text-muted-foreground">Belum ada karyawan.</td></tr>
                ) : (
                  rows.map((employee) => {
                    const cut = monthDeductions(employee).reduce((sum, row) => sum + row.amount, 0);
                    const done = paid(employee);
                    return (
                      <tr key={employee.id} className="hover:bg-muted/30">
                        <td className={tdClass}>
                          <p className="font-medium">{employee.name}</p>
                          <p className="text-[10px] text-muted-foreground">{displayRole(employee.role)}</p>
                        </td>
                        <td className={tdClass}>{employee.store || "-"}</td>
                        <td className={tdClass}>{employee.periodeGaji}</td>
                        <td className={`${tdClass} text-right font-mono`}>{rupiah.format(employee.gajiPokok)}</td>
                        <td className={tdClass}>{absenceSummary(employee)}</td>
                        <td className={`${tdClass} text-right font-mono ${cut ? "text-danger" : ""}`}>{rupiah.format(cut)}</td>
                        <td className={`${tdClass} text-right font-mono`}>{rupiah.format(done.salary)}</td>
                        <td className={`${tdClass} text-right font-mono`}>{rupiah.format(done.bonus)}</td>
                        <td className={tdClass}>
                          <div className="flex justify-center gap-2">
                            <button type="button" onClick={() => open("detail", employee)} className="rounded-lg border border-border p-2" title="Rincian potongan"><Eye className="size-4" /></button>
                            {can("gaji", "input") && (
                              <button type="button" onClick={() => open("attendance", employee)} className="rounded-lg border border-border p-2" title="Absensi"><CalendarCheck className="size-4" /></button>
                            )}
                            {can("gaji", "input") && (
                              <button type="button" onClick={() => open("deduction", employee)} className="rounded-lg bg-warning-soft p-2 text-warning" title="Tambah potongan"><MinusCircle className="size-4" /></button>
                            )}
                            {can("gaji", "edit") && (
                              <button type="button" onClick={() => open("salary", employee)} className="rounded-lg bg-primary p-2 text-primary-foreground" title="Ubah gaji pokok"><Pencil className="size-4" /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setModal(null))}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                {titles[modal.type]} · {modal.employee.name}
              </h2>
              <button type="button" onClick={() => setModal(null)} className="text-muted-foreground hover:text-danger"><X className="size-5" /></button>
            </div>

            {modal.type === "detail" ? (
              <div className="space-y-2">
                {monthDeductions(modal.employee).length === 0 && (
                  <p className="text-sm text-muted-foreground">Tidak ada potongan pada bulan {month}.</p>
                )}
                {monthDeductions(modal.employee).map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                    <span>
                      {displayDate(row.date)} · {row.kind}
                      {row.note && <span className="block text-xs text-muted-foreground">{row.note}</span>}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="font-mono">{rupiah.format(row.amount)}</span>
                      {can("gaji", "delete") && !row.fromAttendance && (
                        <button type="button" disabled={saving} onClick={() => { if (window.confirm("Hapus potongan ini?")) void run(() => removeDeduction(row.id), false); }} className="text-danger" title="Hapus"><Trash2 className="size-4" /></button>
                      )}
                    </span>
                  </div>
                ))}
                {formError && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{formError}</p>}
              </div>
            ) : modal.type === "attendance" ? (
              <div className="space-y-4">
                <form onSubmit={submit} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Tanggal</span>
                      <input type="date" required value={attendanceForm.date} onChange={(event) => setAttendanceForm({ ...attendanceForm, date: event.target.value })} className={fieldClass} />
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Status</span>
                      <select value={attendanceForm.status} onChange={(event) => setAttendanceForm({ ...attendanceForm, status: event.target.value as Attendance["status"] })} className={fieldClass}>
                        {ATTENDANCE_STATUSES.map((status) => (<option key={status}>{status}</option>))}
                      </select>
                    </label>
                    <label className="space-y-1.5 text-sm sm:col-span-2">
                      <span className="font-medium">Catatan</span>
                      <input value={attendanceForm.note} onChange={(event) => setAttendanceForm({ ...attendanceForm, note: event.target.value })} className={fieldClass} />
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {modal.employee.periodeGaji === "Mingguan"
                      ? `Izin, sakit, atau tidak masuk dipotong ${rupiah.format(Math.round(modal.employee.gajiPokok / 6))} per hari (Senin-Sabtu).`
                      : "Gaji bulanan: absensi hanya dicatat, tidak memotong gaji otomatis."}
                  </p>
                  <div className="flex justify-end">
                    <button type="submit" disabled={saving} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">Simpan Absensi</button>
                  </div>
                </form>
                {formError && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{formError}</p>}
                <div className="space-y-2">
                  {monthAttendance(modal.employee).map((row) => (
                    <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                      <span>
                        {displayDate(row.date)} · {row.status}
                        {row.note && <span className="block text-xs text-muted-foreground">{row.note}</span>}
                      </span>
                      <span className="flex items-center gap-3">
                        {row.amount > 0 && <span className="font-mono text-danger">{rupiah.format(row.amount)}</span>}
                        {can("gaji", "delete") && (
                          <button type="button" disabled={saving} onClick={() => { if (window.confirm("Hapus absensi ini?")) void run(() => removeAttendance(row.id), false); }} className="text-danger" title="Hapus"><Trash2 className="size-4" /></button>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-4">
                {modal.type === "salary" ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Gaji Pokok (Rp)</span>
                      <input type="number" min={0} value={salaryForm.gaji} onChange={(event) => setSalaryForm({ ...salaryForm, gaji: event.target.value })} className={fieldClass} />
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Periode</span>
                      <select value={salaryForm.periode} onChange={(event) => setSalaryForm({ ...salaryForm, periode: event.target.value as Employee["periodeGaji"] })} className={fieldClass}>
                        <option>Mingguan</option>
                        <option>Bulanan</option>
                      </select>
                    </label>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Tanggal</span>
                      <input type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} className={fieldClass} />
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Jenis</span>
                      <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })} className={fieldClass}>
                        {DEDUCTION_KINDS.map((kind) => (<option key={kind}>{kind}</option>))}
                      </select>
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Nominal (Rp)</span>
                      <input type="number" min={1} required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} className={fieldClass} />
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Catatan</span>
                      <input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} className={fieldClass} placeholder="Telat 30 menit" />
                    </label>
                  </div>
                )}
                {formError && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{formError}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setModal(null)} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Batal</button>
                  <button type="submit" disabled={saving} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">Simpan</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
