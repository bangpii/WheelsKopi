"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { OtpDialog } from "@/components/otp-dialog";
import { useClosings } from "@/components/sellout/closing";
import { fetchJson } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";
import { useCan } from "@/lib/permissions";
import { displayDate } from "@/lib/transaction-data";

interface Row {
  sellout_id: string;
  number: string;
  customer_name: string;
  car_text: string;
  license_plate: string;
  payment_kind: string;
  total: number;
  items: { name: string; qty: number }[];
}

const cell = "border-b border-border/70 px-4 py-3 text-left text-sm";

export function BackofficeSellout({ isAdmin, tabs }: { isAdmin: boolean; tabs?: ReactNode }) {
  const { stores } = useData();
  const can = useCan();
  const [storeId, setStoreId] = useState("");
  const ready = !isAdmin || storeId !== "";
  const { closings, error, reload } = useClosings(storeId, ready);
  const [picked, setPicked] = useState("");
  // Default: tanggal tertua yang belum ditarik, supaya tidak ada yang terlewat.
  const pending = closings.filter((row) => !row.synced);
  const date = picked || pending[pending.length - 1]?.date || closings[0]?.date || "";
  const closing = closings.find((row) => row.date === date);
  const [data, setData] = useState<{ key: string; rows: Row[] }>({ key: "", rows: [] });
  const [otpOpen, setOtpOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const key = closing?.synced ? `${storeId}|${date}` : "";

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const query = new URLSearchParams({ date, store_id: storeId });

    fetchJson<{ data: Row[] }>(`/api/v1/backoffice-sellouts?${query}`)
      .then((res) => {
        if (!cancelled) setData({ key, rows: res.data });
      })
      .catch((err: unknown) => {
        if (!cancelled) setNotice(err instanceof Error ? err.message : "Gagal memuat data.");
      });

    return () => {
      cancelled = true;
    };
  }, [key, date, storeId]);

  const rows = data.key === key ? data.rows : [];

  const sync = async (code: string) => {
    const res = await fetchJson<{ count: number }>("/api/v1/backoffice-sellouts/sync", {
      method: "POST",
      body: JSON.stringify({ date, code, store_id: storeId }),
    });
    setOtpOpen(false);
    setNotice(`${res.count} bon ${displayDate(date)} berhasil disinkronkan.`);
    reload();
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header>
          <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Backoffice</p>
          <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Sellout Backoffice</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Tarik data penjualan setelah toko tutup buku. Data hari ini bisa ditarik mulai besok.
          </p>
        </header>
        {tabs}

        <div className="surface flex flex-wrap items-end gap-3 p-4">
          {isAdmin && (
            <select value={storeId} onChange={(event) => { setStoreId(event.target.value); setPicked(""); setNotice(""); }} aria-label="Cabang" className="field-select">
              <option value="">Pilih cabang</option>
              {stores.map((store) => <option key={store.id} value={store.id}>{store.storeName}</option>)}
            </select>
          )}
          <select value={date} onChange={(event) => { setPicked(event.target.value); setNotice(""); }} aria-label="Tanggal tutup buku" className="field-select">
            {closings.length === 0 && <option value="">Belum ada tutup buku</option>}
            {closings.map((row) => (
              <option key={row.date} value={row.date}>
                {displayDate(row.date)} — {row.synced ? "sudah disinkronkan" : "belum disinkronkan"}
              </option>
            ))}
          </select>
          {closing && !closing.synced && can("sellout", "input") && (
            <button type="button" disabled={!closing.canSyncNow} onClick={() => setOtpOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              <RefreshCw className="size-4" /> Sinkronkan Data Penjualan
            </button>
          )}
          {closing && (
            <p className="text-sm text-muted-foreground">
              {closing.count} bon · {rupiah.format(closing.total)}
              {!closing.synced && !closing.canSyncNow && " · bisa disinkronkan besok"}
              {closing.synced && ` · ditarik oleh ${closing.syncedBy}`}
            </p>
          )}
        </div>

        {(notice || error) && <p role="status" className="surface p-4 text-sm">{notice || error}</p>}

        <div className="surface overflow-x-auto">
          <table className="w-full whitespace-nowrap">
            <thead>
              <tr className="text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                {["No Bon", "Nama", "Mobil", "No Polisi", "Item", "Bayar", "Total"].map((label) => <th key={label} className={cell}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={7} className={`${cell} text-center text-muted-foreground`}>{closing?.synced ? "Tidak ada bon." : "Data belum disinkronkan."}</td></tr>
              )}
              {rows.map((row) => (
                <tr key={row.sellout_id}>
                  <td className={`${cell} font-mono`}>{row.number}</td>
                  <td className={cell}>{row.customer_name}</td>
                  <td className={cell}>{row.car_text}</td>
                  <td className={cell}>{row.license_plate}</td>
                  <td className={cell}>{row.items.map((item) => `${item.name} ×${item.qty}`).join(", ")}</td>
                  <td className={`${cell} capitalize`}>{row.payment_kind}</td>
                  <td className={`${cell} tabular-nums`}>{rupiah.format(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {otpOpen && (
        <OtpDialog
          purpose="backoffice_sync"
          title="Verifikasi sinkron data"
          description={`Sinkron penjualan ${displayDate(date)} butuh kode OTP dari email Anda.`}
          onClose={() => setOtpOpen(false)}
          onConfirm={sync}
        />
      )}
    </AppShell>
  );
}
