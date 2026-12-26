"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { ApiError, fetchJson, isApiMode } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";
import { closeOnBackdrop } from "@/lib/modal";
import { useCan } from "@/lib/permissions";
import { displayDate, todayInputDate } from "@/lib/transaction-data";
import { useBranchOptions, useFormStores, useShowBranchFilter } from "@/lib/use-branch-options";
import { useLocalList } from "@/lib/use-local-list";
import { useModalDraft } from "@/lib/use-modal-draft";

const PAGE_SIZE = 8;
const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm align-top";
const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

interface OrderItem {
  merk: string;
  type: string;
  sizes: string;
  qty: string;
  price: string;
}

// Nama kolom mengikuti tabel sales_orders di database.
interface OrderForm {
  store_id: string;
  number: string;
  order_date: string;
  customer_name: string;
  contact_person: string;
  address: string;
  received_by: string;
  items: OrderItem[];
  payment_system: string;
  approval: string;
  delivery: string;
  delivery_date: string;
  delivery_note_no: string;
  invoice_no: string;
}

type SalesOrder = OrderForm & { id: string; total: number };

const emptyItem: OrderItem = { merk: "", type: "", sizes: "", qty: "1", price: "" };

const emptyForm: OrderForm = {
  store_id: "",
  number: "",
  order_date: "",
  customer_name: "",
  contact_person: "",
  address: "",
  received_by: "",
  items: [emptyItem],
  payment_system: "",
  approval: "",
  delivery: "",
  delivery_date: "",
  delivery_note_no: "",
  invoice_no: "",
};

const headerFields = [
  ["number", "No. Sales Order"],
  ["order_date", "Tanggal Order"],
  ["customer_name", "Nama Pelanggan"],
  ["received_by", "Diterima Oleh"],
  ["contact_person", "Contact Person"],
  ["address", "Alamat"],
] as const;

const footerFields = [
  ["payment_system", "Sistem Pembayaran"],
  ["approval", "Approval"],
  ["delivery", "Delivery"],
  ["delivery_date", "Tanggal Delivery"],
  ["delivery_note_no", "No. Surat Jalan"],
  ["invoice_no", "No. Invoice"],
] as const;

const lineTotal = (item: OrderItem) => (Number(item.qty) || 0) * (Number(item.price) || 0);

/** Database kosong mengirim null; form butuh teks. */
function fromRow(row: Partial<SalesOrder>): SalesOrder {
  const clean = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  return {
    ...emptyForm,
    ...clean,
    id: String(row.id),
    order_date: (row.order_date ?? "").slice(0, 10),
    delivery_date: (row.delivery_date ?? "").slice(0, 10),
    total: Number(row.total) || 0,
  };
}

/**
 * Pusat yang memilih toko cabang menulis langsung ke database cabang itu, supaya
 * cabang ikut melihatnya. Toko tanpa database sendiri disimpan di pusat.
 */
async function writeOrder<T>(path: string, init: RequestInit, storeId: string): Promise<T> {
  try {
    return await fetchJson<T>(path, { ...init, headers: { "X-Branch-Store": storeId } });
  } catch (error) {
    if (error instanceof ApiError && error.code === "branch_unavailable") {
      return fetchJson<T>(path, init);
    }
    throw error;
  }
}

export default function SalesOrdersPage() {
  const { stores } = useData();
  const { storeNames, pickStore } = useFormStores();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const can = useCan();
  const local = useLocalList<SalesOrder>("wheelskopi_sales_orders");
  const [remote, setRemote] = useState<SalesOrder[]>([]);
  const records = isApiMode() ? remote : local.items;

  const [search, setSearch] = useState("");
  const [store, setStore] = useState("Semua Store");
  const [page, setPage] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { form, setForm, startCreate, startEdit, preserveDraft, discardDraft } =
    useModalDraft<OrderForm>(emptyForm);

  const load = useCallback(() => {
    if (!isApiMode()) return;
    fetchJson<{ data: Partial<SalesOrder>[] }>("/api/v1/sales-orders?limit=500")
      .then((res) => setRemote(res.data.map(fromRow)))
      .catch((err) => setError(`Gagal memuat sales order. ${err instanceof Error ? err.message : ""}`));
  }, []);

  useEffect(load, [load]);

  const storeName = (id: string) => stores.find((item) => item.id === id)?.storeName ?? "-";

  const keyword = search.trim().toLowerCase();
  const filtered = records.filter(
    (row) =>
      (store === "Semua Store" || storeName(row.store_id) === store) &&
      (!keyword ||
        [row.number, row.customer_name, row.received_by, ...row.items.flatMap((i) => [i.merk, i.type, i.sizes])]
          .some((value) => value.toLowerCase().includes(keyword))),
  );
  const { page: currentPage, rows } = paginateRows(filtered, page, PAGE_SIZE);
  const grandTotal = filtered.reduce((sum, row) => sum + row.total, 0);
  const formTotal = form.items.reduce((sum, item) => sum + lineTotal(item), 0);

  const open = (row?: SalesOrder) => {
    setError("");
    setEditingId(row?.id ?? "");
    if (row) {
      startEdit(row);
    } else {
      const first = stores.find((item) => item.storeName === storeNames[0]);
      startCreate({ ...emptyForm, order_date: todayInputDate(), store_id: first?.id ?? "" });
    }
    setIsOpen(true);
  };

  const setItem = (index: number, key: keyof OrderItem, value: string) =>
    setForm({
      ...form,
      items: form.items.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    });

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const items = form.items.filter((item) => item.merk.trim() || item.type.trim() || item.sizes.trim());
    if (items.length === 0) {
      setError("Isi minimal satu barang.");
      return;
    }
    const payload = { ...form, items, total: items.reduce((sum, item) => sum + lineTotal(item), 0) };
    setSaving(true);
    setError("");
    try {
      if (isApiMode()) {
        const res = await writeOrder<{ data: Partial<SalesOrder> }>(
          editingId ? `/api/v1/sales-orders/${editingId}` : "/api/v1/sales-orders",
          { method: editingId ? "PUT" : "POST", body: JSON.stringify(payload) },
          form.store_id,
        );
        const saved = fromRow(res.data);
        setRemote((list) =>
          editingId ? list.map((row) => (row.id === saved.id ? saved : row)) : [saved, ...list],
        );
      } else {
        const saved = { ...payload, id: editingId || crypto.randomUUID() };
        local.update(
          editingId ? local.items.map((row) => (row.id === editingId ? saved : row)) : [saved, ...local.items],
        );
      }
      discardDraft();
      setIsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (row: SalesOrder) => {
    if (!window.confirm(`Hapus sales order ${row.number}?`)) return;
    try {
      if (isApiMode()) {
        await writeOrder(`/api/v1/sales-orders/${row.id}`, { method: "DELETE" }, row.store_id);
        setRemote((list) => list.filter((item) => item.id !== row.id));
      } else {
        local.update(local.items.filter((item) => item.id !== row.id));
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Gagal menghapus.");
    }
  };

  const close = () => {
    discardDraft();
    setIsOpen(false);
  };

  const stacked = (row: SalesOrder, render: (item: OrderItem) => string) =>
    row.items.map((item, index) => <p key={index}>{render(item) || "-"}</p>);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">Transaction</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Sales Orders (All Store)
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Catat sales order dari sales. Tidak mengubah stok, kas, maupun Sellout.
            </p>
          </div>
          {can("sales-order", "input") && (
            <button
              type="button"
              onClick={() => open()}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              <Plus className="size-4" />
              Tambah Sales Order
            </button>
          )}
        </header>

        {error && !isOpen && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

        <div className="surface overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-sm">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Cari nomor, pelanggan, barang..."
                className="field-input w-full pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {showBranchFilter && (
                <select
                  value={store}
                  onChange={(event) => {
                    setStore(event.target.value);
                    setPage(1);
                  }}
                  className="field-select"
                >
                  <option value="Semua Store">Semua Cabang</option>
                  {branchOptions.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              )}
              <span className="rounded-full border border-border bg-muted/60 px-3 py-1.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                {filtered.length} order • {rupiah.format(grandTotal)}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1150px]">
              <thead className="bg-muted/50">
                <tr>
                  {["No.", "Tanggal", "Pelanggan", "Store", "Merk", "Type", "Sizes", "Qty", "Selling Price", "Total", "Diterima Oleh", "Aksi"].map(
                    (label) => (
                      <th key={label} className={thClass}>{label}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-14 text-center text-sm text-muted-foreground">
                      Belum ada sales order.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className={`${tdClass} font-mono font-semibold`}>{row.number}</td>
                      <td className={tdClass}>{displayDate(row.order_date)}</td>
                      <td className={`${tdClass} font-medium`}>{row.customer_name}</td>
                      <td className={tdClass}>{storeName(row.store_id)}</td>
                      <td className={tdClass}>{stacked(row, (i) => i.merk)}</td>
                      <td className={tdClass}>{stacked(row, (i) => i.type)}</td>
                      <td className={tdClass}>{stacked(row, (i) => i.sizes)}</td>
                      <td className={`${tdClass} font-mono`}>{stacked(row, (i) => i.qty)}</td>
                      <td className={`${tdClass} font-mono`}>{stacked(row, (i) => rupiah.format(Number(i.price) || 0))}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{rupiah.format(row.total)}</td>
                      <td className={tdClass}>{row.received_by || "-"}</td>
                      <td className={tdClass}>
                        <div className="flex gap-2">
                          {can("sales-order", "edit") && (
                            <button type="button" onClick={() => open(row)} aria-label="Edit" className="text-muted-foreground hover:text-primary">
                              <Pencil className="size-4" />
                            </button>
                          )}
                          {can("sales-order", "delete") && (
                            <button type="button" onClick={() => remove(row)} aria-label="Hapus" className="text-muted-foreground hover:text-danger">
                              <Trash2 className="size-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onMouseDown={closeOnBackdrop(() => {
            // Draft hanya disimpan untuk input baru, bukan edit.
            if (editingId) discardDraft();
            else preserveDraft();
            setIsOpen(false);
          })}
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                {editingId ? "Edit Sales Order" : "Sales Order Form"}
              </h2>
              <button type="button" onClick={close} aria-label="Tutup" className="text-muted-foreground hover:text-danger">
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={save} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {pickStore && (
                  <label className="space-y-1.5 text-sm sm:col-span-2">
                    <span className="font-medium">Store</span>
                    <select
                      required
                      disabled={!!editingId}
                      value={form.store_id}
                      onChange={(event) => setForm({ ...form, store_id: event.target.value })}
                      className={fieldClass}
                    >
                      <option value="">Pilih store</option>
                      {stores
                        .filter((item) => storeNames.includes(item.storeName))
                        .map((item) => (
                          <option key={item.id} value={item.id}>{item.storeName}</option>
                        ))}
                    </select>
                  </label>
                )}
                {headerFields.map(([key, label]) => (
                  <label key={key} className="space-y-1.5 text-sm">
                    <span className="font-medium">{label}</span>
                    <input
                      type={key === "order_date" ? "date" : "text"}
                      required={key === "number" || key === "order_date" || key === "customer_name"}
                      value={form[key]}
                      onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                      className={fieldClass}
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-2 overflow-x-auto">
                <div className="min-w-[720px] space-y-2">
                  <div className="grid grid-cols-[1fr_1fr_2fr_0.6fr_1.2fr_1.2fr_auto] gap-2 text-[10px] font-semibold uppercase text-muted-foreground">
                    <span>Merk</span>
                    <span>Type</span>
                    <span>Sizes</span>
                    <span>Qty</span>
                    <span>Selling Price</span>
                    <span>Total</span>
                    <span className="w-4" />
                  </div>
                  {form.items.map((item, index) => (
                    <div key={index} className="grid grid-cols-[1fr_1fr_2fr_0.6fr_1.2fr_1.2fr_auto] items-center gap-2">
                      {(["merk", "type", "sizes", "qty", "price"] as const).map((key) => (
                        <input
                          key={key}
                          aria-label={key}
                          type={key === "qty" || key === "price" ? "number" : "text"}
                          min={0}
                          value={item[key]}
                          onChange={(event) => setItem(index, key, event.target.value)}
                          className={fieldClass}
                        />
                      ))}
                      <span className="font-mono text-sm">{rupiah.format(lineTotal(item))}</span>
                      <button
                        type="button"
                        aria-label="Hapus baris"
                        disabled={form.items.length === 1}
                        onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== index) })}
                        className="text-muted-foreground hover:text-danger disabled:opacity-30"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, items: [...form.items, emptyItem] })}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-primary"
                >
                  <Plus className="size-4" />
                  Tambah baris
                </button>
                <span className="font-mono text-lg font-semibold">TOTAL {rupiah.format(formTotal)}</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {footerFields.map(([key, label]) => (
                  <label key={key} className="space-y-1.5 text-sm">
                    <span className="font-medium">{label}</span>
                    <input
                      type={key === "delivery_date" ? "date" : "text"}
                      value={form[key]}
                      onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                      className={fieldClass}
                    />
                  </label>
                ))}
              </div>

              {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
