"use client";

import { useState } from "react";
import { Pencil, Search, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { fetchJson } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { closeOnBackdrop } from "@/lib/modal";
import { useIsAdministrator } from "@/lib/permissions";
import { usePosSettings, type PosSetting } from "@/lib/pos";
import { DEFAULT_REKENING } from "@/lib/sales-account";

const PAGE_SIZE = 8;
const thClass = "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const tdClass = "border-b border-border/70 px-4 py-3 text-sm";
const field = "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";
const EMPTY = { brand: "", accountBan: "", accountVelg: "", accountNonVelg: "" };

function EditModal({ store, setting, onSaved, onClose }: { store: string; setting?: PosSetting; onSaved: () => Promise<void>; onClose: () => void }) {
  const [form, setForm] = useState({ ...EMPTY, ...setting });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await fetchJson("/api/v1/store-pos", { method: "PUT", body: JSON.stringify({ ...form, store }) });
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan.");
      setSaving(false);
    }
  };

  const input = (key: keyof typeof EMPTY, label: string, placeholder: string) => (
    <label className="block space-y-1.5 text-sm">
      <span className="font-medium">{label}</span>
      <input maxLength={60} value={form[key]} placeholder={placeholder} className={field} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={closeOnBackdrop(onClose)}>
      <div role="dialog" aria-modal="true" aria-label={`Atur ${store}`} className="liquid-glass max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">{store}</h2>
          <button type="button" onClick={onClose} aria-label="Tutup" className="text-muted-foreground hover:text-danger"><X className="size-5" /></button>
        </div>
        <form onSubmit={save} className="space-y-4">
          {input("brand", "Nama Stock Owner", "BanPindo, Onliest")}
          <div className="grid gap-3 sm:grid-cols-3">
            {input("accountBan", "Rekening Ban", DEFAULT_REKENING.ban)}
            {input("accountVelg", "Rekening Velg", DEFAULT_REKENING.velg)}
            {input("accountNonVelg", "Rekening Non Velg", DEFAULT_REKENING.nonvelg)}
          </div>
          {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Tutup</button>
            <button type="submit" disabled={saving} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? "Menyimpan..." : "Simpan"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function PosTokoPage() {
  const { stores } = useData();
  const isAdministrator = useIsAdministrator();
  const { settings, reload } = usePosSettings();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState("");
  const settingOf = (store: string) => settings[store.trim().toLowerCase()];
  const filtered = stores.filter((s) => `${s.storeName} ${settingOf(s.storeName)?.brand ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const { page: currentPage, rows } = paginateRows(filtered, page, PAGE_SIZE);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header>
          <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">Master Management</p>
          <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Stock Owner &amp; Rekening Toko</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Atur nama per toko. Penjualan Ban, Velg, dan Non Velg masuk ke rekeningnya masing-masing; jasa dan barang Sorted tetap Sorted. Pilihan Stock Owner di PO dibuat otomatis dari nama ini.</p>
        </header>

        {!isAdministrator ? (
          <p className="surface p-4 text-sm">Halaman ini khusus Administrator.</p>
        ) : (
          <div className="surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Cari toko atau stock owner..." aria-label="Cari toko" className={`${field} pl-9`} />
              </div>
              <p className="text-xs text-muted-foreground">{filtered.length} toko</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px]">
                <thead className="bg-muted/50">
                  <tr>
                    {["Toko", "Stock Owner", "Rekening Ban", "Rekening Velg", "Rekening Non Velg", "Aksi"].map((label) => <th key={label} className={thClass}>{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-14 text-center text-sm text-muted-foreground">Toko tidak ditemukan.</td></tr>}
                  {rows.map((store) => {
                    const row = settingOf(store.storeName);
                    return (
                      <tr key={store.id} className="hover:bg-muted/30">
                        <td className={`${tdClass} whitespace-nowrap font-medium`}>{store.storeName}</td>
                        <td className={tdClass}>{row?.brand || <span className="text-muted-foreground">Belum diatur</span>}</td>
                        <td className={tdClass}>{row?.accountBan || DEFAULT_REKENING.ban}</td>
                        <td className={tdClass}>{row?.accountVelg || DEFAULT_REKENING.velg}</td>
                        <td className={tdClass}>{row?.accountNonVelg || DEFAULT_REKENING.nonvelg}</td>
                        <td className={tdClass}>
                          <button type="button" onClick={() => setEditing(store.storeName)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
                            <Pencil className="size-3.5" />Atur
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
          </div>
        )}
      </div>

      {editing && (
        <EditModal key={editing} store={editing} setting={settingOf(editing)} onSaved={reload}
          onClose={() => setEditing("")} />
      )}
    </AppShell>
  );
}
