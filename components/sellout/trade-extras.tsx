"use client";

// Bagian opsional form Tukar Tambah: barang lain dan jasa.
import { Plus, Trash2 } from "lucide-react";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";
import { isSpooring, mechanicsOf, usePayroll } from "@/lib/payroll";
import { distribusiPrices } from "@/lib/sellout-lines";
import type { TradeExtra } from "@/lib/transaction-data";

const input = "w-full rounded-xl border border-border bg-background/70 px-3 py-2 text-sm outline-none focus:border-primary/50";
const addButton = "inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-semibold";

export function TradeExtras({ store, items, readOnly, onChange }: {
  store: string;
  items: TradeExtra[];
  readOnly: boolean;
  onChange: (items: TradeExtra[]) => void;
}) {
  const { products, services } = useData();
  const { employees } = usePayroll();
  const mechanics = mechanicsOf(employees, store);
  const owned = products.filter((p) => !p.stockOwner || p.stockOwner === store);

  const update = (index: number, patch: Partial<TradeExtra>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const add = (kind: TradeExtra["kind"]) =>
    onChange([...items, { kind, productId: "", name: "", qty: 1, price: 0 }]);

  return (
    <div className="space-y-2 sm:col-span-2">
      {items.map((item, index) => (
        <div key={index} className="grid gap-2 rounded-xl bg-muted/40 p-3 sm:grid-cols-[1fr_70px_130px_auto]">
          {item.kind === "barang" ? (
            <select required disabled={readOnly} value={item.productId} aria-label="Barang tambahan" className={input}
              onChange={(e) => {
                const p = owned.find((x) => x.id === e.target.value);
                update(index, { productId: p?.id ?? "", name: p?.namaBarang ?? "", price: distribusiPrices(p).hargaJual });
              }}>
              <option value="">Pilih barang</option>
              {owned.map((p) => <option key={p.id} value={p.id}>{p.namaBarang} (stok {p.stok})</option>)}
            </select>
          ) : (
            <select required disabled={readOnly} value={item.name} aria-label="Jasa" className={input}
              onChange={(e) => update(index, {
                name: e.target.value,
                price: services.find((s) => s.name === e.target.value)?.serviceValue || 0,
                mechanicId: "", mechanicName: "",
              })}>
              <option value="">Pilih jasa</option>
              {services.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
            </select>
          )}
          <input type="number" min="1" required readOnly={readOnly} value={item.qty || ""} aria-label="Jumlah" className={input}
            onChange={(e) => update(index, { qty: Math.floor(Number(e.target.value)) || 0 })} />
          <input inputMode="numeric" readOnly={readOnly} value={item.price ? item.price.toLocaleString("id-ID") : ""} placeholder="Harga" aria-label="Harga satuan" className={input}
            onChange={(e) => update(index, { price: Number(e.target.value.replace(/\D/g, "")) })} />
          {!readOnly && (
            <button type="button" aria-label="Hapus baris" onClick={() => onChange(items.filter((_, i) => i !== index))} className="p-2 text-muted-foreground hover:text-danger">
              <Trash2 className="size-4" />
            </button>
          )}
          {item.kind === "jasa" && isSpooring(item.name) && (
            <select required disabled={readOnly} value={item.mechanicId ?? ""} aria-label="Mekanik" className={`${input} sm:col-span-4`}
              onChange={(e) => update(index, { mechanicId: e.target.value, mechanicName: mechanics.find((m) => m.id === e.target.value)?.name ?? "" })}>
              <option value="">Pilih mekanik</option>
              {item.mechanicId && !mechanics.some((m) => m.id === item.mechanicId) && <option value={item.mechanicId}>{item.mechanicName}</option>}
              {mechanics.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          )}
        </div>
      ))}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!store} onClick={() => add("barang")} className={addButton}><Plus className="size-3.5" />Tambah barang lain</button>
          <button type="button" disabled={!store} onClick={() => add("jasa")} className={addButton}><Plus className="size-3.5" />Tambah jasa</button>
        </div>
      )}
      {items.length > 0 && <p className="text-right text-sm">Total tambahan: <span className="font-mono font-semibold">{rupiah.format(items.reduce((s, i) => s + i.qty * i.price, 0))}</span></p>}
    </div>
  );
}
