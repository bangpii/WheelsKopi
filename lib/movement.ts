// Movement antar cabang: tipe data dan pemanggilan API.
"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchJson, isApiMode } from "./api";
import { useData } from "./context/data-context";

export type TransferStatus = "Menunggu" | "Diproses" | "Disetujui" | "Ditolak" | "Dibatalkan";

export interface TransferItem {
  productId: string;
  name: string;
  kind: string;
  qty: number;
  price: number;
  /** Modal cabang pemberi. Hanya dikirim ke cabang pemberi dan pusat. */
  unitCost?: number;
  destProductId?: string;
  /** Sudah terjual di cabang peminta (Sellout / Tukar Tambah). */
  soldQty?: number;
}

export interface TransferPayment {
  id: string;
  amount: number;
  date: string;
  /** false = pembayaran terputus di tengah jalan, perlu dilanjutkan. */
  done: boolean;
  /** true = belum dikonfirmasi cabang peminta ke Daily Spend. */
  spendPending?: boolean;
}

export interface Transfer {
  id: string;
  number: string;
  requesterStoreId: string;
  requesterName: string;
  sourceStoreId: string;
  sourceName: string;
  status: TransferStatus;
  requestDate: string;
  approvedDate: string;
  arrivalDate: string;
  paid: boolean;
  paidDate: string;
  notes: string;
  rejectReason: string;
  items: TransferItem[];
  total: number;
  payments: TransferPayment[] | null;
  paidAmount: number;
  /** true = data dari backend lama (belum mendukung bayar sebagian). */
  outdated?: boolean;
}

export interface TransferBranch {
  id: string;
  name: string;
}

export interface TransferStock {
  productId: string;
  name: string;
  kind: string;
  stock: number;
  price: number;
  origin: string;
  velg?: boolean;
}

const BASE = "/api/v1/transactions/movements/requests";

export async function listTransfers(): Promise<Transfer[]> {
  const res = await fetchJson<{ data: Transfer[] }>(BASE);
  // Backend versi lama belum mengirim paidAmount: isi dari status lunas supaya
  // tidak tampil NaN, dan tandai agar pembayaran dikunci di halaman.
  return (res.data ?? []).map((row) =>
    Number.isFinite(row.paidAmount) ? row : { ...row, paidAmount: row.paid ? row.total : 0, outdated: true },
  );
}

export async function listTransferBranches(): Promise<{ branches: TransferBranch[]; ownStoreId: string }> {
  const res = await fetchJson<{ data: TransferBranch[]; ownStoreId: string }>(`${BASE}/branches`);
  return { branches: res.data ?? [], ownStoreId: res.ownStoreId ?? "" };
}

/** transferId: diisi saat mengubah movement, agar qty-nya dihitung tersedia lagi. */
export async function listTransferStock(storeId: string, transferId = ""): Promise<TransferStock[]> {
  const extra = transferId ? `&transfer_id=${encodeURIComponent(transferId)}` : "";
  const res = await fetchJson<{ data: TransferStock[] }>(`${BASE}/stock?store_id=${encodeURIComponent(storeId)}${extra}`);
  return res.data ?? [];
}

export async function createTransfer(body: {
  requester_store_id: string;
  source_store_id: string;
  request_date: string;
  notes: string;
  items: { product_id: string; qty: number }[];
}): Promise<{ id: string; number: string }> {
  return fetchJson<{ id: string; number: string }>(BASE, { method: "POST", body: JSON.stringify(body) });
}

export type TransferAction = "approve" | "reject" | "cancel" | "arrival" | "pay" | "unpay" | "edit" | "post-spend";

export async function runTransferAction(id: string, action: TransferAction, body: object = {}): Promise<void> {
  await fetchJson(`${BASE}/${id}/${action}`, { method: "POST", body: JSON.stringify(body) });
}

export async function deleteTransfer(id: string): Promise<void> {
  await fetchJson(`${BASE}/${id}`, { method: "DELETE" });
}

/** Daftar movement; dimuat ulang saat ada perubahan realtime. */
export function useTransfers() {
  const { movements, sellouts } = useData();
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const reload = useCallback(async () => {
    if (!isApiMode()) {
      setLoading(false);
      return;
    }
    try {
      setTransfers(await listTransfers());
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Gagal memuat data movement.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload, movements, sellouts]);

  return { transfers, loading, loadError, reload };
}

/**
 * Ringkasan pembayaran dalam jumlah barang. Uang yang sudah dibayar dianggap
 * melunasi barang satu per satu sesuai urutan di daftar.
 */
export function transferProgress(t: Transfer, paid = t.paidAmount) {
  let money = paid;
  let qty = 0;
  let sold = 0;
  let paidQty = 0;
  let soldValue = 0;
  for (const item of t.items) {
    qty += item.qty;
    sold += item.soldQty ?? 0;
    soldValue += (item.soldQty ?? 0) * item.price;
    const units = item.price > 0 ? Math.min(item.qty, Math.floor((money + 0.005) / item.price)) : 0;
    paidQty += units;
    money -= units * item.price;
  }
  return {
    qty,
    sold,
    paidQty,
    /** Angka kolom Terjual: barang yang sudah dibayar dihitung terjual. */
    settled: Math.max(sold, paidQty),
    unpaidQty: qty - paidQty,
    outstanding: Math.max(0, t.total - paid),
    /** Nilai barang terjual yang belum dibayar. */
    due: Math.max(0, Math.min(soldValue, t.total) - paid),
  };
}

export interface MovementProfitRow {
  key: string;
  number: string;
  date: string;
  seller: string;
  buyer: string;
  name: string;
  kind: string;
  qty: number;
  revenue: number;
  cogs: number;
  profit: number;
}

/**
 * Profit cabang pemberi dari movement yang sudah di-ACC: harga ke cabang lain
 * dikurangi modal. Modal hanya dikirim server ke cabang pemberi dan pusat.
 * store kosong = semua cabang. Status pembayaran tidak memengaruhi profit.
 */
export function movementProfitRows(transfers: Transfer[], store: string): MovementProfitRow[] {
  return transfers
    .filter((t) => t.status === "Disetujui" && (!store || t.sourceName === store))
    .flatMap((t) =>
      t.items
        .filter((item) => item.unitCost !== undefined)
        .map((item) => {
          const revenue = item.qty * item.price;
          const cogs = item.qty * (item.unitCost ?? 0);
          return {
            key: `${t.id}-${item.productId}`,
            number: t.number,
            date: t.approvedDate,
            seller: t.sourceName,
            buyer: t.requesterName,
            name: item.name,
            kind: item.kind,
            qty: item.qty,
            revenue,
            cogs,
            profit: revenue - cogs,
          };
        }),
    );
}
