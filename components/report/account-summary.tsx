"use client";

import { useEffect, useState } from "react";
import type { DistribusiItem } from "@/lib/distribusi-data";
import type { SelloutRecord } from "@/lib/transaction-data";
import { rupiah } from "@/lib/dashboard-data";
import { useCan } from "@/lib/permissions";
import { useClientMounted } from "@/lib/use-client-mounted";
import { getAccountCapitals, isApiMode, putAccountCapital } from "@/lib/api";
import { accountGroups, accountLabel, usePosSettings } from "@/lib/pos";
import { unitCostOf } from "@/lib/report-data";
import { ACCOUNT_CATEGORY, accountOf, SALES_ACCOUNTS, type SalesAccount } from "@/lib/sales-account";

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const CAPITAL_KEY = "wheelskopi_modal_akun";
// Nama akun tempat modal disimpan di database; dipertahankan agar data lama tetap terbaca.
const CAPITAL_ACCOUNT: Record<SalesAccount, string> = {
  ban: "BCA",
  velg: "CV Koko Wheels (OCBC)",
  nonvelg: "Non Velg",
  sorted: "Sorted",
};

type Totals = { revenue: number; cogs: number };
// Kunci = "Rekening (Kategori)" sesuai toko tiap transaksi.
type Bucket = Map<string, Totals>;

const addTo = (bucket: Bucket, key: string, revenue: number, cogs: number) => {
  const current = bucket.get(key) ?? { revenue: 0, cogs: 0 };
  bucket.set(key, { revenue: current.revenue + revenue, cogs: current.cogs + cogs });
};

const profitClass = (value: number) => (value < 0 ? "text-danger" : "text-success");

export function AccountSummary({
  sellouts,
  products,
  store,
  labelStore = store,
  allSellouts,
  moduleId,
}: {
  /** Modul Utility yang mengatur Input/Edit/Delete modal di halaman ini. */
  moduleId: "report" | "profit";
  /** Diisi bila periode sudah difilter oleh halaman. */
  allSellouts?: SelloutRecord[];
  sellouts: SelloutRecord[];
  products: DistribusiItem[];
  store: string;
  /** Toko untuk nama rekening. */
  labelStore?: string;
}) {
  const can = useCan();
  const mounted = useClientMounted();
  const canInput = mounted && can(moduleId, "input");
  const canEdit = mounted && can(moduleId, "edit");
  const canDelete = mounted && can(moduleId, "delete");
  // Role yang hanya View tidak melihat modal disetor, sama seperti sebelumnya.
  const showCapital = canInput || canEdit || canDelete;
  usePosSettings();
  const [year, setYear] = useState("Semua");
  const [month, setMonth] = useState("Semua");
  const [account, setAccount] = useState("Semua");
  const [capital, setCapital] = useState<Record<string, number>>({});

  const [draft, setDraft] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<Record<string, string>>({});

  // Modal disetor disimpan di database (mode static: di browser).
  useEffect(() => {
    if (!showCapital) return;
    const load = isApiMode()
      ? getAccountCapitals().then((items) =>
          Object.fromEntries(items.map((i) => [`${i.store}|${i.account}`, i.amount])),
        )
      : Promise.resolve().then(
          () => JSON.parse(localStorage.getItem(CAPITAL_KEY) ?? "{}") as Record<string, number>,
        );
    load
      .then(setCapital)
      .catch(() => setStatus(Object.fromEntries(SALES_ACCOUNTS.map((name) => [`${store}|${CAPITAL_ACCOUNT[name]}`, "Gagal memuat modal tersimpan."]))));
  }, [showCapital, store]);

  // amount diisi saat Hapus (0); selain itu memakai angka yang diketik.
  const saveCapital = async (target: SalesAccount, amount?: number) => {
    const name = CAPITAL_ACCOUNT[target];
    const key = `${store}|${name}`;
    const value = amount ?? draft[key];
    if (value === undefined) return;
    try {
      if (isApiMode()) {
        await putAccountCapital({ store, account: name, amount: value });
      } else {
        localStorage.setItem(CAPITAL_KEY, JSON.stringify({ ...capital, [key]: value }));
      }
      setCapital((current) => ({ ...current, [key]: value }));
      setDraft((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setStatus((current) => ({ ...current, [key]: "Tersimpan." }));
    } catch (error) {
      setStatus((current) => ({ ...current, [key]: error instanceof Error ? error.message : "Gagal menyimpan. Coba lagi." }));
    }
  };

  // Rumus omzet dan HPP sama dengan lib/report-data.ts.
  const summarize = (list: SelloutRecord[]) => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const months = new Map<string, Bucket>();
    const lifetime: Bucket = new Map();

    for (const sellout of list) {
      const key = (sellout.dateISO ?? sellout.date).slice(0, 7);
      const bucket: Bucket = months.get(key) ?? new Map();
      months.set(key, bucket);

      const itemBase = sellout.items.reduce((sum, item) => sum + item.qty * item.price, 0);
      const factor = itemBase > 0 ? sellout.total / itemBase : 0;

      if (sellout.items.length === 0) {
        const label = accountLabel(accountOf(undefined), sellout.store);
        addTo(bucket, label, sellout.total, 0);
        addTo(lifetime, label, sellout.total, 0);
        continue;
      }

      for (const item of sellout.items) {
        const product = productMap.get(item.productId);
        const label = accountLabel(accountOf(product, item.kind), sellout.store);
        const revenue = Math.round(item.qty * item.price * factor);
        const cogs = Math.round(item.qty * unitCostOf(item, product));
        addTo(bucket, label, revenue, cogs);
        addTo(lifetime, label, revenue, cogs);
      }
    }

    return { months, lifetime };
  };
  // Tidak di-memo: nama rekening bisa berubah kapan saja secara realtime.
  const { months } = summarize(sellouts);
  const { lifetime } = summarize(allSellouts ?? sellouts);

  const years = Array.from(new Set(Array.from(months.keys(), (key) => key.slice(0, 4)))).sort().reverse();
  const stores = labelStore ? [labelStore] : Array.from(new Set((allSellouts ?? sellouts).map((s) => s.store)));
  const groups = accountGroups(stores);
  const shownGroups = groups.some((g) => g.label === account) ? groups.filter((g) => g.label === account) : groups;
  const rows = Array.from(months.entries())
    .filter(([key]) => (year === "Semua" || key.startsWith(year)) && (month === "Semua" || key.slice(5, 7) === month))
    .sort(([a], [b]) => b.localeCompare(a));

  const sum = (list: (Totals | undefined)[]) =>
    list.reduce<Totals>((acc, t) => ({ revenue: acc.revenue + (t?.revenue ?? 0), cogs: acc.cogs + (t?.cogs ?? 0) }), { revenue: 0, cogs: 0 });
  const bucketOf = (bucket: Bucket, labels: string[]) => sum(labels.map((label) => bucket.get(label)));
  const totalOf = (label: string) => sum(rows.map(([, bucket]) => bucket.get(label)));
  const shownLabels = shownGroups.map((g) => g.label);
  const grand = sum(shownLabels.map(totalOf));

  return (
    <section className="surface space-y-4 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">Omzet & Untung/Rugi per Akun</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Ban, Velg, dan Non Velg masuk rekening masing-masing sesuai pengaturan toko; jasa dan barang Sorted masuk Sorted. Untung = omzet - Harga Modal (belum dikurangi biaya).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!allSellouts && (<>
          <select value={year} onChange={(e) => setYear(e.target.value)} className="field-select w-32" aria-label="Tahun">
            <option value="Semua">Semua Tahun</option>
            {years.map((y) => (<option key={y} value={y}>{y}</option>))}
          </select>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="field-select w-36" aria-label="Bulan">
            <option value="Semua">Semua Bulan</option>
            {MONTHS.map((label, i) => (<option key={label} value={String(i + 1).padStart(2, "0")}>{label}</option>))}
          </select>
          </>)}
          <select value={account} onChange={(e) => setAccount(e.target.value)} className="field-select w-52" aria-label="Akun">
            <option value="Semua">Semua Akun</option>
            {groups.map((g) => (<option key={g.label} value={g.label}>{g.label}</option>))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {shownGroups.map(({ label, account: target }) => {
          const total = totalOf(label);
          const profit = total.revenue - total.cogs;
          const key = `${store}|${CAPITAL_ACCOUNT[target]}`;
          const modal = capital[key] ?? 0;
          const input = draft[key] ?? modal;
          const all = sum([lifetime.get(label)]);
          const allProfit = all.revenue - all.cogs;
          // Modal disimpan per kategori: sembunyikan bila kategori ini terbagi ke beberapa rekening.
          const splitCategory = groups.filter((g) => g.account === target).length > 1;
          return (
            <div key={label} className="rounded-xl border border-border p-4 text-sm">
              <p className="font-semibold">{label}</p>
              <p className="mt-2 text-muted-foreground">Omzet: {rupiah.format(total.revenue)}</p>
              <p className="text-muted-foreground">HPP: {rupiah.format(total.cogs)}</p>
              <p className={`mt-1 font-semibold ${profitClass(profit)}`}>
                {profit < 0 ? "Rugi" : "Untung"}: {rupiah.format(Math.abs(profit))}
              </p>
              {showCapital && target !== "sorted" && splitCategory && (
                <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">Rekening {ACCOUNT_CATEGORY[target]} berbeda antar toko. Pilih satu cabang untuk mengisi modal.</p>
              )}
              {showCapital && target !== "sorted" && !splitCategory && (modal > 0 || canInput) && (
                <div className="mt-3 border-t border-border pt-3">
                  <label className="text-xs text-muted-foreground" htmlFor={`modal-${key}`}>
                    Modal disetor
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      id={`modal-${key}`}
                      type="number"
                      min={0}
                      value={input || ""}
                      disabled={modal > 0 ? !canEdit : !canInput}
                      onChange={(e) => {
                        setDraft((current) => ({ ...current, [key]: Math.max(0, Number(e.target.value) || 0) }));
                        setStatus((current) => ({ ...current, [key]: "" }));
                      }}
                      className="w-full rounded-xl border border-border bg-background/70 px-3 py-2 text-sm disabled:opacity-60"
                      placeholder="0"
                    />
                    {(modal > 0 ? canEdit : canInput) && (
                      <button
                        type="button"
                        onClick={() => saveCapital(target)}
                        disabled={!draft[key]}
                        className="rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        Simpan
                      </button>
                    )}
                    {modal > 0 && canDelete && (
                      <button
                        type="button"
                        onClick={() => { if (confirm(`Hapus modal disetor ${label}?`)) void saveCapital(target, 0); }}
                        className="rounded-xl border border-border px-3 text-sm font-semibold text-danger hover:bg-danger-soft"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  {status[key] && <p className="mt-1 text-xs text-muted-foreground" role="status">{status[key]}</p>}
                  {modal > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Modal {rupiah.format(modal)} · untung semua periode {rupiah.format(allProfit)} ({((allProfit / modal) * 100).toFixed(1)}% dari modal)
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-border text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Bulan</th>
              {shownGroups.map((g) => (<th key={g.label} className="px-3 py-2 text-right">Untung {g.label}</th>))}
              <th className="px-3 py-2 text-right">Omzet</th>
              <th className="px-3 py-2 text-right">Untung/Rugi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {rows.map(([key, bucket]) => {
              const total = bucketOf(bucket, shownLabels);
              return (
                <tr key={key}>
                  <td className="px-3 py-2">{MONTHS[Number(key.slice(5, 7)) - 1]} {key.slice(0, 4)}</td>
                  {shownGroups.map((g) => {
                    const t = bucketOf(bucket, [g.label]);
                    return <td key={g.label} className="px-3 py-2 text-right font-mono">{rupiah.format(t.revenue - t.cogs)}</td>;
                  })}
                  <td className="px-3 py-2 text-right font-mono">{rupiah.format(total.revenue)}</td>
                  <td className={`px-3 py-2 text-right font-mono ${profitClass(total.revenue - total.cogs)}`}>{rupiah.format(total.revenue - total.cogs)}</td>
                </tr>
              );
            })}
            <tr className="font-semibold">
              <td className="px-3 py-2">Total</td>
              {shownGroups.map((g) => {
                const t = totalOf(g.label);
                return <td key={g.label} className="px-3 py-2 text-right font-mono">{rupiah.format(t.revenue - t.cogs)}</td>;
              })}
              <td className="px-3 py-2 text-right font-mono">{rupiah.format(grand.revenue)}</td>
              <td className={`px-3 py-2 text-right font-mono ${profitClass(grand.revenue - grand.cogs)}`}>{rupiah.format(grand.revenue - grand.cogs)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
