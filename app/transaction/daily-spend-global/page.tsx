"use client";

import { useMemo, useRef, useState } from "react";
import { Pencil, Trash2, Wallet, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { rupiah } from "@/lib/dashboard-data";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import {
  displayDate,
  type DailySpendItemRecord,
} from "@/lib/transaction-data";
import { useBranchOptions, useShowBranchFilter, useFormStores } from "@/lib/use-branch-options";

const thClass =
  "whitespace-nowrap px-4 py-3.5 text-left text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase";

const tdClass = "whitespace-nowrap px-4 py-3.5 text-sm";

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-ring/30";

const PAGE_SIZE = 8;

const emptyForm = { number: "", date: "", store: "", total: 0 };

export default function DailySpendGlobalPage() {
  const { dailySpends: rows, setDailySpends: setRows } = useData();
  const { storeNames, pickStore } = useFormStores();
  const can = useCan();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [branchFilter, setBranchFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<DailySpendItemRecord | null>(null);
  const { form, setForm, startEdit, preserveDraft, discardDraft } =
    useModalDraft(emptyForm);
  const draftRowId = useRef<string | null>(null);

  const filteredRows = useMemo(
    () => rows.filter((row) => branchFilter === "All" || row.store === branchFilter),
    [rows, branchFilter],
  );

  const { page: currentPage, rows: pagedRows } = paginateRows(filteredRows, page, PAGE_SIZE);

  const openEdit = (row: DailySpendItemRecord) => {
    setEditing(row);
    if (draftRowId.current !== row.id) {
      startEdit({
        number: row.number ?? "",
        date: row.dateISO ?? row.date,
        store: row.store,
        total: row.total,
      });
    }
    draftRowId.current = null;
  };

  const softClose = () => {
    if (editing) draftRowId.current = editing.id;
    preserveDraft();
    setEditing(null);
  };

  const hardClose = () => {
    draftRowId.current = null;
    discardDraft();
    setEditing(null);
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();

    if (!editing) {
      return;
    }

    const salary = editing.salary;
    const spooringCut = editing.spooring * 0.3;
    const amount = Math.max(0, form.total - salary + spooringCut);

    setRows(
      rows.map((row) =>
        row.id === editing.id
          ? {
              ...row,
              number: form.number.trim() || row.number,
              date: displayDate(form.date),
              dateISO: form.date,
              store: form.store,
              amount,
              total: form.total,
              history: [
                ...(row.history ?? []),
                `Direvisi pada ${new Date().toLocaleDateString("id-ID")}`,
              ],
            }
          : row,
      ),
    );
    discardDraft();
    draftRowId.current = null;
    setEditing(null);
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header>
          <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Transaction Global</p>
          <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Daily Spend Global</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Revisi atau hapus daily spend yang sudah tercatat (data yang sama
            dengan menu Daily Spend). Perubahan total dan tanggal ikut
            menyesuaikan Finance Store.
          </p>
        </header>

        <div className="flex items-center justify-end">
          {showBranchFilter && (
            <select
              value={branchFilter}
              onChange={(event) => {
                setBranchFilter(event.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none focus:border-primary/50"
              aria-label="Filter cabang"
            >
              <option value="All">Semua Cabang</option>
              {branchOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}
        </div>

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead className="border-b border-border bg-muted/60">
                <tr>
                  <th className={thClass}>Number Daily</th>
                  <th className={thClass}>Date</th>
                  <th className={thClass}>Store</th>
                  <th className={`${thClass} text-right`}>Total</th>
                  <th className={thClass}>Status</th>
                  <th className={`${thClass} text-center`}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {pagedRows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-muted/40">
                    <td className={tdClass}>
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 items-center justify-center rounded-xl bg-warning-soft text-warning">
                          <Wallet className="size-4" />
                        </span>
                        <span>
                          <span className="block font-mono font-medium">{row.number || "-"}</span>
                          <span className="block max-w-[260px] truncate text-xs text-muted-foreground">{row.description}</span>
                        </span>
                      </div>
                    </td>
                    <td className={`${tdClass} text-muted-foreground`}>{displayDate(row.date)}</td>
                    <td className={`${tdClass} font-medium`}>{row.store}</td>
                    <td className={`${tdClass} text-right font-mono font-semibold tabular-nums`}>{rupiah.format(row.total)}</td>
                    <td className={tdClass}>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                          (row.status ?? "Approved") === "Approved" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
                        }`}
                      >
                        {row.status ?? "Approved"}
                      </span>
                    </td>
                    <td className={`${tdClass} text-center`}>
                      <div className="flex justify-center gap-2">
                        {can("daily-spend-global", "edit") && (
                          <button type="button" onClick={() => openEdit(row)} className="rounded-lg bg-primary p-2 text-primary-foreground hover:bg-primary/90" title="Revisi">
                            <Pencil className="size-4" />
                          </button>
                        )}
                        {can("daily-spend-global", "delete") && (
                          <button type="button" onClick={() => { if (window.confirm(`Hapus daily spend ${row.number ?? ""} (${rupiah.format(row.total)})?`)) setRows(rows.filter((entry) => entry.id !== row.id)); }} className="rounded-lg bg-red-600 p-2 text-white hover:bg-red-700" title="Hapus">
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredRows.length} onPageChange={setPage} />
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(softClose)}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Revisi Daily Spend</h2>
              <button type="button" onClick={hardClose} className="text-muted-foreground hover:text-danger">
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Number Daily (kosong = tetap)</span>
                  <input value={form.number} onChange={(event) => setForm({ ...form, number: event.target.value })} className={fieldClass} />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Date</span>
                  <input type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} className={fieldClass} />
                </label>
                {pickStore && (
<label className="space-y-1.5 text-sm">
                  <span className="font-medium">Store</span>
                  <select value={form.store} onChange={(event) => setForm({ ...form, store: event.target.value })} className={fieldClass}>
                    {storeNames.map((store) => (
                      <option key={store}>{store}</option>
                    ))}
                  </select>
                </label>
)}
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Total</span>
                  <input type="number" min={0} required value={form.total} onChange={(event) => setForm({ ...form, total: Number(event.target.value) })} className={fieldClass} />
                </label>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={hardClose} className="rounded-xl px-4 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted">
                  Batal
                </button>
                <button type="submit" className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
                  Simpan Revisi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
