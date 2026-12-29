"use client";

import { useEffect, useMemo, useState } from "react";
import type { DistribusiItem } from "@/lib/distribusi-data";
import type { SelloutRecord } from "@/lib/transaction-data";
import { rupiah } from "@/lib/dashboard-data";
import { OWNER_ROLE } from "@/lib/auth";
import { useCurrentUser } from "@/lib/use-current-user";
import { getAccountCapitals, isApiMode, putAccountCapital } from "@/lib/api";
import { accountGroups, accountLabel, usePosSettings } from "@/lib/pos";
import { unitCostOf } from "@/lib/report-data";
import { accountOf, SALES_ACCOUNTS, type SalesAccount } from "@/lib/sales-account";

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const CAPITAL_KEY = "wheelskopi_modal_akun";

type Totals = { revenue: number; cogs: number };
type Bucket = Record<SalesAccount, Totals>;

const emptyBucket = (): Bucket =>
  Object.fromEntries(SALES_ACCOUNTS.map((name) => [name, { revenue: 0, cogs: 0 }])) as Bucket;

const profitClass = (value: number) => (value < 0 ? "text-danger" : "text-success");

export function AccountSummary({
  sellouts,
  products,
  store,
  labelStore = store,
  allSellouts,
}: {
  /** Diisi bila periode sudah difilter oleh halaman. */
  allSellouts?: SelloutRecord[];
  sellouts: SelloutRecord[];
  products: DistribusiItem[];
  store: string;
  /** Toko untuk nama rekening. */
  labelStore?: string;
}) {
  const isOwner = useCurrentUser()?.role === OWNER_ROLE;
  usePosSettings();
  const [year, setYear] = useState("Semua");
  const [month, setMonth] = useState("Semua");
  const [account, setAccount] = useState("Semua");
  const [capital, setCapital] = useState<Record<string, number>>({});

  const [draft, setDraft] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<Record<string, string>>({});

  // Modal disetor disimpan di database (mode static: di browser).
  useEffect(() => {
    if (!isOwner) return;
    const load = isApiMode()
      ? getAccountCapitals().then((items) =>
          Object.fromEntries(items.map((i) => [`${i.store}|${i.account}`, i.amount])),
        )
      : Promise.resolve().then(
          () => JSON.parse(localStorage.getItem(CAPITAL_KEY) ?? "{}") as Record<string, number>,
        );
    load
      .then(setCapital)
      .catch(() => setStatus(Object.fromEntries(SALES_ACCOUNTS.map((name) => [`${store}|${name}`, "Gagal memuat modal tersimpan."]))));
  }, [isOwner, store]);

  const saveCapital = async (accounts: SalesAccount[]) => {
    const [name, ...merged] = accounts;
    const key = `${store}|${name}`;
    const value = draft[key];
    if (value === undefined) return;
    try {
      if (isApiMode()) {
        await putAccountCapital({ store, account: name, amount: value });
        // Rekening gabungan: modalnya disimpan di satu akun saja.
        for (const other of merged) await putAccountCapital({ store, account: other, amount: 0 });
      } else {
        localStorage.setItem(CAPITAL_KEY, JSON.stringify({ ...capital, ...Object.fromEntries(merged.map((other) => [`${store}|${other}`, 0])), [key]: value }));
      }
      setCapital((current) => ({ ...current, ...Object.fromEntries(merged.map((other) => [`${store}|${other}`, 0])), [key]: value }));
      setDraft((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setStatus((current) => ({ ...current, [key]: "Tersimpan." }));
    } catch {
      setStatus((current) => ({ ...current, [key]: "Gagal menyimpan. Coba lagi." }));
    }
  };

  // Rumus omzet dan HPP sama dengan lib/report-data.ts.
  const summarize = (list: SelloutRecord[]) => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const months = new Map<string, Bucket>();
    const lifetime = emptyBucket();

    for (const sellout of list) {
      const key = (sellout.dateISO ?? sellout.date).slice(0, 7);
      const bucket = months.get(key) ?? emptyBucket();
      months.set(key, bucket);

      const itemBase = sellout.items.reduce((sum, item) => sum + item.qty * item.price, 0);
      const factor = itemBase > 0 ? sellout.total / itemBase : 0;

      if (sellout.items.length === 0) {
        bucket[SALES_ACCOUNTS[0]].revenue += sellout.total;
        lifetime[SALES_ACCOUNTS[0]].revenue += sellout.total;
        continue;
      }

      for (const item of sellout.items) {
        const product = productMap.get(item.productId);
        const name = accountOf(product, item.kind);
        const revenue = Math.round(item.qty * item.price * factor);
        const modal = unitCostOf(item, product);
        const cogs = Math.round(item.qty * modal);
        for (const target of [bucket[name], lifetime[name]]) {
          target.revenue += revenue;
          target.cogs += cogs;
        }
      }
    }

    return { months, lifetime };
  };
  const { months } = useMemo(() => summarize(sellouts), [sellouts, products]);
  const { lifetime } = useMemo(() => summarize(allSellouts ?? sellouts), [allSellouts, sellouts, products]);

  const years = Array.from(new Set(Array.from(months.keys(), (key) => key.slice(0, 4)))).sort().reverse();
  const groups = accountGroups(labelStore);
  const shownGroups = groups.some((g) => g.label === account) ? groups.filter((g) => g.label === account) : groups;
  // Kartu hanya untuk rekening; Sorted cukup tampil di tabel.
  const cardGroups = shownGroups.filter((g) => g.accounts.some((name) => name !== SALES_ACCOUNTS[2]));
  const rows = Array.from(months.entries())
    .filter(([key]) => (year === "Semua" || key.startsWith(year)) && (month === "Semua" || key.slice(5, 7) === month))
    .sort(([a], [b]) => b.localeCompare(a));

  const sum = (list: Totals[]) =>
    list.reduce((acc, t) => ({ revenue: acc.revenue + t.revenue, cogs: acc.cogs + t.cogs }), { revenue: 0, cogs: 0 });
  const bucketOf = (bucket: Bucket, accounts: SalesAccount[]) => sum(accounts.map((name) => bucket[name]));
  const totalOf = (accounts: SalesAccount[]) => sum(rows.map(([, bucket]) => bucketOf(bucket, accounts)));
  const shownAccounts = shownGroups.flatMap((g) => g.accounts);
  const grand = totalOf(shownAccounts);
  const velgName = accountLabel(SALES_ACCOUNTS[1], labelStore);
  const mainName = accountLabel(SALES_ACCOUNTS[0], labelStore);

  return (
    <section className="surface space-y-4 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">Omzet & Untung/Rugi per Akun</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {velgName === mainName ? `Velg dan barang lain masuk ${mainName}` : `Velg masuk ${velgName}, barang lain masuk ${mainName}`}, barang Sorted dan jasa masuk Sorted. Untung = omzet - Harga Modal (belum dikurangi biaya).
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
        {cardGroups.map(({ label, accounts }) => {
          const name = accounts[0];
          const total = totalOf(accounts);
          const profit = total.revenue - total.cogs;
          const key = `${store}|${name}`;
          const modal = accounts.reduce((acc, a) => acc + (capital[`${store}|${a}`] ?? 0), 0);
          const input = draft[key] ?? modal;
          const all = sum(accounts.map((a) => lifetime[a]));
          const allProfit = all.revenue - all.cogs;
          return (
            <div key={name} className="rounded-xl border border-border p-4 text-sm">
              <p className="font-semibold">{label}</p>
              <p className="mt-2 text-muted-foreground">Omzet: {rupiah.format(total.revenue)}</p>
              <p className="text-muted-foreground">HPP: {rupiah.format(total.cogs)}</p>
              <p className={`mt-1 font-semibold ${profitClass(profit)}`}>
                {profit < 0 ? "Rugi" : "Untung"}: {rupiah.format(Math.abs(profit))}
              </p>
              {isOwner && (
                <div className="mt-3 border-t border-border pt-3">
                  <label className="text-xs text-muted-foreground" htmlFor={`modal-${key}`}>
                    Modal disetor (hanya Owner)
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      id={`modal-${key}`}
                      type="number"
                      min={0}
                      value={input || ""}
                      onChange={(e) => {
                        setDraft((current) => ({ ...current, [key]: Math.max(0, Number(e.target.value) || 0) }));
                        setStatus((current) => ({ ...current, [key]: "" }));
                      }}
                      className="w-full rounded-xl border border-border bg-background/70 px-3 py-2 text-sm"
                      placeholder="0"
                    />
                    <button
                      type="button"
                      onClick={() => saveCapital(accounts)}
                      disabled={draft[key] === undefined}
                      className="rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      Simpan
                    </button>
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
              const total = bucketOf(bucket, shownAccounts);
              return (
                <tr key={key}>
                  <td className="px-3 py-2">{MONTHS[Number(key.slice(5, 7)) - 1]} {key.slice(0, 4)}</td>
                  {shownGroups.map((g) => {
                    const t = bucketOf(bucket, g.accounts);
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
                const t = totalOf(g.accounts);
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
