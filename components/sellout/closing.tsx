"use client";

import { useCallback, useEffect, useState } from "react";
import { BookCheck, Lock } from "lucide-react";
import { fetchJson, isApiMode } from "@/lib/api";
import { displayDate } from "@/lib/transaction-data";

export interface Closing {
  date: string;
  closedBy: string;
  count: number;
  total: number;
  synced: boolean;
  syncedBy: string;
  syncedAt: string | null;
  canSyncNow: boolean;
}

/** storeId kosong = toko sendiri (ditentukan server). enabled=false: tidak memuat. */
export function useClosings(storeId: string, enabled: boolean) {
  const [state, setState] = useState<{ key: string; rows: Closing[]; error: string }>({ key: "", rows: [], error: "" });
  const [version, setVersion] = useState(0);
  const active = enabled && isApiMode();

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const query = storeId ? `?store_id=${encodeURIComponent(storeId)}` : "";

    fetchJson<{ data: Closing[] }>(`/api/v1/sellout-closings${query}`)
      .then((res) => {
        if (!cancelled) setState({ key: storeId, rows: res.data, error: "" });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ key: storeId, rows: [], error: err instanceof Error ? err.message : "Gagal memuat." });
      });

    return () => {
      cancelled = true;
    };
  }, [storeId, active, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const current = active && state.key === storeId;

  return { closings: current ? state.rows : [], error: current ? state.error : "", reload };
}

interface TutupBukuProps {
  date: string;
  storeId: string;
  closing: Closing | undefined;
  canClose: boolean;
  canReopen: boolean;
  loadError: string;
  onChanged: () => void;
}

export function TutupBukuBar({ date, storeId, closing, canClose, canReopen, loadError, onChanged }: TutupBukuProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const act = async (question: string, path: string, init: RequestInit) => {
    if (!window.confirm(question)) return;
    setBusy(true);
    setError("");
    try {
      await fetchJson(path, init);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="surface flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex items-center gap-3 text-sm">
        {closing ? <Lock className="size-5 text-primary" /> : <BookCheck className="size-5 text-primary" />}
        <div>
          <p className="font-semibold">
            Buku {displayDate(date)}: {closing ? "sudah ditutup" : "masih terbuka"}
          </p>
          <p className="text-muted-foreground">
            {closing
              ? `Oleh ${closing.closedBy}${closing.synced ? " · sudah disinkronkan Backoffice" : ""}`
              : "Tutup buku setelah semua sellout hari ini selesai diinput. Setelah ditutup, data terkunci."}
          </p>
          {(error || loadError) && <p role="alert" className="text-danger">{error || loadError}</p>}
        </div>
      </div>
      {!closing && canClose && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act(`Tutup buku ${displayDate(date)}? Sellout tanggal ini tidak bisa ditambah atau diubah lagi.`, "/api/v1/sellout-closings", { method: "POST", body: JSON.stringify({ date, store_id: storeId }) })}
          className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          Tutup Buku
        </button>
      )}
      {closing && canReopen && !closing.synced && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act("Buka kembali buku tanggal ini?", `/api/v1/sellout-closings/${date}?store_id=${encodeURIComponent(storeId)}`, { method: "DELETE" })}
          className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted disabled:opacity-50"
        >
          Buka Kembali
        </button>
      )}
    </div>
  );
}
