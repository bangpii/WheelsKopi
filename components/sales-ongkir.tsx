"use client";

// Terima barang satu bon Sales Order sekaligus: centang yang datang, ongkir diisi sekali.
import { useEffect, useState } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { useLocalList } from "@/lib/use-local-list";
import { parseFormattedNumber } from "@/lib/integration";
import { rupiah } from "@/lib/dashboard-data";

type SalesRow = { id: string; number: string; items?: { lineId?: string }[] | null };

/** Pilihan user untuk satu PO di dalam bon. */
export type BonPick = { off?: boolean; noShip?: boolean; qty?: string; up?: string };

/** Sales Order pemilik satu baris PO, beserta id semua barisnya. */
export function useSalesBon(salesLineId: string | undefined) {
  const local = useLocalList<SalesRow>("wheelskopi_sales_orders");
  const [remote, setRemote] = useState<SalesRow[]>([]);

  useEffect(() => {
    if (!salesLineId || !isApiMode()) return;
    let active = true;
    fetchJson<{ data: SalesRow[] }>("/api/v1/sales-orders?limit=500")
      .then((res) => { if (active) setRemote(res.data ?? []); })
      .catch(() => { if (active) setRemote([]); });
    return () => { active = false; };
  }, [salesLineId]);

  if (!salesLineId) return undefined;
  for (const row of isApiMode() ? remote : local.items) {
    const lineIds = (row.items ?? []).map((item, index) => item.lineId || `${row.id}:${index}`);
    if (lineIds.includes(salesLineId)) return { number: row.number, lineIds };
  }
  return undefined;
}

/** Ongkir dibagi per pcs, hanya ke barang yang dicentang dan kena ongkir. */
export function bonLines<T extends { id: string; qty: number }>(
  orders: T[],
  picks: Record<string, BonPick>,
  total: number,
) {
  const lines = orders.map((order) => {
    const pick = picks[order.id] ?? {};
    const typed = Number(pick.qty) || 0;
    return { order, pick, on: !pick.off, ship: !pick.off && !pick.noShip, qty: pick.qty ? typed : order.qty };
  });
  const pcs = lines.reduce((sum, line) => sum + (line.ship ? line.qty : 0), 0);
  return {
    pcs,
    perPcs: pcs > 0 ? Math.round(total / pcs) : 0,
    lines: lines.map((line) => ({ ...line, share: line.ship && pcs > 0 ? Math.round((total * line.qty) / pcs) : 0 })),
  };
}

type Line = {
  id: string; name: string; number: string; max: number; qty: string; on: boolean; ship: boolean;
  share: number; up: string; modal: number;
};

export function SalesBonChecklist({
  title, ongkir, perPcs, pcs, lines, inputClass, canPartial, onOngkir, onPick,
}: {
  title: string;
  ongkir: string;
  perPcs: number;
  pcs: number;
  lines: Line[];
  inputClass: string;
  canPartial: (id: string) => boolean;
  onOngkir: (value: string) => void;
  onPick: (id: string, patch: BonPick) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-background/40 p-4">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Barang di bon {title}</p>
      {lines.map((line) => (
        <div key={line.id} className="space-y-2 rounded-xl border border-border bg-background/60 p-3">
          <label className="flex items-start gap-2 text-sm font-medium">
            <input type="checkbox" className="mt-1" checked={line.on} onChange={(e) => onPick(line.id, { off: !e.target.checked })} />
            <span className="min-w-0 break-words">
              {line.name}
              <span className="block text-[11px] font-normal text-muted-foreground">{line.number} · dipesan {line.max}</span>
            </span>
          </label>
          {line.on && (
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              <label className="space-y-1">
                <span>Qty datang</span>
                <input inputMode="numeric" disabled={!canPartial(line.id)} value={line.qty} placeholder={String(line.max)}
                  onChange={(e) => onPick(line.id, { qty: e.target.value.replace(/\D/g, "") })} className={inputClass} />
              </label>
              <label className="space-y-1">
                <span>UP Manual (Rp)</span>
                <input inputMode="numeric" value={line.up} onChange={(e) => onPick(line.id, { up: e.target.value })} className={inputClass} />
              </label>
              <label className="flex items-center gap-2 pt-4">
                <input type="checkbox" checked={line.ship} onChange={(e) => onPick(line.id, { noShip: !e.target.checked })} />
                Kena ongkir
              </label>
              <p className="text-muted-foreground sm:col-span-3">
                Ongkir {rupiah.format(line.share)} · Modal/pcs {rupiah.format(line.modal)} · Harga Jual {rupiah.format(line.modal + parseFormattedNumber(line.up))}
              </p>
            </div>
          )}
        </div>
      ))}
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Ongkir (Rp), isi sekali untuk satu bon</span>
        <input inputMode="numeric" value={ongkir} onChange={(e) => onOngkir(e.target.value)} className={inputClass} placeholder="0" />
        <span className="text-[11px] text-muted-foreground">
          {pcs > 0 ? `Dibagi ${pcs} pcs = ${rupiah.format(perPcs)} per pcs.` : "Tidak ada barang yang kena ongkir."}
        </span>
      </label>
      <p className="text-[11px] text-muted-foreground">Yang dicentang langsung Selesai dan masuk Menu Distribusi. Yang tidak dicentang tetap Pending.</p>
    </div>
  );
}
