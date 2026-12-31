"use client";

import { OtherSplitChips, matchSplit, type OtherSplit } from "@/components/other-split";
import { useEffect, useMemo, useRef, useState } from "react";
import { Car, Minus, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { isSpooring, mechanicsOf, serviceBonus, usePayroll } from "@/lib/payroll";
import { useCan } from "@/lib/permissions";
import { rupiah } from "@/lib/dashboard-data";
import { closeOnBackdrop } from "@/lib/modal";
import {
  displayDate,
  inputTime,
  selloutSubtotal,
  todayInputDate,
  type SelloutItem,
  type SelloutRecord,
} from "@/lib/transaction-data";
import { restoreSelloutStock } from "@/lib/integration";
import { fetchJson, isApiMode } from "@/lib/api";
import { mapProductFromApi } from "@/lib/api-sync";
import { useDivision } from "@/lib/use-division";
import { useCurrentUser } from "@/lib/use-current-user";
import { useStockAges } from "@/lib/use-stock-ages";
import { StockAgeBadge } from "@/components/stock/stock-age-badge";
import { isOldStock, oldestDate, saleKey, summarizeByYear } from "@/lib/stock-age";
import { TutupBukuBar, useClosings } from "@/components/sellout/closing";
import { accountOf } from "@/lib/sales-account";
import { accountLabel, usePosSettings } from "@/lib/pos";
import { BackofficeSellout } from "@/components/sellout/backoffice-sellout";
import {
  useBranchOptions,
  useFormStores,
  useShowBranchFilter,
  usePusatStores,
} from "@/lib/use-branch-options";

import { usePriceApproval } from "@/components/sellout/price-approval";
import { PriceInput } from "@/components/sellout/price-input";
import { itemPayKind, payLabel, paymentKindFor, paymentSummary, type PayKind } from "@/lib/sellout-payment";
import { useAppStore } from "@/lib/store/app-store";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { CarCombobox } from "@/components/car-combobox";
import { splitCarText } from "@/lib/car-catalog";
import {
  BiayaTable,
  OtbcCards,
  debitOf,
  kreditOf,
  type OtbcKey,
} from "@/components/sellout/otbc";

const PAGE_SIZE = 8;

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-ring/30";

const thClass =
  "whitespace-nowrap border-b border-border px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-4 py-3 text-sm";

const filterClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50 sm:w-48";

type ItemKind = "barang" | "jasa";

const productCategories = ["Ban", "Others", "Sorted"] as const;

function itemKindOf(item: SelloutItem): ItemKind {
  return item.kind === "jasa" ? "jasa" : "barang";
}

interface SelloutForm {
  date: string;
  customer: string;
  phone: string;
  description: string;
  workDescription: string;
  car: string;
  licensePlate: string;
  unit: string;
  store: string;
  paymentMethod: string;
  selloutKind: "umum" | "others-velg";
}

const emptyForm: SelloutForm = {
  date: "",
  customer: "",
  phone: "",
  description: "",
  workDescription: "",
  car: "",
  licensePlate: "",
  unit: "",
  store: "",
  paymentMethod: "",
  selloutKind: "umum",
};

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Nomor bon berikutnya untuk mode lokal (tanpa backend).
 * Umum = K0001, K0002, ...; Others Velg = 00001, 00002, ... (urutan masing-masing terpisah).
 */
function nextLocalBonNumber(
  rows: SelloutRecord[],
  kind: SelloutForm["selloutKind"],
): string {
  let highest = 0;

  for (const row of rows) {
    const number = (row.number || "").trim();
    const match = kind === "umum" ? number.match(/^K(\d+)$/i) : number.match(/^(\d+)$/);

    if (match) highest = Math.max(highest, Number(match[1]));
  }

  const next = highest + 1;

  return kind === "umum" ? `K${String(next).padStart(4, "0")}` : String(next).padStart(5, "0");
}

/** Sellout Penjualan (input manual) dan Backoffice (sinkron) adalah dua halaman berbeda. */
export default function SelloutPage() {
  const division = useDivision();
  const [tab, setTab] = useState<"penjualan" | "backoffice">("penjualan");

  if (!isApiMode()) return <PenjualanSellout division="penjualan" />;
  if (division === null) {
    return <AppShell><p className="text-sm text-muted-foreground">Memuat...</p></AppShell>;
  }
  if (division === "backoffice") return <BackofficeSellout isAdmin={false} />;

  const tabs = division === "admin" && (
    <div className="flex gap-2">
      {(["penjualan", "backoffice"] as const).map((name) => (
        <button key={name} type="button" onClick={() => setTab(name)} aria-pressed={tab === name}
          className={`rounded-xl border px-4 py-2 text-sm font-semibold capitalize ${tab === name ? "border-primary bg-primary-soft" : "border-border"}`}>
          Sellout {name}
        </button>
      ))}
    </div>
  );

  return division === "admin" && tab === "backoffice"
    ? <BackofficeSellout isAdmin tabs={tabs} />
    : <PenjualanSellout division={division} tabs={tabs} />;
}

function PayBadge({ kind }: { kind?: PayKind }) {
  if (!kind) return null;
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${kind === "kredit" ? "bg-warning-soft text-warning" : "bg-success-soft text-success"}`}>
      {kind === "kredit" ? "CASH" : "TF"}
    </span>
  );
}

function StepTitle({ step, title, hint }: { step: number; title: string; hint: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{step}</span>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

function PenjualanSellout({ division, tabs }: { division: "admin" | "penjualan"; tabs?: React.ReactNode }) {
  const {
    stores,
    products,
    setProducts,
    customers,
    setCustomers,
    sellouts: records,
    setSellouts: setRecords,
    storeNames,
    payments,
    libraryCars,
    setLibraryCars,
    services,
    dailySpends,
  } = useData();
  const can = useCan();
  const router = useRouter();
  const stockAges = useStockAges();
  const branchOptions = useBranchOptions();
  // Toko Pusat hanya mengelola cabang: tidak ikut filter, total, maupun input.
  const pusat = usePusatStores();
  // Administrator boleh mengubah/menghapus yang sudah invoice atau tutup buku.
  const isAdmin = useCurrentUser().role.toLowerCase() === "administrator";
  const [manual, setManual] = useState(false);
  const [manualData, setManualData] = useState({ number: "", discount: 0, total: 0 });
  const showBranchFilter = useShowBranchFilter();
  // Website cabang: toko otomatis toko sendiri (pickStore = false).
  const { storeNames: formStoreNames, pickStore } = useFormStores();
  const ownStore = pickStore ? "" : (formStoreNames[0] ?? "");
  const [search, setSearch] = useState("");
  // Kosong berarti hari ini. Ganti tanggal untuk melihat hari lain.
  const [pickedDate, setPickedDate] = useState("");
  const filterDate = pickedDate || todayInputDate();
  const [branchFilter, setBranchFilter] = useState("All");
  // Admin pusat memilih cabang lewat filter; user cabang otomatis tokonya sendiri.
  const { ensureApproved, dialog: priceDialog } = usePriceApproval();
  const closingStoreId = division === "admin" ? (stores.find((store) => store.storeName === branchFilter)?.id ?? "") : "";
  const closingReady = division !== "admin" || closingStoreId !== "";
  const { closings, error: closingError, reload: reloadClosings } = useClosings(closingStoreId, closingReady);
  const isClosed = (date: string, store?: string) =>
    !isAdmin && (division !== "admin" || store === branchFilter) && closings.some((row) => row.date === date);
  const [page, setPage] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SelloutForm>(emptyForm);
  const [items, setItems] = useState<SelloutItem[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [qty, setQty] = useState("1");
  // null = mengikuti harga master (ikut berubah bila master diperbarui).
  const [price, setPrice] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | ItemKind>("all");
  const [split, setSplit] = useState<OtherSplit>("Semua");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [otbc, setOtbc] = useState<OtbcKey>("all");
  const [itemTab, setItemTab] = useState<ItemKind>("barang");
  const [itemSplit, setItemSplit] = useState<OtherSplit>("Semua");
  const [productCategory, setProductCategory] = useState("All");
  const [serviceName, setServiceName] = useState("");
  const [mechanicId, setMechanicId] = useState("");
  const { employees } = usePayroll();
  const keepDraft = useRef(false);
  // Cara bayar barang yang sedang diinput; wajib dipilih supaya tidak salah masuk.
  const [payKind, setPayKind] = useState<PayKind | null>(null);
  const [tfMethod, setTfMethod] = useState("");
  // Baris daftar yang sedang diubah.
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const activeMethods = payments.filter((payment) => payment.status === "Aktif").map((payment) => payment.name);
  const tfMethods = activeMethods.filter((name) => paymentKindFor(name) === "debit");
  const payMethod = payKind === "kredit"
    ? activeMethods.find((name) => paymentKindFor(name) === "kredit") ?? "Cash"
    : tfMethod || tfMethods[0] || "Transfer";

  const resetForm = () => {
    setForm({
      ...emptyForm,
      date: todayInputDate(),
      store: pickStore ? (branchFilter === "All" ? "" : branchFilter) : ownStore,
      paymentMethod:
        payments.find((payment) => payment.status === "Aktif")?.name ?? "",
      selloutKind: "umum",
      unit: "1",
    });
    setItems([]);
    setSelectedProduct("");
    setQty("1");
    setPrice(null);
    setError("");
    setItemTab("barang");
    setProductCategory("All");
    setServiceName("");
    setMechanicId("");
    setPayKind(null);
    setTfMethod("");
    setEditIndex(null);
    setManual(false);
    setManualData({ number: "", discount: 0, total: 0 });
  };

  const softClose = () => {
    keepDraft.current = true;
    setIsOpen(false);
  };

  const handleBackdrop = (event: React.MouseEvent<HTMLElement>) => {
    closeOnBackdrop(softClose)(event);
  };

  const hardClose = () => {
    keepDraft.current = false;
    setEditingId(null);
    resetForm();
    setIsOpen(false);
  };

  // Penanda pemilik barang hasil Movement; hanya tampil di layar, tidak di invoice.
  usePosSettings();
  const ownerById = useMemo(
    () => new Map(products.flatMap((product) => (product.asalCabang ? [[product.id, product.asalCabang] as const] : []))),
    [products],
  );

  const productCategoryById = useMemo(
    () => new Map(products.map((product) => [product.id, product.kategori as string])),
    [products],
  );

  /** Item yang cocok dengan filter Jasa/Barang dan kategori barang. */
  const matchesItem = (item: SelloutItem) => {
    if (kindFilter !== "all" && itemKindOf(item) !== kindFilter) return false;
    if (kindFilter === "barang" && categoryFilter !== "All") {
      return productCategoryById.get(item.productId) === categoryFilter
        && matchSplit(split, categoryFilter, products.find((p) => p.id === item.productId)?.subKategori);
    }
    return true;
  };

  // OTBC dihitung untuk satu hari: tanggal yang dipilih, atau hari ini.
  const reportDate = filterDate;
  // Kolom tabel mengikuti filter Jasa / Barang.
  const showBarang = kindFilter !== "jasa";
  const showJasa = kindFilter !== "barang";
  const inBranch = (store: string) => !pusat.has(store) && (branchFilter === "All" || store === branchFilter);
  const daySellouts = records.filter(
    (row) => (row.dateISO ?? "") === reportDate && inBranch(row.store),
  );
  const daySpends = dailySpends.filter(
    (row) => (row.dateISO ?? row.date) === reportDate && inBranch(row.store),
  );

  const keyword = search.trim().toLowerCase();
  const filtered = records.filter((row) => {
    if ((row.dateISO ?? "") !== reportDate) return false;
    if (!inBranch(row.store)) return false;
    if (otbc === "T" && debitOf(row) <= 0) return false;
    if (otbc === "C" && kreditOf(row) <= 0) return false;
    if (kindFilter !== "all" && !row.items.some(matchesItem)) return false;
    if (!keyword) return true;
    return [
      row.number,
      row.customer,
      row.store,
      row.car,
      row.licensePlate,
      row.description,
    ].some((value) => value.toLowerCase().includes(keyword));
  });

  const { page: currentPage, rows: pagedSellouts } = paginateRows(filtered, page, PAGE_SIZE);

  const filteredItemTotal = filtered.reduce(
    (sum, row) => sum + selloutSubtotal(row.items.filter(matchesItem)),
    0,
  );

  // Website pusat: daftar barang & stok di form dibaca dari database cabang terpilih.
  const formStoreId = pickStore && isApiMode() && isOpen ? (stores.find((row) => row.storeName === form.store)?.id ?? "") : "";
  const [branchStock, setBranchStock] = useState<{ id: string; rows: typeof products }>({ id: "", rows: [] });
  useEffect(() => {
    if (!formStoreId) return;
    let active = true;
    fetchJson<{ data?: Record<string, unknown>[] }>("/api/v1/products?limit=500", { headers: { "X-Branch-Store": formStoreId } })
      .then((res) => {
        if (active) setBranchStock({ id: formStoreId, rows: (res.data ?? []).map((row) => mapProductFromApi(row, new Map(), new Map())) });
      })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Gagal memuat barang cabang."); });
    return () => { active = false; };
  }, [formStoreId]);
  const formProducts = !formStoreId ? products : branchStock.id === formStoreId ? branchStock.rows : [];

  /** Stok yang masih bisa ditambahkan ke sellout ini. */
  const availableStock = (productId: string) => {
    const product = formProducts.find((item) => item.id === productId);
    if (!product) return 0;
    const sameProduct = (item: SelloutItem) =>
      item.productId === productId && itemKindOf(item) === "barang";
    const sum = (list: SelloutItem[]) =>
      list.filter(sameProduct).reduce((total, item) => total + item.qty, 0);
    // Saat edit, stok yang sudah dipakai sellout ini masih boleh dipakai lagi.
    const alreadySaved = editingId
      ? sum(records.find((row) => row.id === editingId)?.items ?? [])
      : 0;

    return Math.max(0, product.stok + alreadySaved - sum(items.filter((_, i) => i !== editIndex)));
  };

  /** Asal PO barang yang terjual di satu sellout (semua item barang). */
  const soldLayers = (row: SelloutRecord, shown: SelloutItem[]) =>
    Array.from(new Set(shown.filter((i) => itemKindOf(i) === "barang" && i.productId).map((i) => i.productId)))
      .flatMap((productId) => stockAges.sold.get(saleKey(row.id, productId)) ?? []);

  /** Keterangan singkat stok lama untuk pilihan barang di form. */
  const oldStockNote = (productId: string) => {
    const layers = stockAges.remaining.get(productId) ?? [];
    return isOldStock(oldestDate(layers)) ? ` · STOK LAMA ${summarizeByYear(layers)}` : "";
  };

  const openCreate = () => {
    if (!keepDraft.current) {
      resetForm();
      setEditingId(null);
    }
    keepDraft.current = false;
    setIsOpen(true);
  };

  useEffect(() => {
    if (!form.paymentMethod) return;
    const stillValid = payments.some((p) => p.status === "Aktif" && p.name === form.paymentMethod);
    if (!stillValid) setForm((f) => ({ ...f, paymentMethod: "" }));
  }, [payments, form.paymentMethod]);

  const chooseProduct = (productId: string) => {
    setSelectedProduct(productId);
    setPrice(null);
  };

  const chooseService = (name: string) => {
    setServiceName(name);
    if (services.some((item) => item.name === name)) setPrice(null);
  };

  const chosenProduct = formProducts.find((item) => item.id === selectedProduct);
  const masterPrice = itemTab === "barang"
    ? chosenProduct?.hargaModalToko || chosenProduct?.standarPrice || 0
    : services.find((item) => item.name === serviceName)?.serviceValue || 0;
  const unitPrice = price ?? masterPrice;
  const belowCost = itemTab === "barang" && !!chosenProduct && unitPrice < (chosenProduct.hargaModalToko || 0);

  // Mekanik mengikuti toko pada form.
  const mechanics = mechanicsOf(employees, form.store);
  // Pilihan mekanik hanya untuk Spooring / Spooring Balancing.
  const needsMechanic = isSpooring(serviceName);

  const clearItemInput = () => {
    setEditIndex(null);
    setSelectedProduct("");
    setServiceName("");
    setMechanicId("");
    setQty("1");
    setPrice(null);
    setPayKind(null);
    setTfMethod("");
    setError("");
  };

  /** Muat satu baris kembali ke form input untuk diubah. */
  const editItem = (index: number) => {
    const item = items[index];
    if (!item) return;
    const kind = itemKindOf(item);
    const itemPay = item.paymentKind ?? "debit";
    setEditIndex(index);
    setItemTab(kind);
    setProductCategory("All");
    setItemSplit("Semua");
    setSelectedProduct(kind === "barang" ? item.productId : "");
    setServiceName(kind === "jasa" ? item.name : "");
    setMechanicId(item.mechanicId ?? "");
    setQty(String(item.qty));
    setPrice(item.price);
    setPayKind(itemPay);
    setTfMethod(itemPay === "debit" ? item.paymentMethod ?? "" : "");
    setError("");
  };

  const addQty = Number(qty) || 0;
  const changeQty = (value: string) => setQty(value);

  const addItem = async (kind: ItemKind) => {
    if (adding) return;
    const quantity = Number(qty) || 0;
    if (quantity <= 0) { setError("Qty harus lebih dari 0."); return; }
    if (!editingId && pickStore && !form.store) { setError("Pilih cabang dulu."); return; }
    if (!payKind) { setError("Pilih cara bayar dulu: Transfer atau Cash."); return; }
    const pay = { paymentKind: payKind, paymentMethod: payMethod };
    /** Ganti baris yang sedang diubah, atau tambah baris baru. */
    const putItem = (next: SelloutItem) =>
      setItems((current) => editIndex === null
        ? [...current, next]
        : current.map((item, i) => (i === editIndex ? next : item)));
    if (kind === "barang") {
      const product = formProducts.find((item) => item.id === selectedProduct);
      if (!product) { setError("Pilih barang dari stok/distribusi."); return; }
      const available = availableStock(product.id);
      if (quantity > available) {
        setError(available <= 0
          ? `Stok ${product.namaBarang} habis, tidak bisa dipesan.`
          : `Stok ${product.namaBarang} tidak cukup, sisa ${available}.`);
        return;
      }
      // Harga di bawah modal harus disetujui sebelum barang masuk daftar.
      if (isApiMode()) {
        setAdding(true);
        try {
          const approved = await ensureApproved({
            store_id: stores.find((row) => row.storeName === (!editingId && ownStore ? ownStore : form.store))?.id ?? "",
            sellout_id: editingId ?? "",
            items: [{ name: product.namaBarang, product_id: product.id, price: unitPrice, qty: quantity, item_kind: "barang" }],
          });
          if (!approved) return;
        } catch (err) {
          setError(err instanceof Error ? err.message : "Gagal memeriksa harga.");
          return;
        } finally {
          setAdding(false);
        }
      }
      const line: SelloutItem = { productId: product.id, name: product.namaBarang, qty: quantity, price: unitPrice, kind: "barang", ...pay };
      // Barang sama dengan cara bayar sama digabung; TF dan Cash tetap dipisah.
      const same = (item: SelloutItem) =>
        item.productId === product.id && itemKindOf(item) === "barang" &&
        item.paymentKind === pay.paymentKind && item.paymentMethod === pay.paymentMethod;
      if (editIndex === null && items.some(same)) {
        setItems((current) => current.map((item) => (same(item) ? { ...item, qty: item.qty + quantity, price: unitPrice } : item)));
      } else {
        putItem(line);
      }
      setSelectedProduct("");
    } else {
      const name = serviceName.trim();
      if (!name) { setError("Isi atau pilih nama jasa."); return; }
      const bonus = serviceBonus(services, name);
      // Jasa random tidak memakai nama karyawan.
      const mechanic = isSpooring(name) ? mechanics.find((employee) => employee.id === mechanicId) : undefined;
      if (isSpooring(name) && !mechanic) {
        setError(mechanics.length === 0 ? "Belum ada karyawan dengan role Mekanik di toko ini." : "Pilih mekanik yang mengerjakan jasa ini.");
        return;
      }
      putItem({
        productId: "", name, qty: quantity, price: unitPrice, kind: "jasa", ...pay,
        mechanicId: mechanic?.id, mechanicName: mechanic?.name,
        bonus: mechanic ? bonus * quantity : 0,
      });
    }
    clearItemInput();
  };

  /** Input manual (tanpa item barang), khusus Administrator. */
  const saveManual = () => {
    const existing = editingId ? records.find((row) => row.id === editingId) : undefined;
    if (!form.customer.trim()) {
      setError("Nama wajib diisi.");
      return;
    }
    const paymentKind = paymentKindFor(form.paymentMethod);
    const total = Math.max(0, manualData.total);
    const record: SelloutRecord = {
      ...existing,
      id: existing?.id ?? `SO-${Date.now()}`,
      number: manualData.number.trim() || existing?.number || (isApiMode() ? "" : nextLocalBonNumber(records, "umum")),
      date: displayDate(form.date),
      dateISO: form.date,
      time: existing?.time ?? inputTime(),
      customer: form.customer.trim(),
      description: existing?.description || "Sellout manual",
      car: existing?.car || "-",
      licensePlate: existing?.licensePlate || "-",
      store: form.store,
      items: [],
      discount: manualData.discount,
      total,
      paymentMethod: form.paymentMethod || "Transfer",
      paymentKind,
      debitAmount: paymentKind === "debit" ? total : 0,
      kreditAmount: paymentKind === "kredit" ? total : 0,
      isValidated: true,
      status: existing?.status ?? "Sudah Invoice",
      createdAt: existing?.createdAt ?? new Date().toLocaleDateString("id-ID"),
      history: existing?.history ?? [],
    };
    setRecords(existing ? records.map((row) => (row.id === existing.id ? record : row)) : [record, ...records]);
    hardClose();
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (pickStore && !form.store) {
      setError("Pilih cabang dulu.");
      return;
    }

    if (manual && isAdmin) {
      saveManual();
      return;
    }

    if (!form.customer.trim()) {
      setError("Nama wajib diisi.");
      return;
    }
    if (!form.phone.trim()) {
      setError("Nomor HP wajib diisi.");
      return;
    }
    if (!form.car.trim() || !form.licensePlate.trim()) {
      setError("Merek mobil dan No Polisi wajib diisi.");
      return;
    }
    if (items.length === 0) {
      setError("Tambahkan minimal satu item (jasa/barang).");
      return;
    }

    if (editIndex !== null) {
      setError("Selesaikan dulu perubahan item (Simpan perubahan atau Batal ubah).");
      return;
    }

    const total = selloutSubtotal(items);
    const { debit: debitAmount, kredit: kreditAmount, kind: paymentKind, method } = paymentSummary(items);
    const barangQty = items.filter((item) => itemKindOf(item) === "barang").reduce((sum, item) => sum + item.qty, 0);
    // Validasi harian sederhana: total harus sama dengan debit+kredit.
    if (total !== debitAmount + kreditAmount) {
      setError("Validasi gagal: total harus sama dengan Debit+Kredit.");
      return;
    }

    const existing = editingId ? records.find((row) => row.id === editingId) : undefined;
    if (isClosed(form.date, form.store || branchFilter)) {
      setError("Buku tanggal ini sudah ditutup.");
      return;
    }
    // Mode API: nomor dibuat backend sesuai Jenis Bon (K0001 / 00001).
    // Mode lokal: dibuat di sini sesuai Jenis Bon yang dipilih.
    const number =
      existing?.number ?? (isApiMode() ? "" : nextLocalBonNumber(records, form.selloutKind));
    const record: SelloutRecord = {
      id: existing?.id ?? `SO-${Date.now()}`,
      number,
      selloutKind: form.selloutKind,
      date: displayDate(form.date),
      dateISO: form.date,
      time: existing?.time ?? inputTime(),
      paymentMethod: method,
      paymentKind,
      customer: form.customer.trim(),
      phone: form.phone.trim(),
      description: form.description,
      workDescription: form.workDescription,
      car: form.car.trim(),
      licensePlate: form.licensePlate.trim().toUpperCase(),
      unit: barangQty ? String(barangQty) : "",
      // Sellout baru di cabang selalu atas nama toko cabang itu sendiri.
      store: !existing && ownStore ? ownStore : form.store,
      items,
      total,
      debitAmount,
      kreditAmount,
      isValidated: true,
      status: existing?.status === "Sudah Invoice" ? "Sudah Invoice" : "Siap Invoice",
      mechanicStatus: existing?.mechanicStatus ?? "Menunggu",
      createdAt: existing?.createdAt ?? new Date().toLocaleDateString("id-ID"),
      history: existing?.history ?? [],
    };

    if (isApiMode()) {
      try {
        const approved = await ensureApproved({
          store_id: stores.find((row) => row.storeName === record.store)?.id ?? "",
          sellout_id: existing?.id ?? "",
          items: record.items.map((item) => ({ ...item, product_id: item.productId, item_kind: item.kind })),
        });
        if (!approved) return;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal memeriksa harga.");
        return;
      }
    }

    const next = editingId
      ? records.map((row) => (row.id === editingId ? record : row))
      : [record, ...records];
    setRecords(next);

    // Sebar data sellout ke master (customer & library mobil) supaya siap dipakai ulang.
    // Mode API: backend sudah create/resolve customer+vehicle saat sellout; cukup refresh.
    if (isApiMode()) {
      void useAppStore.getState().refreshFromEvent("customers.created");
      void useAppStore.getState().refreshFromEvent("library-cars.created");
    } else {
      const name = record.customer.trim();
      const phone = (record.phone ?? "").trim();
      if (name) {
        const idx = customers.findIndex((c) => normalizeText(c.name) === normalizeText(name));
        if (idx >= 0) {
          const prev = customers[idx];
          const merged = {
            ...prev,
            name: prev.name || name,
            phone: phone || prev.phone,
            store: record.store || prev.store,
            storeId: prev.storeId,
          };
          if (merged.phone !== prev.phone || merged.store !== prev.store || merged.name !== prev.name) {
            setCustomers((cur) => cur.map((c, i) => (i === idx ? merged : c)));
          }
        } else {
          setCustomers((cur) => [
            {
              id: `CUS-${Date.now()}`,
              store: record.store || undefined,
              name,
              phone,
              email: "",
              address: "",
              city: "",
              type: "Perorangan",
              createdAt: new Date().toLocaleDateString("id-ID"),
              history: ["Dibuat otomatis dari Sellout"],
            },
            ...cur,
          ]);
        }
      }

      const carText = record.car.trim();
      const plate = (record.licensePlate ?? "").trim().toUpperCase();
      if (carText || plate) {
        const { merk, type } = splitCarText(carText);
        // Satu No Polisi = satu mobil di Library Cars. Tanpa plat, cocokkan lewat nama mobil.
        const carIdx = libraryCars.findIndex((c) => {
          if (plate) {
            return normalizeText((c.noPolisi ?? "").replace(/\s+/g, "")) === normalizeText(plate.replace(/\s+/g, ""));
          }
          return !!carText && normalizeText(`${c.merk} ${c.type}`.trim()) === normalizeText(carText);
        });
        if (carIdx >= 0) {
          const prev = libraryCars[carIdx];
          const merged = {
            ...prev,
            merk: prev.merk || merk,
            type: prev.type || type,
            noPolisi: plate || prev.noPolisi,
          };
          if (merged.merk !== prev.merk || merged.type !== prev.type || merged.noPolisi !== prev.noPolisi) {
            setLibraryCars((cur) => cur.map((c, i) => (i === carIdx ? merged : c)));
          }
        } else {
          setLibraryCars((cur) => [
            {
              id: `CAR-${Date.now()}`,
              merk,
              type,
              noPolisi: plate,
              pcd: "",
              cb: "",
              et: "",
              sizeBan: "",
              sizeVelg: "",
              createdAt: new Date().toLocaleDateString("id-ID"),
              history: ["Dibuat otomatis dari Sellout"],
            },
            ...cur,
          ]);
        }
      }
    }

    // Mode API: stok dihitung backend. Menghitung di sini juga akan membuat
    // stok terpotong dua kali.
    if (!isApiMode()) {
      setProducts((current) => {
        const restored = existing ? restoreSelloutStock(current, existing) : current;
        return restored.map((product) => {
          const sold = items.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.qty, 0);
          if (!sold) return product;
          return { ...product, stok: Math.max(0, product.stok - sold) };
        });
      });
    }

    keepDraft.current = false;
    setEditingId(null);
    resetForm();
    setIsOpen(false);

    // Sellout baru diarahkan ke daftar Invoice; invoice dibuat dari tombol Aksi.
    if (!existing && can("invoice", "view")) {
      router.push("/transaction/invoice");
    }
  };

  const handleEdit = (row: SelloutRecord) => {
    if (row.status === "Sudah Invoice" && !isAdmin) {
      window.alert("Sellout yang sudah jadi invoice tidak bisa diedit.");
      return;
    }
    setEditingId(row.id);
    setForm({
      date: row.dateISO || "",
      customer: row.customer,
      phone: row.phone ?? "",
      description: row.description ?? "",
      workDescription: row.workDescription ?? "",
      car: row.car,
      licensePlate: row.licensePlate,
      unit: row.unit ?? "",
      store: row.store,
      paymentMethod: row.paymentMethod ?? "",
      selloutKind:
        row.selloutKind ??
        (!row.number || row.number.startsWith("K") ? "umum" : "others-velg"),
    });
    setItems(row.items.map((item) => ({
      ...item,
      paymentKind: itemPayKind(item, row.paymentKind) ?? "debit",
      paymentMethod: item.paymentMethod ?? row.paymentMethod,
    })));
    setPayKind(null);
    setTfMethod("");
    setEditIndex(null);
    setMechanicId("");
    setSelectedProduct("");
    setQty("1");
    setPrice(null);
    setError("");
    setItemTab("barang");
    setProductCategory("All");
    setServiceName("");
    setManual(isAdmin && row.items.length === 0);
    setManualData({ number: row.number, discount: row.discount ?? 0, total: row.total });
    setIsOpen(true);
  };

  const handleDelete = (id: string) => {
    if (!window.confirm("Hapus data sellout ini?")) return;
    const target = records.find((row) => row.id === id);
    if (target && !isApiMode()) {
      setProducts((current) => restoreSelloutStock(current, target));
    }
    const next = records.filter((row) => row.id !== id);
    setRecords(next);
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">
              Transaction
            </p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Sellout
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Input barang keluar. Setelah disimpan, lanjutkan ke menu Invoice
              untuk membuat invoice-nya.
            </p>
          </div>
          {can("sellout", "input") && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_16px_32px_-16px_var(--primary)]"
            >
              <Plus className="size-4" />
              Buat Sellout
            </button>
          )}
        </header>

        {tabs}

        {isApiMode() && (closingReady ? (
          <TutupBukuBar
            date={filterDate}
            storeId={closingStoreId}
            closing={closings.find((row) => row.date === filterDate)}
            canClose={can("sellout", "input") && filterDate <= todayInputDate()}
            canReopen={division === "admin"}
            loadError={closingError}
            onChanged={reloadClosings}
          />
        ) : (
          <p className="surface p-4 text-sm text-muted-foreground">Pilih satu cabang di filter untuk tutup buku.</p>
        ))}

        <div className="surface flex flex-col gap-1 p-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              Total Sellout {reportDate === todayInputDate() ? "Hari Ini" : displayDate(reportDate)}
            </p>
            <p className="font-display mt-1 text-4xl font-bold tabular-nums sm:text-5xl">
              {rupiah.format(daySellouts.reduce((sum, row) => sum + row.total, 0))}
            </p>
          </div>
          <div className="text-sm text-muted-foreground sm:text-right">
            <p className="font-semibold text-foreground">{daySellouts.length} sellout</p>
            <p>{branchFilter === "All" ? "Semua Cabang" : branchFilter} · {displayDate(reportDate)}</p>
            {reportDate !== todayInputDate() && (
              <button type="button" onClick={() => { setPickedDate(""); setPage(1); }} className="mt-1 font-semibold text-primary underline">
                Kembali ke hari ini
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            OTBC tanggal <span className="font-semibold">{displayDate(reportDate)}</span>
            {" · "}{branchFilter === "All" ? "Semua Cabang" : branchFilter}
          </p>
          <OtbcCards
            sellouts={daySellouts}
            spends={daySpends}
            active={otbc}
            onSelect={(key) => { setOtbc(key); setPage(1); }}
          />
        </div>

        <div className="surface overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-4">
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari customer, nomor, mobil..."
                  className="w-full rounded-xl border border-border bg-background/70 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-primary/50"
                />
              </div>
              <input
                type="date"
                value={filterDate}
                suppressHydrationWarning
                onChange={(event) => {
                  setPickedDate(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50 sm:w-48"
                title="Filter tanggal sellout"
              />
              {showBranchFilter && (
                <select
                  value={branchFilter}
                  onChange={(event) => {
                    setBranchFilter(event.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50 sm:w-48"
                  aria-label="Filter cabang"
                >
                  <option value="All">Semua Cabang</option>
                  {branchOptions.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              )}
              <select
                value={kindFilter}
                onChange={(event) => {
                  setKindFilter(event.target.value as "all" | ItemKind);
                  setCategoryFilter("All");
                  setPage(1);
                }}
                className={filterClass}
                aria-label="Filter jasa atau barang"
              >
                <option value="all">Jasa &amp; Barang</option>
                <option value="barang">Barang saja</option>
                <option value="jasa">Jasa saja</option>
              </select>
              {kindFilter === "barang" && (
                <>
                <select
                  value={categoryFilter}
                  onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); }}
                  className={filterClass}
                  aria-label="Filter kategori barang"
                >
                  <option value="All">Semua Kategori Barang</option>
                  {productCategories.map((name) => (<option key={name} value={name}>{name}</option>))}
                </select>
                <OtherSplitChips category={categoryFilter} value={split} onChange={(value) => { setSplit(value); setPage(1); }} />
                </>
              )}
            </div>
            {otbc !== "B" && (
              <p className="text-xs text-muted-foreground">
                {filtered.length} sellout · total {kindFilter === "all" ? "item" : kindFilter}: <span className="font-semibold">{rupiah.format(filteredItemTotal)}</span>
              </p>
            )}
          </div>

          {otbc === "B" ? (
            <BiayaTable spends={daySpends} />
          ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1200px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Tanggal</th>
                  <th className={thClass}>No. Bon</th>
                  <th className={thClass}>Nama</th>
                  <th className={thClass}>Merek</th>
                  <th className={thClass}>No Polisi</th>
                  <th className={thClass}>No HP</th>
                  <th className={thClass}>Deskripsi</th>
                  <th className={thClass}>Cabang</th>
                  {showBarang && <th className={thClass}>Barang</th>}
                  {showBarang && <th className={thClass}>Tahun Stok (PO)</th>}
                  {showJasa && <th className={thClass}>Jasa</th>}
                  <th className={`${thClass} text-right`}>{showBarang && showJasa ? "Qty" : showBarang ? "Qty Barang" : "Qty Jasa"}</th>
                  {kindFilter === "all" ? (
                    <>
                      <th className={`${thClass} text-right`}>Debit (TF)</th>
                      <th className={`${thClass} text-right`}>Kredit (Cash)</th>
                    </>
                  ) : (
                    <>
                      <th className={`${thClass} text-right`}>{kindFilter === "barang" ? "Total Barang" : "Total Jasa"}</th>
                      <th className={thClass}>Pembayaran</th>
                    </>
                  )}
                  <th className={thClass}>Status</th>
                  <th className={`${thClass} text-center`}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={13 + Number(showBarang) * 2 + Number(showJasa)} className="px-4 py-14 text-center text-sm text-muted-foreground">
                      Belum ada data sellout. Buat sellout pertama untuk mulai.
                    </td>
                  </tr>
                ) : (
                  pagedSellouts.map((row) => {
                    const shown = row.items.filter(matchesItem);
                    const qtyTotal = shown.reduce((n, i) => n + (i.qty || 0), 0);
                    const namesOf = (kind: ItemKind) => {
                      const list = shown.filter((i) => itemKindOf(i) === kind);
                      if (list.length === 0) return "-";
                      return (
                        <div className="space-y-1">
                          {list.map((i, n) => (
                            <p key={`${i.productId}-${n}`} className="flex items-center gap-1.5">
                              {i.mechanicName ? `${i.name} (${i.mechanicName})` : i.name}
                              <PayBadge kind={itemPayKind(i, row.paymentKind)} />
                              {ownerById.get(i.productId) && (
                                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning">{ownerById.get(i.productId)}</span>
                              )}
                            </p>
                          ))}
                        </div>
                      );
                    };
                    return (
                    <tr key={row.id} className="hover:bg-muted/30">
                      <td className={tdClass}>{row.date}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{row.number || "-"}</td>
                      <td className={`${tdClass} font-medium`}>{row.customer}</td>
                      <td className={tdClass}>{row.car}</td>
                      <td className={`${tdClass} font-mono`}>{row.licensePlate}</td>
                      <td className={tdClass}>{row.phone || "-"}</td>
                      <td className={`${tdClass} max-w-[220px] truncate`}>{row.workDescription || row.description || "-"}</td>
                      <td className={tdClass}>{row.store || "-"}</td>
                      {showBarang && <td className={tdClass}>{namesOf("barang")}</td>}
                      {showBarang && <td className={tdClass}><StockAgeBadge layers={soldLayers(row, shown)} /></td>}
                      {showJasa && <td className={tdClass}>{namesOf("jasa")}</td>}
                      <td className={`${tdClass} text-right font-mono`}>{qtyTotal}</td>
                      {kindFilter === "all" ? (
                        <>
                          <td className={`${tdClass} text-right font-mono font-semibold tabular-nums`}>{rupiah.format(debitOf(row))}</td>
                          <td className={`${tdClass} text-right font-mono font-semibold tabular-nums`}>{rupiah.format(kreditOf(row))}</td>
                        </>
                      ) : (
                        <>
                          <td className={`${tdClass} text-right font-mono font-semibold tabular-nums`}>{rupiah.format(selloutSubtotal(shown))}</td>
                          <td className={tdClass}>{Array.from(new Set(shown.map((i) => payLabel(itemPayKind(i, row.paymentKind))))).join(" + ")}</td>
                        </>
                      )}
                      <td className={tdClass}>
                        <span
                          className={`inline-flex items-center rounded-full px-3 py-1.5 text-[11px] font-semibold leading-none ${
                            row.status === "Sudah Invoice"
                              ? "bg-success-soft text-success"
                              : "bg-warning-soft text-warning"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className={`${tdClass} text-center`}>
                        <div className="flex items-center justify-center gap-2">
                          {(isAdmin || (can("sellout", "edit") && row.status !== "Sudah Invoice" && !isClosed(row.dateISO ?? "", row.store))) && (
                            <button
                              type="button"
                              onClick={() => handleEdit(row)}
                              className="rounded-lg border border-border bg-background p-2 text-muted-foreground hover:border-primary/40 hover:text-primary"
                              title="Edit"
                            >
                              <Pencil className="size-4" />
                            </button>
                          )}
                          {(isAdmin || (can("sellout", "delete") && row.status !== "Sudah Invoice" && !isClosed(row.dateISO ?? "", row.store))) && (
                            <button
                              type="button"
                              onClick={() => handleDelete(row.id)}
                              className="rounded-lg bg-red-600 p-2 text-white hover:bg-red-700"
                              title="Hapus"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );})
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
          </>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={handleBackdrop}>
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold">
                  {editingId ? "Edit Sellout" : "Buat Sellout"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {manual ? "Input manual tanpa item barang; stok tidak berubah." : <>Nomor bon berikutnya: <span className="font-mono font-semibold">{editingId ? (records.find((r) => r.id === editingId)?.number || "-") : nextLocalBonNumber(records, form.selloutKind)}</span>. Barang mengurangi stok; jasa tidak.</>}
                </p>
              </div>
              <button
                type="button"
                onClick={hardClose}
                className="text-muted-foreground hover:text-danger"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {isAdmin && !editingId && (
                <label className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm font-semibold">
                  <input type="checkbox" checked={manual} onChange={(e) => { setManual(e.target.checked); setError(""); }} />
                  Input manual (tanpa item barang)
                </label>
              )}

              {manual && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">No. Bon (kosong = otomatis)</span>
                    <input disabled={!!editingId} value={manualData.number} onChange={(e) => setManualData({ ...manualData, number: e.target.value })} className={fieldClass} />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Tanggal</span>
                    <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={fieldClass} />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Store</span>
                    <select required value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value })} className={fieldClass}>
                      <option value="">Pilih cabang dulu</option>
                      {Array.from(new Set([...(pickStore ? branchOptions : formStoreNames), form.store].filter(Boolean))).map((store) => (<option key={store}>{store}</option>))}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Customer</span>
                    <input required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} className={fieldClass} />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Discount</span>
                    <input type="number" min={0} value={manualData.discount} onChange={(e) => setManualData({ ...manualData, discount: Number(e.target.value) })} className={fieldClass} />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Grand Total</span>
                    <input type="number" min={0} required value={manualData.total} onChange={(e) => setManualData({ ...manualData, total: Number(e.target.value) })} className={fieldClass} />
                  </label>
                  <label className="space-y-1.5 text-sm sm:col-span-2">
                    <span className="font-medium">Metode Pembayaran</span>
                    <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} className={fieldClass}>
                      <option value="">Transfer (default)</option>
                      {payments.filter((payment) => payment.status === "Aktif").map((payment) => (<option key={payment.id} value={payment.name}>{payment.name}</option>))}
                    </select>
                  </label>
                </div>
              )}

              {!manual && (<>
              <div className="rounded-2xl border border-border p-4">
              <StepTitle step={1} title="Data customer & kendaraan" hint="Isi data pembeli dan mobilnya." />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Jenis Bon</span>
                  <select value={form.selloutKind} onChange={(e) => setForm({ ...form, selloutKind: e.target.value as SelloutForm["selloutKind"] })} className={fieldClass}>
                    <option value="umum">Umum ({nextLocalBonNumber(records, "umum")})</option>
                    <option value="others-velg">Others Velg ({nextLocalBonNumber(records, "others-velg")})</option>
                  </select>
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Tanggal</span>
                  <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={fieldClass} />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Nama</span>
                  <input required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} className={fieldClass} placeholder="Nama customer" />
                </label>
                <div className="space-y-1.5 text-sm">
                  <span className="font-medium">Merek / Jenis Mobil</span>
                  <CarCombobox
                    required
                    value={form.car}
                    onChange={(car) => setForm((current) => ({ ...current, car }))}
                    className={fieldClass}
                    placeholder="Ketik untuk mencari, mis. Toyota Avanza"
                  />
                </div>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">No Polisi</span>
                  <input required value={form.licensePlate} onChange={(e) => setForm({ ...form, licensePlate: e.target.value })} placeholder="BK 1234 AB" className={`${fieldClass} font-mono uppercase`} />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Nomor HP</span>
                  <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={fieldClass} placeholder="08..." />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Store</span>
                  {pickStore ? (
                    <select required value={form.store} onChange={(e) => { setForm({ ...form, store: e.target.value }); setItems([]); clearItemInput(); }} className={fieldClass}>
                      <option value="">Pilih cabang dulu</option>
                      {/* Data lama bisa memakai toko di luar daftar cabang; tetap ditampilkan. */}
                      {Array.from(new Set([...branchOptions, form.store].filter(Boolean))).map((store) => (<option key={store}>{store}</option>))}
                    </select>
                  ) : (
                    <input
                      readOnly
                      value={editingId ? form.store : ownStore}
                      className={`${fieldClass} cursor-not-allowed text-muted-foreground`}
                      title="Otomatis sesuai cabang"
                    />
                  )}
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Deskripsi / Keterangan Kerja</span>
                  <textarea rows={2} value={form.workDescription} onChange={(e) => setForm({ ...form, workDescription: e.target.value, description: e.target.value })} placeholder="Contoh: ganti ban depan, spooring..." className={`${fieldClass} resize-none`} />
                </label>
              </div>
              </div>

              <div className="rounded-2xl border border-border bg-muted/30 p-4">
                <StepTitle step={2} title={editIndex === null ? "Tambah barang / jasa" : "Ubah item"} hint="Pilih item, isi qty dan harga satuan, pilih cara bayar, lalu tambahkan ke daftar." />
                <div className="mb-3 grid grid-cols-2 gap-2">
                  {(["barang", "jasa"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => { setItemTab(kind); clearItemInput(); }}
                      aria-pressed={itemTab === kind}
                      className={`rounded-xl border px-3 py-2 text-sm font-semibold ${itemTab === kind ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}
                    >
                      {kind === "barang" ? "Kategori Barang" : "Kategori Jasa"}
                    </button>
                  ))}
                </div>

                {itemTab === "barang" ? (
                  <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr]">
                    <select value={productCategory} onChange={(event) => { setProductCategory(event.target.value); setSelectedProduct(""); }} className={fieldClass} aria-label="Kategori barang">
                      <option value="All">Semua</option>
                      {productCategories.map((name) => (<option key={name} value={name}>{name}</option>))}
                    </select>
                    <select value={selectedProduct} onChange={(event) => chooseProduct(event.target.value)} className={fieldClass} aria-label="Barang">
                      <option value="">Pilih barang dari stok/distribusi</option>
                      {formProducts
                        .filter((product) => (productCategory === "All" || product.kategori === productCategory) && matchSplit(itemSplit, productCategory, product.subKategori))
                        .map((product) => {
                          const available = availableStock(product.id);
                          return (
                            <option key={product.id} value={product.id} disabled={available <= 0}>
                              {product.namaBarang} ({available <= 0 ? "stok habis" : `stok ${available}`}){available > 0 ? oldStockNote(product.id) : ""}{product.asalCabang ? ` · Milik ${product.asalCabang}` : ""}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                  <OtherSplitChips category={productCategory} value={itemSplit} onChange={(value) => { setItemSplit(value); setSelectedProduct(""); }} />
                  </>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <input list="daftar-jasa" value={serviceName} onChange={(event) => chooseService(event.target.value)} className={fieldClass} placeholder="Pilih / ketik nama jasa" aria-label="Nama jasa" />
                      <datalist id="daftar-jasa">
                        {services.map((service) => (<option key={service.id} value={service.name} />))}
                      </datalist>
                    </div>
                    <select value={needsMechanic ? mechanicId : ""} onChange={(event) => setMechanicId(event.target.value)} disabled={!needsMechanic} className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-50`} aria-label="Mekanik">
                      <option value="">{needsMechanic ? "Pilih mekanik" : "Tanpa nama karyawan"}</option>
                      {needsMechanic && mechanics.map((employee) => (<option key={employee.id} value={employee.id}>{employee.name}</option>))}
                    </select>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-2 items-end gap-2 sm:grid-cols-[130px_1fr_1fr]">
                  <div>
                    <p className="mb-1 text-[11px] text-muted-foreground">Qty</p>
                    <div className="flex items-stretch overflow-hidden rounded-xl border border-border bg-background/70">
                      <button type="button" className="px-2 hover:bg-muted" onClick={() => changeQty(String(Math.max(1, addQty - 1)))} aria-label="Kurangi qty"><Minus className="size-3.5" /></button>
                      <input type="number" min={1} value={qty} onChange={(event) => changeQty(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} className="w-full min-w-0 bg-transparent py-2.5 text-center text-sm font-semibold outline-none" aria-label="Qty" />
                      <button type="button" className="px-2 hover:bg-muted" onClick={() => changeQty(String(addQty + 1))} aria-label="Tambah qty"><Plus className="size-3.5" /></button>
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] text-muted-foreground">Harga satuan</p>
                    <PriceInput value={unitPrice} onChange={setPrice} label="Harga satuan" />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <p className="mb-1 text-[11px] text-muted-foreground">Total (qty × harga satuan)</p>
                    <p className="rounded-xl bg-muted px-3 py-2.5 text-right font-mono text-sm font-bold tabular-nums">{rupiah.format(unitPrice * addQty)}</p>
                  </div>
                </div>

                <div className="mt-3">
                  <p className="mb-1 text-[11px] text-muted-foreground">Item ini dibayar pakai</p>
                  <div className="grid grid-cols-2 gap-2">
                    {([["debit", "Transfer (TF)"], ["kredit", "Cash (Tunai)"]] as const).map(([kind, label]) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => { setPayKind(kind); setError(""); }}
                        aria-pressed={payKind === kind}
                        className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold ${payKind === kind ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {payKind === "debit" && tfMethods.length > 1 && (
                    <select value={payMethod} onChange={(event) => setTfMethod(event.target.value)} className={`${fieldClass} mt-2`} aria-label="Metode transfer">
                      {tfMethods.map((name) => (<option key={name} value={name}>{name}</option>))}
                    </select>
                  )}
                </div>

                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => addItem(itemTab)} disabled={adding} className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                    {editIndex !== null ? "Simpan perubahan" : itemTab === "barang" ? "+ Tambahkan barang" : "+ Tambahkan jasa"}
                  </button>
                  {editIndex !== null && (
                    <button type="button" onClick={clearItemInput} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Batal ubah</button>
                  )}
                </div>
                {belowCost && (
                  <p className="mt-1 text-xs font-semibold text-danger">
                    Di bawah modal toko, perlu persetujuan Supervisor Penjualan.
                  </p>
                )}

                {itemTab === "barang" && selectedProduct && oldStockNote(selectedProduct) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    Barang ini punya stok dari pemesanan lama:
                    <StockAgeBadge layers={stockAges.remaining.get(selectedProduct) ?? []} />
                  </div>
                )}

              </div>

              <div className="rounded-2xl border border-border p-4">
                <StepTitle step={3} title={`Daftar item (${items.length})`} hint="Cek lagi sebelum disimpan." />
                <div className="space-y-2">
                  {items.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      Belum ada barang atau jasa.
                    </p>
                  ) : (
                    items.map((item, index) => {
                      const product = itemKindOf(item) === "barang" ? (formProducts.find((p) => p.id === item.productId) ?? products.find((p) => p.id === item.productId)) : undefined;
                      const owner = ownerById.get(item.productId);
                      return (
                        <div key={`${item.productId}-${index}`} className={`rounded-xl border bg-background/70 p-3 text-sm ${editIndex === index ? "border-primary" : "border-border"}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-semibold">{item.name}</p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase">{itemKindOf(item)}</span>
                                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">{accountLabel(accountOf(product, item.kind), form.store)}</span>
                                <PayBadge kind={item.paymentKind} />
                                {owner && <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning">{owner}</span>}
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {item.qty} × {rupiah.format(item.price)}
                                {item.mechanicName ? ` · Mekanik ${item.mechanicName}` : ""}
                                {item.bonus ? ` · Bonus ${rupiah.format(item.bonus)}` : ""}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="font-mono text-base font-bold tabular-nums">{rupiah.format(item.qty * item.price)}</p>
                              <div className="mt-2 flex justify-end gap-2">
                                <button type="button" onClick={() => editItem(index)} className="rounded-lg border border-border p-1.5 text-muted-foreground hover:text-primary" aria-label={`Ubah ${item.name}`}>
                                  <Pencil className="size-3.5" />
                                </button>
                                <button type="button" onClick={() => { clearItemInput(); setItems((current) => current.filter((_, i) => i !== index)); }} className="rounded-lg border border-border p-1.5 text-danger" aria-label={`Hapus ${item.name}`}>
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                          {product && item.price < (product.hargaModalToko || 0) && (
                            <p className="mt-1 text-[11px] font-semibold text-danger">Di bawah modal toko, perlu persetujuan Supervisor saat disimpan.</p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {([
                    ["Transfer (TF)", paymentSummary(items).debit, "bg-success-soft text-success"],
                    ["Cash", paymentSummary(items).kredit, "bg-warning-soft text-warning"],
                    ["Total bon", selloutSubtotal(items), "bg-muted text-foreground"],
                  ] as const).map(([label, value, tone]) => (
                    <div key={label} className={`rounded-xl p-3 ${tone}`}>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.1em]">{label}</p>
                      <p className="font-mono text-lg font-bold tabular-nums">{rupiah.format(value)}</p>
                    </div>
                  ))}
                </div>
              </div>
              </>)}

              {error && (
                <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={hardClose}
                  className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
                >
                  <Car className="size-4" />
                  Simpan Sellout
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {priceDialog}
    </AppShell>
  );
}