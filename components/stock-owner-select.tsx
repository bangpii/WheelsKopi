"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { useStockOwners } from "@/lib/stock-owners";
import { useCan, useIsAdministrator } from "@/lib/permissions";

export function StockOwnerSelect({ store, value, onChange, className }: {
  store: string;
  value: string;
  onChange: (value: string) => void;
  className: string;
}) {
  const { auto, options, custom, defaults, add, remove, error } = useStockOwners(store);
  const isAdministrator = useIsAdministrator();
  const can = useCan();
  const canAdd = can("purchase-order", "input");
  const canRemove = can("purchase-order", "delete");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const save = async () => {
    const next = name.trim();
    if (!next) return;
    const existing = options.find((item) => item.toLowerCase() === next.toLowerCase());
    if (!existing && !(await add(next))) return;
    onChange(existing ?? next);
    setName("");
    setAdding(false);
  };

  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Stock Owner</span>
        {!auto && (canAdd || canRemove) && <button type="button" disabled={!store} onClick={() => setAdding((open) => !open)} className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50">
          <Plus className="size-3" /> {canAdd ? "Tambah" : "Kelola"}
        </button>}
      </div>
      <select aria-label="Stock Owner" value={value} onChange={(e) => onChange(e.target.value)} className={className}>
        <option value="">Pilih Stock Owner</option>
        {/* Data lama tetap tampil walaupun tidak ada di daftar cabang. */}
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      {!auto && adding && (
        <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-2">
          {canAdd && <div className="flex gap-2">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama Stock Owner baru" aria-label="Nama Stock Owner baru" maxLength={80} className={className}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void save(); } }} />
            <button type="button" onClick={() => void save()} className="rounded-xl bg-accent px-3 text-xs font-semibold text-accent-foreground">Simpan</button>
          </div>}
          {(isAdministrator ? [...defaults, ...custom] : custom).map((item) => (
            <span key={item} className="mr-1 inline-flex items-center gap-1 rounded-lg bg-background px-2 py-1 text-xs">
              {item}
              {canRemove && (
                <button type="button" aria-label={`Hapus ${item}`} onClick={() => { if (window.confirm(`Hapus Stock Owner "${item}"?`)) void remove(item); }} className="text-muted-foreground hover:text-danger">
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
