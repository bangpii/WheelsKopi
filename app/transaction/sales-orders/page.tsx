"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { ApiError, fetchJson, isApiMode } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { rupiah } from "@/lib/dashboard-data";
import { closeOnBackdrop } from "@/lib/modal";
import { hasPermission, useCan } from "@/lib/permissions";
import { displayDate, todayInputDate } from "@/lib/transaction-data";
import { useBranchOptions, useFormStores, useShowBranchFilter } from "@/lib/use-branch-options";
import { useLocalList } from "@/lib/use-local-list";
import { useModalDraft } from "@/lib/use-modal-draft";
import { useTenant } from "@/lib/use-tenant";
import { useCategoryAccess } from "@/lib/role-limits";
import { SO_PREFILL_KEY, composeSalesItem, salesKind, type SalesKind, type SalesOrderPrefill, type SalesSpec } from "@/lib/so-to-po";

const PAGE_SIZE = 8;
const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm align-top";
const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

type Category = SalesOrderPrefill["category"];

interface OrderItem extends SalesSpec {
  lineId: string;
  category: Category | "";
  subKategori: string;
  productId: string;
  namaBarang: string;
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
  supplier_id: string;
  supplier_name: string;
}

type SalesOrder = OrderForm & { id: string; total: number };

const emptyItem: OrderItem = {
  lineId: "", category: "Others", subKategori: "Velg", productId: "", namaBarang: "",
  merk: "", type: "", sizes: "", ring: "", wide: "", hole: "", et: "", colour: "", qty: "1", price: "",
};

const KIND_OPTIONS: { value: SalesKind; label: string; category: Category; subKategori: string }[] = [
  { value: "Ban", label: "Ban", category: "Ban", subKategori: "" },
  { value: "Velg", label: "Velg", category: "Others", subKategori: "Velg" },
  { value: "NonVelg", label: "Non Velg", category: "Others", subKategori: "" },
  { value: "Sorted", label: "Sorted", category: "Sorted", subKategori: "" },
];

type SpecKey = "merk" | "type" | "ring" | "wide" | "hole" | "et" | "colour" | "sizes";

/** Kolom isian barang baru per kategori: [kolom, label, contoh]. */
const SPEC_FIELDS: Record<SalesKind, [SpecKey, string, string][]> = {
  Ban: [
    ["merk", "Merek", "Dunlop"], ["type", "Nama / Tipe", "Enasave"], ["wide", "Lebar tapak", "195"],
    ["hole", "Tinggi", "65"], ["ring", "Ring", "15"],
  ],
  Velg: [
    ["merk", "Merek", "SSW"], ["type", "Nama / Tipe", "S165"], ["ring", "Ring", "18"], ["wide", "Lebar", "8,5"],
    ["hole", "PCD (lubang baut)", "5x114.3"], ["et", "ET (offset)", "35"], ["colour", "Warna", "BMC"],
  ],
  NonVelg: [["merk", "Merek", "Brembo"], ["type", "Nama barang", "Kampas rem"], ["sizes", "Ukuran (opsional)", "M12"]],
  Sorted: [["merk", "Merek", "Lavender"], ["type", "Nama barang", "Parfum mobil"], ["sizes", "Ukuran (opsional)", "100ml"]],
};

const newItem = (): OrderItem => ({ ...emptyItem, lineId: crypto.randomUUID() });

/** Nama barang: hasil gabungan isian; data lama tanpa nama memakai Merk + Type + Sizes. */
const itemName = (item: OrderItem) =>
  item.namaBarang.trim() || [item.merk, item.type, item.sizes].map((v) => v.trim()).filter(Boolean).join(" ");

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
  supplier_id: "",
  supplier_name: "",
};

const headerFields = [
  ["number", "No. Sales Order", "Nomor di kertas SO, cth: SO-001"],
  ["order_date", "Tanggal Order", ""],
  ["customer_name", "Nama Pelanggan", "Nama pemesan, cth: Koko Wheels"],
  ["received_by", "Diterima Oleh", "Pilih nama penerima SO"],
  ["contact_person", "Contact Person", "Nama / No. HP yang bisa dihubungi"],
  ["address", "Alamat", "Alamat pemesan"],
] as const;

const lineTotal = (item: OrderItem) => (Number(item.qty) || 0) * (Number(item.price) || 0);

/** Database kosong mengirim null; form butuh teks. */
function fromRow(row: Partial<SalesOrder>): SalesOrder {
  const clean = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  return {
    ...emptyForm,
    ...clean,
    id: String(row.id),
    // Order lama belum punya id baris dan kategori.
    items: (row.items ?? []).map((item: Partial<OrderItem>, index) => ({
      ...emptyItem,
      category: "" as const,
      ...item,
      lineId: item.lineId || `${row.id}:${index}`,
    })),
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
  const tenant = useTenant();
  const { stores, suppliers, products, purchaseOrders, users, rolePermissions } = useData();
  const router = useRouter();
  const access = useCategoryAccess();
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

  // "Diterima Oleh": hanya user yang boleh membuka menu Sales Orders.
  const [remoteReceivers, setRemoteReceivers] = useState<{ id: string; name: string; role: string }[]>([]);
  useEffect(() => {
    if (!isApiMode() || !isOpen) return;
    let active = true;
    fetchJson<{ data: { id: string; name: string; role: string }[] }>(
      `/api/v1/sales-order-receivers?store_id=${encodeURIComponent(form.store_id)}`,
    )
      .then((res) => { if (active) setRemoteReceivers(res.data ?? []); })
      .catch((err) => {
        if (!active) return;
        setRemoteReceivers([]);
        setError(`Gagal memuat daftar penerima. ${err instanceof Error ? err.message : ""}`);
      });
    return () => { active = false; };
  }, [isOpen, form.store_id]);
  const receivers = isApiMode()
    ? remoteReceivers
    : users.filter((user) => user.status === "Aktif" && hasPermission(rolePermissions, user.role, "sales-order", "view"));

  const keyword = search.trim().toLowerCase();
  const filtered = records.filter(
    (row) =>
      (store === "Semua Store" || storeName(row.store_id) === store) &&
      (!keyword ||
        [row.number, row.customer_name, row.supplier_name, row.received_by, ...row.items.flatMap((i) => [i.namaBarang, i.merk, i.type, i.sizes])]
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
      startCreate({ ...emptyForm, items: [newItem()], order_date: todayInputDate(), store_id: first?.id ?? "" });
    }
    setIsOpen(true);
  };

  const setItem = (index: number, key: keyof OrderItem, value: string) =>
    setForm({
      ...form,
      items: form.items.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    });

  const patchItem = (index: number, patch: Partial<OrderItem>) =>
    setForm({
      ...form,
      items: form.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });

  /** Mengubah isian spesifikasi sekaligus menyusun ulang ukuran dan nama barang. */
  const setSpec = (index: number, key: SpecKey, value: string) => {
    const next = { ...form.items[index], [key]: value };
    const composed = composeSalesItem(next);
    // Order lama: ukuran bebas tidak boleh terhapus sebelum kolom ukuran barunya diisi.
    patchItem(index, { [key]: value, namaBarang: composed.namaBarang, sizes: composed.sizes || next.sizes });
  };

  const pickProduct = (index: number, productId: string) => {
    const p = products.find((product) => product.id === productId);
    patchItem(index, p
      ? {
          productId,
          namaBarang: p.namaBarang,
          subKategori: p.subKategori,
          merk: p.merekBan || p.merekProduk || "",
          type: p.typeBan || p.typeVelg || "",
          sizes: p.ukuran && p.ukuran !== "-" ? p.ukuran : "",
          ring: "", wide: "", hole: "", et: "", colour: "",
        }
      : { productId: "", namaBarang: "", merk: "", type: "", sizes: "" });
  };

  const createPO = (row: SalesOrder, item: OrderItem) => {
    const prefill: SalesOrderPrefill = {
      salesLineId: item.lineId,
      category: item.category as Category,
      subKategori: item.category === "Ban" ? "" : item.subKategori.trim(),
      productId: item.productId,
      namaBarang: itemName(item),
      supplier: row.supplier_name,
      deliverTo: storeName(row.store_id),
      invoiceNumber: row.invoice_no,
      merek: item.merk,
      type: item.type,
      sizes: item.sizes,
      ring: item.ring,
      wide: item.wide,
      hole: item.hole,
      et: item.et,
      qty: item.qty,
      price: item.price,
      soNumber: row.number,
    };
    window.sessionStorage.setItem(SO_PREFILL_KEY, JSON.stringify(prefill));
    router.push("/purchase-orders");
  };

  const poStatus = (row: SalesOrder, item: OrderItem) => {
    // Satu baris bisa punya beberapa PO kalau barangnya datang bertahap.
    const orders = purchaseOrders.filter((order) => order.salesLineId === item.lineId);
    if (orders.length > 0) {
      return (
        <span className="text-xs font-semibold text-primary">
          {orders.map((po) => `${po.number} (${po.qty} ${po.received ? "diterima" : "menunggu"})`).join(", ")}
        </span>
      );
    }
    if (!item.category || !row.supplier_name) return <span className="text-xs text-muted-foreground">Lengkapi dulu</span>;
    if (!can("purchase-order", "input") || !access.canAdd("purchase-order", item.category)) return <span>-</span>;
    return (
      <button type="button" onClick={() => createPO(row, item)} className="text-xs font-semibold text-primary underline">
        Buat PO
      </button>
    );
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const items = form.items.filter((item) => item.productId || itemName(item));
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
              Sales Orders ({tenant.kind === "cabang" ? tenant.name : "All Store"})
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Catat sales order dari sales supplier, lalu buat PO per baris. Sales Order sendiri tidak mengubah stok, kas, maupun Sellout.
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
                  {["No.", "Tanggal", "Pelanggan", "Store", "Supplier", "Barang", "Merk", "Type", "Sizes", "Qty", "Selling Price", "PO", "Total", "Diterima Oleh", "Aksi"].map(
                    (label) => (
                      <th key={label} className={thClass}>{label}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={15} className="px-4 py-14 text-center text-sm text-muted-foreground">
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
                      <td className={tdClass}>{row.supplier_name || "-"}</td>
                      <td className={tdClass}>{stacked(row, (i) => itemName(i))}</td>
                      <td className={tdClass}>{stacked(row, (i) => i.merk)}</td>
                      <td className={tdClass}>{stacked(row, (i) => i.type)}</td>
                      <td className={tdClass}>{stacked(row, (i) => i.sizes)}</td>
                      <td className={`${tdClass} font-mono`}>{stacked(row, (i) => i.qty)}</td>
                      <td className={`${tdClass} font-mono`}>{stacked(row, (i) => rupiah.format(Number(i.price) || 0))}</td>
                      <td className={tdClass}>
                        {row.items.map((item) => <p key={item.lineId}>{poStatus(row, item)}</p>)}
                      </td>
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
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Supplier</span>
                  <select
                    required
                    value={form.supplier_name}
                    onChange={(event) => {
                      const supplier = suppliers.find((item) => item.name === event.target.value);
                      // Id lokal (bukan UUID) tidak dikirim ke database.
                      const id = supplier && /^[0-9a-f-]{36}$/i.test(supplier.id) ? supplier.id : "";
                      setForm({ ...form, supplier_name: event.target.value, supplier_id: id });
                    }}
                    className={fieldClass}
                  >
                    <option value="">Pilih supplier (daftarkan dulu di Menu Supplier)</option>
                    {form.supplier_name && !suppliers.some((item) => item.name === form.supplier_name) && (
                      <option value={form.supplier_name}>{form.supplier_name}</option>
                    )}
                    {suppliers.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                  </select>
                </label>
                {headerFields.map(([key, label, hint]) => key === "received_by" ? (
                  <label key={key} className="space-y-1.5 text-sm">
                    <span className="font-medium">{label}</span>
                    <select
                      value={form.received_by}
                      onChange={(event) => setForm({ ...form, received_by: event.target.value })}
                      className={fieldClass}
                    >
                      <option value="">{hint}</option>
                      {/* Nama di order lama tetap tampil walau bukan user terdaftar. */}
                      {form.received_by && !receivers.some((user) => user.name === form.received_by) && (
                        <option value={form.received_by}>{form.received_by}</option>
                      )}
                      {receivers.map((user) => (
                        <option key={user.id} value={user.name}>{user.name} ({user.role})</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label key={key} className="space-y-1.5 text-sm">
                    <span className="font-medium">{label}</span>
                    <input
                      type={key === "order_date" ? "date" : "text"}
                      required={key === "number" || key === "order_date" || key === "customer_name"}
                      value={form[key]}
                      placeholder={hint}
                      onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                      className={fieldClass}
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-3">
                {form.items.map((item, index) => {
                  const kind = salesKind(item.category, item.subKategori);
                  const sameKind = products.filter((p) => salesKind(p.kategoriUtama, p.subKategori) === kind);
                  const sub = item.subKategori.trim().toLowerCase();
                  const choices = kind === "NonVelg" || kind === "Sorted"
                    ? sameKind.filter((p) => !sub || p.subKategori.trim().toLowerCase() === sub)
                    : sameKind;
                  return (
                  <div key={item.lineId || index} className="space-y-3 rounded-xl border border-border p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <label className="space-y-1.5 text-sm">
                        <span className="font-medium">Kategori</span>
                        <select
                          required
                          value={kind}
                          onChange={(event) => {
                            const option = KIND_OPTIONS.find((o) => o.value === event.target.value);
                            patchItem(index, {
                              category: option?.category ?? "", subKategori: option?.subKategori ?? "",
                              productId: "", namaBarang: "", merk: "", type: "", sizes: "",
                              ring: "", wide: "", hole: "", et: "", colour: "",
                            });
                          }}
                          className={fieldClass}
                        >
                          <option value="">Pilih kategori</option>
                          {KIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </label>
                      {(kind === "NonVelg" || kind === "Sorted") && (
                        <label className="space-y-1.5 text-sm">
                          <span className="font-medium">Sub Kategori</span>
                          <input
                            required
                            list={`so-sub-${index}`}
                            value={item.subKategori}
                            // Ganti sub kategori = pilihan barang lama tidak berlaku lagi.
                            onChange={(event) => patchItem(index, item.productId
                              ? { subKategori: event.target.value, productId: "", namaBarang: "", merk: "", type: "", sizes: "" }
                              : { subKategori: event.target.value })}
                            placeholder={kind === "Sorted" ? "cth: Parfum" : "cth: Kampas Rem"}
                            className={fieldClass}
                          />
                          <datalist id={`so-sub-${index}`}>
                            {[...new Set(sameKind.map((p) => p.subKategori))]
                              .filter(Boolean)
                              .map((name) => <option key={name} value={name} />)}
                          </datalist>
                        </label>
                      )}
                      <label className={`space-y-1.5 text-sm ${kind === "NonVelg" || kind === "Sorted" ? "sm:col-span-2" : "sm:col-span-3"}`}>
                        <span className="font-medium">Barang di Distribusi</span>
                        <select value={item.productId} disabled={!kind} onChange={(event) => pickProduct(index, event.target.value)} className={fieldClass}>
                          <option value="">{kind ? "Barang baru (belum terdaftar)" : "Pilih kategori dulu"}</option>
                          {choices.map((p) => <option key={p.id} value={p.id}>{p.namaBarang}</option>)}
                        </select>
                      </label>
                    </div>
                    {kind && !item.productId && (
                      <>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {SPEC_FIELDS[kind].map(([key, label, example]) => (
                            <label key={key} className="space-y-1.5 text-sm">
                              <span className="font-medium">{label}</span>
                              <input
                                value={item[key] ?? ""}
                                onChange={(event) => setSpec(index, key, event.target.value)}
                                placeholder={`cth: ${example}`}
                                className={fieldClass}
                              />
                            </label>
                          ))}
                        </div>
                        <p className="rounded-xl bg-muted/50 px-3 py-2 text-sm">
                          <span className="text-muted-foreground">Nama barang (otomatis): </span>
                          <span className="font-medium">{itemName(item) || "terisi setelah kolom di atas diisi"}</span>
                        </p>
                      </>
                    )}
                    <div className="grid grid-cols-[1fr_1.5fr_auto] items-end gap-3">
                      <label className="space-y-1.5 text-sm">
                        <span className="font-medium">Jumlah (pcs)</span>
                        <input
                          inputMode="numeric"
                          value={item.qty ? Number(item.qty).toLocaleString("id-ID") : ""}
                          onChange={(event) => setItem(index, "qty", event.target.value.replace(/\D/g, ""))}
                          placeholder="cth: 4"
                          className={fieldClass}
                        />
                      </label>
                      <label className="space-y-1.5 text-sm">
                        <span className="font-medium">Harga satuan (Rp)</span>
                        <input
                          inputMode="numeric"
                          value={item.price ? Number(item.price).toLocaleString("id-ID") : ""}
                          onChange={(event) => setItem(index, "price", event.target.value.replace(/\D/g, ""))}
                          placeholder="cth: 5.000.000"
                          className={fieldClass}
                        />
                      </label>
                      <button
                        type="button"
                        aria-label="Hapus baris"
                        disabled={form.items.length === 1}
                        onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== index) })}
                        className="p-2.5 text-muted-foreground hover:text-danger disabled:opacity-30"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    <p className="text-right font-mono text-sm">{rupiah.format(lineTotal(item))}</p>
                  </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, items: [...form.items, newItem()] })}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-primary"
                >
                  <Plus className="size-4" />
                  Tambah baris
                </button>
                <span className="font-mono text-lg font-semibold">TOTAL {rupiah.format(formTotal)}</span>
              </div>

              <div>
                <h3 className="text-sm font-semibold">Pengiriman</h3>
                <p className="text-xs text-muted-foreground">Opsional. Isi nanti lewat tombol Edit kalau datanya belum ada.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Pengiriman</span>
                  <input
                    value={form.delivery}
                    onChange={(event) => setForm({ ...form, delivery: event.target.value })}
                    placeholder="Dikirim lewat apa, cth: Ekspedisi JNE"
                    className={fieldClass}
                  />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Tanggal Pengiriman</span>
                  <input
                    type="date"
                    value={form.delivery_date}
                    onChange={(event) => setForm({ ...form, delivery_date: event.target.value })}
                    className={fieldClass}
                  />
                </label>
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
