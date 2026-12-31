"use client";

import { poSub } from "@/lib/po-sub";
import { OtherSplitChips, matchSplit, type OtherSplit } from "@/components/other-split";
import { findBanProduct } from "@/lib/ban-match";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { SO_PREFILL_KEY, type SalesOrderPrefill } from "@/lib/so-to-po";
import { Eye, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useClientReady, useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { rupiah } from "@/lib/dashboard-data";
import {
  applyPurchaseOrderToStock,
  applyReceiptToDistribusi,
  manualUPAfterOrderSave,
  receiptBelongsToOrder,
  receiptFromPurchaseOrder,
  removeReceiptForPurchaseOrder,
  removeReceiptFromDistribusi,
  syncReceiptWithPurchaseOrder,
  upsertFinanceLedger,
  removeFinanceEntriesByRef,
} from "@/lib/integration";
import { parseDisplayDate } from "@/lib/display-date";
import {
  discountedUnitPrice,
  type PurchaseOrderCategory as Category,
  type PurchaseOrderDetail as PurchaseDetail,
} from "@/lib/purchase-data";
import { closeOnBackdrop } from "@/lib/modal";
import { commitBonSequence, formatBonNumber, nextBonSequence } from "@/lib/po-number";
import { useModalDraft } from "@/lib/use-modal-draft";
import { useBranchOptions, useShowBranchFilter, useFormStores } from "@/lib/use-branch-options";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import {
  BILL_BADGE,
  billSummary,
  findSupplier,
  kindOf,
  orderPayments,
  supplierKinds,
  termFor,
  withPayments,
  type BillStatus,
} from "@/lib/supplier-billing";
import { StockOwnerSelect } from "@/components/stock-owner-select";
import { LEGACY_STOCK_OWNERS } from "@/lib/stock-owners";
import { useCategoryAccess } from "@/lib/role-limits";

export interface POColumn {
  key: string;
  label: string;
  banLabel?: string;
  sortedLabel?: string;
  hideForBan?: boolean;
  hideForSorted?: boolean;
  /** Kolom hanya untuk kategori Ban. */
  banOnly?: boolean;
  align?: "left" | "center" | "right";
  value: (row: PurchaseDetail) => string;
}

const money = (value: number) => rupiah.format(value);

const formatNumberInput = (val: string) => {
  const numberString = val.replace(/[^,\d]/g, "").toString();
  const split = numberString.split(",");
  const sisa = split[0].length % 3;
  let rupiah = split[0].substr(0, sisa);
  const ribuan = split[0].substr(sisa).match(/\d{3}/gi);
  if (ribuan) {
    const separator = sisa ? "." : "";
    rupiah += separator + ribuan.join(".");
  }
  return split[1] !== undefined ? rupiah + "," + split[1] : rupiah;
};

/** Format tampilan Rupiah untuk kolom otomatis: dibulatkan dan tetap menampilkan tanda minus. */
const fmt = (value: number) => {
  const rounded = Math.round(value);
  const text = formatNumberInput(String(Math.abs(rounded)));
  return rounded < 0 ? `-${text}` : text;
};

/** ID PO baru. Dipanggil dari handler simpan, bukan saat render. */
const newPurchaseOrderId = (nomorBon: string) => `PO-${nomorBon}-${Date.now()}`;

const PAGE_SIZE = 8;
/** Nilai pilihan untuk barang tersimpan di PO yang tidak ada lagi di Distribusi. */
const SAVED_ITEM = "__saved__";
const PAYMENT_TIPE_OPTIONS = ["Cash", "Transfer"] as const;

const parseFormattedNumber = (val: string) => {
  return Number(val.replace(/\./g, "")) || 0;
};

export const poColumns: POColumn[] = [
  { key: "bulan", label: "Bulan", value: (row) => row.bulan },
  { key: "date", label: "Tanggal Pemesanan", value: (row) => row.date },
  { key: "deliverTo", label: "Deliver To", value: (row) => row.deliverTo },
  { key: "invoiceNumber", label: "Invoice Number", value: (row) => row.invoiceNumber || "-" },
  { key: "kodeBarang", label: "Kode Barang", value: (row) => row.kodeBarang || "-" },
  { key: "supplier", label: "Supplier", value: (row) => row.supplier },
  { key: "merek", label: "Merek", value: (row) => row.merek },
  { key: "type", label: "Type", value: (row) => row.type },
  { key: "ring", label: "Ring", value: (row) => row.ring },
  { key: "wide", label: "Wide", banLabel: "Tapak", value: (row) => row.wide },
  { key: "hole", label: "Hole", banLabel: "Tinggi", value: (row) => row.hole },
  { key: "et", label: "ET", hideForBan: true, hideForSorted: true, value: (row) => row.et },
  { key: "item", label: "Item", value: (row) => row.item },
  { key: "qty", label: "Qty", align: "right", value: (row) => String(row.qty) },
  { key: "standarPrice", label: "Standar Price (Rp) *", banLabel: "Harga Satuan (Rp)", sortedLabel: "Harga Satuan (Rp)", align: "right", value: (row) => money(row.standarPrice) },
  { key: "priceHikeMarker", label: "Kenaikan Harga", align: "center", value: (row) => row.priceHikeMarker || "-" },
  { key: "discount", label: "Discount (%)", align: "right", value: (row) => `${row.discount}%` },
  { key: "discountCase", label: "Discount Case (%)", banOnly: true, hideForSorted: true, align: "right", value: (row) => (row.category === "Ban" && row.discountCase ? `${row.discountCase}%` : "-") },
  { key: "additionalDiscount", label: "Additional Discount (Rp)", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.additionalDiscount) },
  { key: "discTypeCash", label: "Disc Type/Cash (%)", hideForBan: true, hideForSorted: true, align: "center", value: (row) => `${row.discTypeCash}%` },
  { key: "dPrice", label: "D'Price", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.dealerPrice ?? row.totalPrice) },
  { key: "totalDPrice", label: "Total DPrice", banLabel: "Harga Total (Rp)", sortedLabel: "Harga Total (Rp)", align: "right", value: (row) => money(row.totalDPrice ?? row.totalPrice) },
  { key: "rawPrice", label: "Raw Price", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.rawPrice) },
  {
    key: "rawCase",
    label: "Raw Case",
    hideForBan: true,
    hideForSorted: true,
    align: "right",
    value: (row) => money(row.totalPrice - row.totalPrice * ((Number(row.discTypeCash) || 0) / 100)),
  },
  { key: "rawsPriceAfterDiskon", label: "Raws Price After Diskon", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.rawsPriceAfterDiskon ?? row.rawPriceAfterDisc) },
  { key: "sswDisc", label: "SSW Disc", hideForBan: true, hideForSorted: true, align: "right", value: (row) => `${row.sswDisc}%` },
  { key: "shippingFeePercent", label: "Shipping Fee Persen", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.shippingFeePercent || 0) },
  { key: "shippingFee", label: "Shipping Fee", align: "right", value: (row) => money(row.shippingFee) },
  { key: "shipFeePerSet", label: "Ship Fee/pcs", align: "right", value: (row) => money(row.shipFeePerSet) },
  { key: "subTotal", label: "Sub Modal PT", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.subTotal) },
  { key: "modalPerSet", label: "modal/pcs", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.modalPerSet) },
  { key: "up", label: "UP", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.up) },
  { key: "modalToko", label: "Modal Toko", hideForBan: true, hideForSorted: true, align: "right", value: (row) => money(row.modalToko) },
  { key: "paymentTipe", label: "Payment Tipe", value: (row) => row.paymentTipe || "-" },
  { key: "stockOwner", label: "Stock Owner", value: (row) => row.stockOwner || "-" },
  { key: "arrivalDate", label: "Arrival Date", value: (row) => row.arrivalDate || "-" },
  { key: "paymentDate", label: "Payment Date", value: (row) => row.paymentDate || "-" },
  { key: "isSSW", label: "Pengecekan SSW", hideForBan: true, hideForSorted: true, align: "center", value: (row) => (row.isSSW ? "SSW" : "-") },
  { key: "tenorBulan", label: "Tenor (Bulan)", align: "right", value: (row) => (row.tenorBulan ? `${row.tenorBulan} bln` : "-") },
  { key: "dueDate", label: "Tenggat Bayar", value: (row) => toDisplayDate(billSummary(row).due) },
  { key: "paymentStatus", label: "Status Bayar", align: "center", value: (row) => billSummary(row).status },
  { key: "paid", label: "Sudah Dibayar", align: "right", value: (row) => money(billSummary(row).paid) },
  { key: "remaining", label: "Sisa Tagihan", align: "right", value: (row) => money(billSummary(row).remaining) },
  { key: "nomorBon", label: "Nomor Bon", value: (row) => row.nomorBon },
  { key: "invoiceDate", label: "Invoice Date", value: (row) => row.invoiceDate },
  { key: "notes", label: "Notes", value: (row) => row.notes || "-" },
  { key: "status", label: "Status", align: "center", value: (row) => (row.status === "Completed" ? "Selesai" : "Pending") },
];

interface DetailForm {
  category: string;
  selectedProductId: string;
  date: string;
  deliverTo: string;
  invoiceNumber: string;
  kodeBarang: string;
  supplier: string;
  merek: string;
  type: string;
  ring: string;
  wide: string;
  hole: string;
  et: string;
  item: string;
  qty: string;
  standarPrice: string;
  discount: string; 
  discountCase: string;
  discTypeCash: string; 
  sswDisc: string;
  shippingFeePercent: string; 
  paymentTipe: string; 
  stockOwner: string;
  modalToko: string;
  priceHikeMarker: string;
  arrivalDate: string;
  paymentDate: string;
  nomorBon: string;
  invoiceDate: string;
  notes: string;
  status: "Pending" | "Completed";
  isSSW: boolean;
  tenorBulan: string;
  tenorUnit: "bulan" | "minggu";
  subKategori: string;
  salesLineId: string;
}

const emptyForm: DetailForm = {
  subKategori: "",
  salesLineId: "",
  category: "Ban",
  selectedProductId: "",
  date: new Date().toISOString().slice(0, 10),
  deliverTo: "",
  invoiceNumber: "",
  kodeBarang: "",
  supplier: "",
  merek: "",
  type: "",
  ring: "",
  wide: "",
  hole: "",
  et: "",
  item: "Ban",
  qty: "1",
  standarPrice: "0",
  discount: "0",
  discountCase: "",
  discTypeCash: "0",
  sswDisc: "2",
  shippingFeePercent: "0",
  paymentTipe: "",
  stockOwner: "",
  modalToko: "0",
  priceHikeMarker: "-",
  arrivalDate: "",
  paymentDate: "",
  nomorBon: "",
  invoiceDate: "",
  notes: "",
  status: "Pending",
  isSSW: false,
  tenorBulan: "",
  tenorUnit: "bulan",
};

const inputClass = "w-full rounded-xl border border-border bg-background/60 px-3 py-2 text-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20";
const readOnlyClass = `${inputClass} bg-muted cursor-not-allowed`;
const thClass = "whitespace-nowrap border-b border-border px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
const tdClass = "whitespace-nowrap border-b border-border/70 px-3 py-3 text-xs";

const toDisplayDate = (value: string) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
};

const monthOf = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("id-ID", { month: "long" });
};

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode; }) {
  return (
    <label className="space-y-1.5 text-sm">
      <span className="font-medium">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

export default function PurchaseOrdersPage() {
  const { setProducts, products, suppliers, purchaseOrders, setPurchaseOrders: setDetails, receipts, setReceipts, setFinanceStores } = useData();
  const { storeNames, pickStore } = useFormStores();

  const clientReady = useClientReady();

  const details = useMemo(
    () => (clientReady ? purchaseOrders : []),
    [clientReady, purchaseOrders],
  );

  const can = useCan();
  const access = useCategoryAccess();
  const canAdd = (category: string | undefined) => access.canAdd("purchase-order", category);
  const canWrite = (category: string | undefined) => access.canWrite("purchase-order", category);
  const addable = (["Ban", "Others", "Sorted"] as const).filter((category) => canAdd(category));
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const [split, setSplit] = useState<OtherSplit>("Semua");
  const [activeTab, setActiveTab] = useState<Category>("Ban");
  const [query, setQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<PurchaseDetail | null>(null);
  const { form, setForm, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft<DetailForm>(emptyForm);
  const [error, setError] = useState("");

  const update = (key: keyof DetailForm, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const visibleColumns = poColumns.filter((column) => {
    if (activeTab === "Ban" && column.hideForBan) return false;
    if (activeTab === "Sorted" && column.hideForSorted) return false;
    if (activeTab === "Others" && column.banOnly) return false;
    return true;
  });

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return details.filter((row) => {
      if (row.category !== activeTab) return false;
      if (!matchSplit(split, activeTab, poSub(products, row))) return false;
      if (branchFilter !== "All" && row.deliverTo !== branchFilter) return false;
      if (!normalized) return true;
      return [
        row.kodeBarang, row.supplier, row.merek, row.type,
        row.invoiceNumber, row.nomorBon, row.deliverTo, row.item,
      ].some((value) => value.toLowerCase().includes(normalized));
    });
  }, [activeTab, branchFilter, details, products, query, split]);

  const { page: currentPage, rows: pagedRows } = paginateRows(filtered, page, PAGE_SIZE);

  const counts = useMemo(
    () => ({
      Ban: details.filter((row) => row.category === "Ban").length,
      Others: details.filter((row) => row.category === "Others").length,
      Sorted: details.filter((row) => row.category === "Sorted").length,
    }),
    [details],
  );

  const availableProducts = useMemo(() => {
    return products.filter((p) => p.kategoriUtama === form.category);
  }, [products, form.category]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === form.selectedProductId),
    [products, form.selectedProductId],
  );

  /**
   * Isi diskon & tenor dari profil supplier. Hanya dipanggil saat user mengganti
   * supplier / barang, sehingga PO yang diedit tetap memakai nilai tersimpannya.
   */
  const withSupplierTerms = (previous: DetailForm, next: DetailForm): DetailForm => {
    const termOf = (values: DetailForm) =>
      termFor(
        findSupplier(suppliers, values.supplier)?.terms,
        kindOf(values.category, products.find((item) => item.id === values.selectedProductId)?.subKategori || values.subKategori || values.item),
      );
    const term = termOf(next);

    if (term) {
      return {
        ...next,
        discount: String(term.discount),
        discountCase: term.discountCase ? String(term.discountCase) : "",
        discTypeCash: String(term.discTypeCash),
        sswDisc: String(term.sswDisc),
        tenorBulan: term.tenorBulan ? String(term.tenorBulan) : "",
        tenorUnit: term.tenorUnit ?? "bulan",
      };
    }

    // Supplier baru tanpa ketentuan: buang nilai bawaan supplier sebelumnya.
    if (!termOf(previous)) return next;
    const { discount, discountCase, discTypeCash, sswDisc, tenorBulan, tenorUnit } = emptyForm;
    return { ...next, discount, discountCase, discTypeCash, sswDisc, tenorBulan, tenorUnit };
  };

  const handleSelectProduct = (productId: string) => {
    const p = products.find((prod) => prod.id === productId);
    if (!p) return;

    setForm((current) => withSupplierTerms(current, {
      ...current,
      selectedProductId: productId,
      subKategori: "",
      kodeBarang: p.kodeBarang ?? "",
      supplier: p.supplier || current.supplier,
      item: p.namaBarang,
      merek: p.merekBan || p.merekProduk || "",
      type: p.typeBan || p.typeVelg || "",
      ring: p.ring || "",
      wide: p.ukuranTapak || p.wide || "",
      hole: p.ukuranTinggi || p.hole || "",
      et: p.et || "",
      standarPrice: fmt(p.standarPrice || 0),
    }));
  };

  const formKind = kindOf(form.category, selectedProduct?.subKategori || form.subKategori);
  const formTerm = termFor(findSupplier(suppliers, form.supplier)?.terms, formKind);
  // Supplier yang sesuai jenis barang ditaruh paling atas.
  const preferredKinds = formKind ? [formKind] : form.category === "Others" ? ["Velg", "Non Velg"] : [];
  const matchesKind = (supplier: (typeof suppliers)[number]) =>
    supplierKinds(supplier).some((kind) => preferredKinds.includes(kind));
  const supplierGroups = [
    { label: `Supplier ${formKind ?? form.category}`, items: suppliers.filter(matchesKind) },
    { label: "Supplier lainnya", items: suppliers.filter((supplier) => !matchesKind(supplier)) },
  ];

  const qty = Number(form.qty) || 0;
  const standarPrice = parseFormattedNumber(form.standarPrice);

  const discountPercent = Number(form.discount) || 0;
  const discTypePercent = Number(form.discTypeCash) || 0;
  const discountAmount = standarPrice * (discountPercent / 100);
  const additionalDiscount = standarPrice - discountAmount;
  // Others: D'Price = Standar Price - Discount (%) per unit, dibulatkan ke rupiah penuh.
  const dealerPrice = Math.max(Math.round(standarPrice - discountAmount), 0);
  const totalDPrice = dealerPrice * qty;
  // Raw Price = Total DPrice - Disc Type/Cash (%), dibulatkan ke rupiah penuh.
  const rawPrice = Math.round(totalDPrice - totalDPrice * (discTypePercent / 100));
  const rawCase = rawPrice;
  // SSW: Raws Price After Diskon = Raw Price - SSW Disc (%), hanya bila SSW dicentang.
  // PO SSW lama yang barangnya sudah diterima tetap memakai angka lamanya.
  const sswPercent = Math.min(Math.max(Number(form.sswDisc) || 0, 0), 100);
  const savedOrder = editingId ? details.find((row) => row.id === editingId) : undefined;
  const keepOldSsw = Boolean(savedOrder?.received && savedOrder.isSSW && !savedOrder.sswApplied);
  const applySsw = form.category === "Others" && form.isSSW && !keepOldSsw;
  const rawPriceAfterDisc = applySsw ? Math.round(rawPrice * (1 - sswPercent / 100)) : rawPrice;
  const shippingFeePercentAmount = parseFormattedNumber(form.shippingFeePercent);
  // Ban/Sorted: Shipping Fee tidak diisi di form PO (diisi lewat Receipt PO), jadi
  // saat edit PO nilai ongkir yang sudah ada dipertahankan agar tidak tertimpa 0.
  // Others: Shipping Fee = Shipping Fee Persen x Qty (input di form).
  const editingRow = editingId ? details.find((row) => row.id === editingId) : undefined;
  const shippingFee = editingRow && form.category !== "Others"
    ? editingRow.shippingFee
    : shippingFeePercentAmount * qty;
  const shipFeePerSet = qty > 0 ? Math.round(shippingFee / qty) : 0;
  const subModalPT = rawPriceAfterDisc + shippingFee;
  const modalPercent = qty > 0 ? subModalPT / qty : 0;
  const modalToko = parseFormattedNumber(form.modalToko);
  // Others: UP = tambahan harga dari Modal Toko (kebalikan dari minus).
  const up = modalToko - modalPercent;
  const sswDisc = Number(form.sswDisc) || 0;
  const totalPrice = totalDPrice;
  const subTotal = subModalPT;
  const modalPerSet = modalPercent;

  // Untuk Ban/Sorted: standarPrice disimpan sebagai HARGA PER SATUAN (bukan total).
  // Total harga = harga satuan setelah discount x qty. Others pakai model total/persen.
  // Discount Case hanya berlaku untuk Ban, dipotong setelah Discount (%).
  const discountCase = form.category === "Ban"
    ? Math.min(Math.max(Number(form.discountCase) || 0, 0), 100)
    : 0;
  const hargaSatuan = form.category === "Others"
    ? (qty > 0 ? (standarPrice * qty) / qty : 0)
    : discountedUnitPrice(standarPrice, discountPercent, discountCase);
  const totalHargaBan = Math.round(hargaSatuan * qty);

  // Pratinjau tenggat & status bayar di form.
  const previewDue = billSummary({
    ...(editingRow ?? ({ payments: [] } as unknown as PurchaseDetail)),
    date: form.date,
    arrivalDate: form.arrivalDate,
    isSSW: form.category === "Others" && form.isSSW,
    tenorBulan: Math.max(0, Number(form.tenorBulan) || 0),
    tenorUnit: form.category === "Ban" ? form.tenorUnit : "bulan",
    category: form.category as Category,
    qty,
    standarPrice,
    rawPrice: form.category === "Others" ? rawPrice : hargaSatuan,
    rawsPriceAfterDiskon: form.category === "Others" ? rawPriceAfterDisc : hargaSatuan,
    totalDPrice: form.category === "Others" ? totalDPrice : totalHargaBan,
  });
  const previewStatus: BillStatus = form.paymentDate ? "Lunas" : previewDue.status;
  const dueBox = (
    <div className={`rounded-xl border px-3 py-2 text-xs text-muted-foreground ${previewStatus === "Telat Bayar" ? "border-danger/40 bg-danger-soft" : "border-border bg-muted/30"}`}>
      <p><span className="font-medium text-foreground">Tenggat Bayar: </span>{toDisplayDate(previewDue.due)}</p>
      <p className="mt-1"><span className="font-medium text-foreground">Status Bayar: </span><span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${BILL_BADGE[previewStatus]}`}>{previewStatus}</span></p>
      {previewDue.paid > 0 && <p className="mt-1">Sudah dibayar {money(previewDue.paid)}, sisa {money(previewDue.remaining)}</p>}
    </div>
  );

  const openCreate = () => {
    setEditingId(null);
    const startCategory = canAdd(activeTab) ? activeTab : (addable[0] ?? activeTab);
    startCreate({
      ...emptyForm,
      category: startCategory,
      item: startCategory === "Ban" ? "Ban" : startCategory === "Others" ? "Velg" : "Parfum",
      deliverTo: storeNames[0] ?? "",
      selectedProductId: "",
      kodeBarang: "",
    });
    // Nomor Bon dibuat sistem; timpa juga nilai dari draft lama agar tidak kedaluwarsa.
    setForm((current) => ({
      ...current,
      nomorBon: formatBonNumber(nextBonSequence(details)),
      // Draft lama bisa berisi kategori yang tidak boleh ditambahkan role ini.
      ...(canAdd(current.category) ? {} : { category: startCategory, selectedProductId: "", item: startCategory === "Ban" ? "Ban" : startCategory === "Others" ? "Velg" : "Parfum" }),
    }));
    setError("");
    setIsOpen(true);
  };

  // Datang dari tombol "Buat PO" di Sales Order: buka form PO yang sudah terisi.
  useEffect(() => {
    if (!clientReady) return;
    const raw = window.sessionStorage.getItem(SO_PREFILL_KEY);
    if (!raw) return;

    const timer = window.setTimeout(() => {
      window.sessionStorage.removeItem(SO_PREFILL_KEY);

      const so = JSON.parse(raw) as SalesOrderPrefill;
      const product = products.find((p) => p.id === so.productId);
      const isBan = so.category === "Ban";
      const base: DetailForm = {
        ...emptyForm,
        salesLineId: so.salesLineId,
        category: so.category,
        subKategori: product ? "" : so.subKategori,
        // Barang baru: belum ada di Distribusi, terdaftar otomatis saat Receipt selesai.
        selectedProductId: product?.id ?? SAVED_ITEM,
        item: product?.namaBarang ?? so.namaBarang,
        kodeBarang: product?.kodeBarang ?? "",
        merek: product ? product.merekBan || product.merekProduk || "" : so.merek,
        type: product ? product.typeBan || product.typeVelg || "" : so.type,
        ring: product?.ring ?? so.ring ?? "",
        wide: product ? (isBan ? product.ukuranTapak : "") || product.wide || "" : so.wide ?? "",
        hole: product ? (isBan ? product.ukuranTinggi : "") || product.hole || "" : so.hole ?? "",
        et: product ? product.et ?? "" : so.et ?? "",
        standarPrice: fmt(product?.standarPrice || Number(so.price) || 0),
        supplier: so.supplier,
        deliverTo: so.deliverTo,
        invoiceNumber: so.invoiceNumber,
        qty: so.qty,
        date: new Date().toISOString().slice(0, 10),
        nomorBon: formatBonNumber(nextBonSequence(details)),
        notes: `Dari SO ${so.soNumber}${so.sizes ? ` - ${so.sizes}` : ""}`,
      };

      discardDraft();
      setEditingId(null);
      setActiveTab(so.category);
      startEdit(withSupplierTerms(emptyForm, base));
      setError("");
      setIsOpen(true);
    }, 0);

    return () => window.clearTimeout(timer);
    // Hanya sekali setelah data siap; prefill langsung dihapus dari sessionStorage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientReady]);

  /** Mencari barang Distribusi milik PO: id tersimpan, lalu kode barang, lalu nama. */
  const findProductIdFor = (row: PurchaseDetail) => {
    const same = (a?: string, b?: string) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
    const candidates = products.filter((p) => p.kategoriUtama === row.category);
    const code = (row.kodeBarang ?? "").trim();
    const byName = candidates.filter((p) => same(p.namaBarang, row.item));
    if (row.category === "Ban") return findBanProduct(products, row)?.id ?? SAVED_ITEM;

    const match =
      candidates.find((p) => p.id === row.productId) ??
      (code ? candidates.find((p) => same(p.kodeBarang, code)) : undefined) ??
      byName.find((p) => same(p.ring, row.ring) && same(p.supplier, row.supplier)) ??
      byName[0];

    // Barang sudah tidak ada di Distribusi: tampilkan data tersimpan dari PO.
    return match?.id ?? SAVED_ITEM;
  };

  const openEdit = (row: PurchaseDetail) => {
    setEditingId(row.id);
    startEdit({
      ...emptyForm,
      category: row.category,
      subKategori: row.subKategori ?? "",
      salesLineId: row.salesLineId ?? "",
      selectedProductId: findProductIdFor(row),
      date: parseDisplayDate(row.date) || new Date().toISOString().slice(0, 10),
      deliverTo: row.deliverTo,
      invoiceNumber: row.invoiceNumber,
      kodeBarang: row.kodeBarang,
      supplier: row.supplier,
      merek: row.merek,
      type: row.type,
      ring: row.ring,
      wide: row.wide,
      hole: row.hole,
      et: row.et,
      item: row.item,
      qty: String(row.qty),
      standarPrice: fmt(row.standarPrice || row.rawPrice || 0),
      discount: String(row.discount),
      discountCase: row.discountCase ? String(row.discountCase) : "",
      discTypeCash: row.discTypeCash,
      sswDisc: String(row.sswDisc),
      shippingFeePercent: fmt(row.shippingFeePercent || 0),
      // Data lama menyimpan BCA/CV/Banpindo di Payment Tipe; pindahkan ke Stock Owner.
      paymentTipe: (PAYMENT_TIPE_OPTIONS as readonly string[]).includes(row.paymentTipe) ? row.paymentTipe : "",
      stockOwner: row.stockOwner || (LEGACY_STOCK_OWNERS.includes(row.paymentTipe) ? row.paymentTipe : ""),
      modalToko: fmt(row.modalToko || 0),
      priceHikeMarker: row.priceHikeMarker || "-",
      arrivalDate: parseDisplayDate(row.arrivalDate),
      paymentDate: parseDisplayDate(row.paymentDate),
      nomorBon: row.nomorBon,
      invoiceDate: parseDisplayDate(row.invoiceDate),
      notes: row.notes,
      status: row.status === "Completed" ? "Completed" : "Pending",
      isSSW: Boolean(row.isSSW),
      tenorBulan: row.tenorBulan ? String(row.tenorBulan) : "",
      tenorUnit: row.tenorUnit === "minggu" ? "minggu" : "bulan",
    });
    setError("");
    setIsOpen(true);
  };

  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const original = editingId ? details.find((row) => row.id === editingId) : undefined;
    const allowed = original?.category === form.category ? canWrite(form.category) : canAdd(form.category);
    if (!allowed || (original && !canWrite(original.category))) { setError(`Role Anda tidak boleh menyimpan PO kategori ${form.category}.`); return; }

    if (!form.supplier) { setError("Supplier wajib dipilih."); return; }
    if (!form.deliverTo) { setError("Deliver To wajib diisi."); return; }

    // Nomor Bon otomatis: PO baru memakai urutan berikutnya, PO yang diedit tetap memakai nomornya.
    const newSequence = nextBonSequence(details);
    const nomorBon = editingId ? form.nomorBon.trim() : formatBonNumber(newSequence);

    if (!nomorBon) { setError("Nomor Bon tidak valid."); return; }

    if (qty <= 0) { setError("Qty/Stok wajib diisi lebih dari 0."); return; }

    if (!editingId && form.salesLineId && details.some((row) => row.salesLineId === form.salesLineId)) {
      setError("Baris Sales Order ini sudah punya PO.");
      return;
    }

    const number = `PO-${nomorBon}`;
    const finalStatus = form.status === "Completed" || shippingFee > 0 ? "Completed" : "Pending";

    const isSSW = form.category === "Others" && form.isSSW;
    const tenorBulan = Math.max(0, Math.floor(Number(form.tenorBulan) || 0));

    const record: PurchaseDetail = {
      id: editingId ?? newPurchaseOrderId(nomorBon),
      number,
      category: form.category as Category,
      subKategori: form.category === "Ban" ? undefined : form.subKategori || undefined,
      salesLineId: form.salesLineId || undefined,
      splitFrom: original?.splitFrom,
      bulan: monthOf(form.date),
      date: toDisplayDate(form.date),
      deliverTo: form.deliverTo,
      invoiceNumber: form.invoiceNumber.trim(),
      // Status bayar dihitung oleh withPayments() di bawah.
      lunas: "Tidak Lunas",
      supplierId: findSupplier(suppliers, form.supplier)?.id,
      kodeBarang: form.kodeBarang.trim(),
      supplier: form.supplier,
      merek: form.merek,
      type: form.type,
      ring: form.ring,
      wide: form.wide,
      hole: form.hole,
      et: form.et,
      item: form.item || form.category,
      qty, 
      standarPrice,
      discount: discountPercent,
      discountCase,
      productId: form.selectedProductId && form.selectedProductId !== SAVED_ITEM ? form.selectedProductId : undefined,
      additionalDiscount: form.category === "Others" ? additionalDiscount : 0,
      cashbackPercent: 0,
      dealerPrice: form.category === "Others" ? dealerPrice : hargaSatuan,
      totalPrice: form.category === "Others" ? totalPrice : hargaSatuan,
      totalDPrice: form.category === "Others" ? totalDPrice : totalHargaBan,
      priceHikeMarker: (form.priceHikeMarker ?? "").trim() || "-",
      discTypeCash: form.category === "Others" ? `${discTypePercent}` : "0",
      rawCase: form.category === "Others" ? rawCase : hargaSatuan,
      sswDisc,
      sswApplied: applySsw,
      rawPrice: form.category === "Others" ? rawPrice : hargaSatuan,
      rawPriceAfterDisc: form.category === "Others" ? rawPriceAfterDisc : hargaSatuan,
      rawsPriceAfterDiskon: form.category === "Others" ? rawPriceAfterDisc : hargaSatuan,
      shippingFeePercent: shippingFeePercentAmount,
      shippingFee,
      shipFeePerSet,
      subTotal: form.category === "Others" ? subTotal : hargaSatuan,
      modalPerSet: form.category === "Others" ? modalPerSet : hargaSatuan,
      up: form.category === "Others" ? up : 0,
      modalToko: form.category === "Others" ? modalToko : 0,
      arrivalDate: form.arrivalDate ? toDisplayDate(form.arrivalDate) : "-",
      paymentCash: 0,
      stockOwner: form.stockOwner,
      paymentTipe: form.paymentTipe,
      paymentDate: form.paymentDate ? toDisplayDate(form.paymentDate) : "-",
      nomorBon,
      invoiceDate: form.invoiceDate ? toDisplayDate(form.invoiceDate) : toDisplayDate(form.date),
      notes: form.notes,
      status: finalStatus,
      received: finalStatus === "Completed",
      isSSW,
      tenorBulan,
      tenorUnit: form.category === "Ban" ? form.tenorUnit : "bulan",
    };

    // Pembayaran (diinput di Menu Supplier) tidak boleh hilang saat PO diedit.
    const savedRecord = withPayments(record, original ? orderPayments(original) : []);

    const previousOrder = editingId ? details.find((row) => row.id === editingId) : undefined;
    const previousReceived = previousOrder?.received ?? false;
    const existingReceipt = previousOrder
      ? receipts.find((item) => receiptBelongsToOrder(item, previousOrder, details))
      : undefined;
    const baseReceipt = receiptFromPurchaseOrder(savedRecord);
    // UP Manual yang sudah diisi di Receipt PO tidak boleh hilang saat PO diedit.
    const receipt = existingReceipt
      ? { ...baseReceipt, manualUP: manualUPAfterOrderSave(existingReceipt.manualUP, previousOrder, savedRecord) }
      : baseReceipt;

    if (previousReceived && previousOrder && existingReceipt) {
      const linkedPrev = existingReceipt;
      const currentProd = products.find((p) =>
        p.poNumber === previousOrder.number ||
        p.receiptNumber === linkedPrev.number ||
        (previousOrder.productId && p.id === previousOrder.productId) ||
        (p.kodeBarang && previousOrder.kodeBarang && p.kodeBarang === previousOrder.kodeBarang && p.namaBarang?.toLowerCase() === previousOrder.item.trim().toLowerCase())
      );
      const available = currentProd?.stok ?? 0;
      const needsRemove =
        !savedRecord.received ||
        savedRecord.qty !== previousOrder.qty ||
        savedRecord.kodeBarang !== previousOrder.kodeBarang ||
        savedRecord.item !== previousOrder.item ||
        savedRecord.deliverTo !== previousOrder.deliverTo ||
        savedRecord.category !== previousOrder.category ||
        (savedRecord.productId ?? "") !== (previousOrder.productId ?? "");
      if (needsRemove && available < previousOrder.qty) {
        setError(`Stok saat ini (${available}) lebih kecil dari qty PO lama (${previousOrder.qty}). Cek penjualan/mutasi sebelum ubah PO yang sudah diterima.`);
        return;
      }
    }

    setDetails((current) => editingId
      ? current.map((item) => (item.id === editingId ? savedRecord : item))
      : [savedRecord, ...current]);

    if (!editingId) commitBonSequence(newSequence);

    const nextOrders = editingId
      ? details.map((item) => (item.id === editingId ? savedRecord : item))
      : [savedRecord, ...details];

    setReceipts((current) => {
      const synced = syncReceiptWithPurchaseOrder(current, savedRecord, nextOrders, previousOrder);

      return savedRecord.received
        ? synced.map((item) =>
            receiptBelongsToOrder(item, savedRecord, nextOrders) ? { ...item, sentToDistribusi: true } : item,
          )
        : synced;
    });

    setActiveTab(record.category);
    setPage(1);

    // Penerimaan barang/stok & finance diproses saat Selesai (Completed/received).
    // Saat Selesai, produk langsung otomatis masuk ke Menu Distribusi.
    const needsStockReset = Boolean(
      previousReceived && previousOrder && (
        !savedRecord.received ||
        savedRecord.qty !== previousOrder.qty ||
        savedRecord.kodeBarang !== previousOrder.kodeBarang ||
        savedRecord.item !== previousOrder.item ||
        savedRecord.deliverTo !== previousOrder.deliverTo ||
        savedRecord.category !== previousOrder.category ||
        (savedRecord.productId ?? "") !== (previousOrder.productId ?? "")
      )
    );

    if (savedRecord.received) {
      setProducts((current) => {
        let base = current;
        if (previousReceived && previousOrder && needsStockReset) {
          const linkedPrev = existingReceipt ?? receiptFromPurchaseOrder(previousOrder);
          base = removeReceiptFromDistribusi(base, linkedPrev, previousOrder);
          base = applyPurchaseOrderToStock(base, { ...savedRecord, received: false });
        } else if (!previousReceived) {
          base = applyPurchaseOrderToStock(base, { ...savedRecord, received: false });
        }
        return applyReceiptToDistribusi(base, savedRecord, receipt);
      });
    } else if (previousReceived && previousOrder && existingReceipt) {
      // Dibatalkan dari Selesai: lepas efek stok/finance PO ini.
      const linked = existingReceipt;
      setProducts((current) => removeReceiptFromDistribusi(current, linked, previousOrder));
      setFinanceStores((current) => removeFinanceEntriesByRef(current, savedRecord.number, "purchase"));
    }

    setIsOpen(false);
    discardDraft();
  };

  const handleDelete = (id: string) => {
    if (!canWrite(details.find((row) => row.id === id)?.category)) return;
    const target = details.find((row) => row.id === id);
    const linkedReceipt = target?.received
      ? receipts.find((item) => receiptBelongsToOrder(item, target, details))
      : undefined;
    if (target?.received && linkedReceipt) {
      const current = products.find((p) => p.poNumber === target.number || p.receiptNumber === linkedReceipt.number || (p.kodeBarang && p.kodeBarang === target.kodeBarang));
      const available = current?.stok ?? 0;
      if (available < target.qty) {
        window.alert(`Tidak bisa hapus PO ${target.number}: stok saat ini (${available}) lebih kecil dari qty PO (${target.qty}). Kemungkinan sudah terjual.`);
        return;
      }
    }
    if (target?.splitFrom && orderPayments(target).length > 0) {
      window.alert(`PO ${target.number} sudah menyimpan pembayaran. Minta supplier mengembalikan uangnya, lalu hapus pembayarannya di Menu Supplier sebelum membatalkan sisa barang.`);
      return;
    }
    if (!window.confirm("Hapus purchase order ini?")) return;

    if (target?.received && linkedReceipt) {
      setProducts((current) => removeReceiptFromDistribusi(current, linkedReceipt, target));
      setFinanceStores((current) => removeFinanceEntriesByRef(current, target.number, "purchase"));
    }

    if (target) {
      setReceipts((current) => removeReceiptForPurchaseOrder(current, target, details));
    }

    setDetails((current) => current.filter((row) => row.id !== id));
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-1">
            {(["Ban", "Others", "Sorted"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => { setActiveTab(tab); setPage(1); }}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  activeTab === tab ? "bg-accent text-accent-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab} ({counts[tab]})
              </button>
            ))}
          </div>
          <OtherSplitChips category={activeTab} value={split} onChange={(value) => { setSplit(value); setPage(1); }} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(event) => { setQuery(event.target.value); setPage(1); }}
                placeholder="Cari PO..."
                className="h-10 w-56 rounded-xl border border-border bg-card pl-9 pr-3 text-sm outline-none focus:border-accent"
              />
            </div>
            {showBranchFilter && (
              <select
                value={branchFilter}
                onChange={(event) => { setBranchFilter(event.target.value); setPage(1); }}
                className="h-10 rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-accent"
                aria-label="Filter cabang"
              >
                <option value="All">Semua Cabang</option>
                {branchOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}
            {can("purchase-order", "input") && addable.length > 0 && (
              <button type="button" onClick={openCreate} className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground shadow-sm transition hover:opacity-90">
                <Plus className="size-4" /> Create Purchase Order
              </button>
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[3800px] border-collapse">
              <thead>
                <tr className="bg-muted/50">
                  {visibleColumns.map((column) => (
                    <th key={column.key} className={`${thClass} ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""}`}>
                      {activeTab === "Ban"
                        ? (column.banLabel ?? column.label)
                        : activeTab === "Sorted"
                          ? (column.sortedLabel ?? column.label)
                          : column.label}
                    </th>
                  ))}
                  <th className={`${thClass} text-center`}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={visibleColumns.length + 1} className="px-4 py-12 text-center text-sm text-muted-foreground">
                      Belum ada purchase order {activeTab}.
                    </td>
                  </tr>
                ) : (
                  pagedRows.map((row) => (
                    <tr key={row.id} className={`transition ${billSummary(row).status === "Telat Bayar" ? "bg-danger-soft/60 hover:bg-danger-soft" : "hover:bg-muted/30"}`}>
                      {visibleColumns.map((column) => {
                        const value = column.value(row);
                        return (
                          <td key={column.key} className={`${tdClass} ${column.align === "right" ? "text-right font-mono tabular-nums" : column.align === "center" ? "text-center" : ""}`}>
                            {column.key === "invoiceNumber" ? (
                              <span className="font-mono font-semibold">{value}</span>
                            ) : column.key === "merek" ? (
                              <span className="font-semibold">{value}</span>
                            ) : column.key === "status" ? (
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${value === "Selesai" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>{value}</span>
                            ) : column.key === "paymentStatus" ? (
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${BILL_BADGE[value as BillStatus]}`}>{value}</span>
                            ) : column.key === "priceHikeMarker" ? (
                              <span className={value !== "-" ? "font-semibold text-red-600" : "text-muted-foreground"}>{value}</span>
                            ) : (value)}
                          </td>
                        );
                      })}
                      <td className={`${tdClass} text-center`}>
                        <div className="flex items-center justify-center gap-2">
                          {can("purchase-order", "edit") && canWrite(row.category) && (
                            <button type="button" onClick={() => openEdit(row)} className="rounded-lg bg-muted p-2 text-muted-foreground transition hover:text-primary" title="Edit PO">
                              <Pencil className="size-4" />
                            </button>
                          )}
                          <button type="button" onClick={() => setSelected(row)} className="rounded-lg bg-muted p-2 text-muted-foreground transition hover:text-primary" title="Detail">
                            <Eye className="size-4" />
                          </button>
                          {can("purchase-order", "delete") && canWrite(row.category) && (
                            <button type="button" onClick={() => handleDelete(row.id)} className="rounded-lg bg-red-600 p-2 text-white transition hover:bg-red-700" title="Hapus">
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
            preserveDraft();
            setIsOpen(false);
          })}
        >
          <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold">{editingId ? "Edit Purchase Order" : "Create Purchase Order"}</h2>
                <p className="text-xs text-muted-foreground">Pilih barang dari data Distribusi, lalu lengkapi rincian PO.</p>
              </div>
              <button type="button" onClick={() => {
                  discardDraft();
                  setIsOpen(false);
                }} className="text-muted-foreground hover:text-danger">
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              
              {/* HEADER PO */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <Field label="Kategori">
                  <select
                    value={form.category}
                    onChange={(event) => {
                      const category = event.target.value;
                      setForm((current) => withSupplierTerms(current, {
                        ...current,
                        category,
                        selectedProductId: "",
                        subKategori: "",
                        item: category === "Ban" ? "Ban" : category === "Others" ? "Velg" : "Parfum",
                      }));
                    }}
                    className={inputClass}
                  >
                    {(["Ban", "Others", "Sorted"] as const)
                      .filter((category) => canAdd(category) || category === editingRow?.category)
                      .map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                </Field>
                <Field label="Tgl Bon Pemesanan" required>
                  <input type="date" required value={form.date} onChange={(event) => update("date", event.target.value)} className={inputClass} />
                </Field>
                {pickStore && (
<Field label="Deliver To" required>
                  <select required value={form.deliverTo} onChange={(event) => update("deliverTo", event.target.value)} className={inputClass}>
                    <option value="">Pilih lokasi tujuan</option>
                    {storeNames.map((store) => <option key={store} value={store}>{store}</option>)}
                  </select>
                </Field>
)}
                <Field label="Invoice Number">
                  <input value={form.invoiceNumber} onChange={(event) => update("invoiceNumber", event.target.value)} className={inputClass} placeholder="Opsional" />
                </Field>
                <Field label="Status">
                  <select value={form.status} onChange={(event) => update("status", event.target.value as "Pending" | "Completed")} className={inputClass}>
                    <option value="Pending">Pending</option>
                    <option value="Completed">Selesai</option>
                  </select>
                </Field>
                <Field label="Nomor Bon" required>
                  <input value={form.nomorBon} onChange={(event) => update("nomorBon", event.target.value)} className={`${inputClass} font-mono`} placeholder="cth: 001" />
                </Field>
              </div>

              {/* DATA DARI DISTRIBUSI */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-accent/20 bg-accent/5 p-4">
                <div className="sm:col-span-2 lg:col-span-4">
                  <h3 className="text-sm font-semibold text-primary mb-3">Pilih Barang dari Distribusi</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label="Item Terdaftar" required>
                      <select 
                        value={form.selectedProductId} 
                        onChange={(e) => handleSelectProduct(e.target.value)} 
                        className={inputClass}
                      >
                        <option value="">-- Pilih Barang --</option>
                        {form.selectedProductId === SAVED_ITEM && <option value={SAVED_ITEM}>{form.item}</option>}
                        {availableProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.namaBarang}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Kode Barang">
                      <input 
                        value={form.kodeBarang} 
                        onChange={(e) => update("kodeBarang", e.target.value)} 
                        readOnly={Boolean(selectedProduct?.kodeBarang?.trim())}
                        className={selectedProduct?.kodeBarang?.trim() ? readOnlyClass : inputClass}
                        placeholder="Otomatis dari barang terpilih"
                      />
                    </Field>
                    <Field label="Item (Nama Barang)" required>
                      <select 
                        required
                        value={form.selectedProductId} 
                        onChange={(e) => handleSelectProduct(e.target.value)} 
                        className={inputClass}
                      >
                        <option value="">-- Pilih Item --</option>
                        {form.selectedProductId === SAVED_ITEM && <option value={SAVED_ITEM}>{form.item}</option>}
                        {availableProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.namaBarang}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Supplier" required>
                      <select required value={form.supplier} onChange={(event) => {
                        const supplier = event.target.value;
                        setForm((current) => withSupplierTerms(current, { ...current, supplier }));
                      }} className={inputClass}>
                        <option value="">Pilih supplier</option>
                        {supplierGroups.map((group) => group.items.length > 0 && (
                          <optgroup key={group.label} label={group.label}>
                            {group.items.map((supplier) => <option key={supplier.id} value={supplier.name}>{supplier.name}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {form.supplier && formKind && (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {formTerm
                        ? `Diskon & tenor terisi otomatis dari profil ${form.supplier} (${formKind}). Masih bisa diubah untuk PO ini.`
                        : `${form.supplier} belum punya ketentuan ${formKind}. Atur di Menu Supplier agar terisi otomatis.`}
                    </p>
                  )}
                </div>
              </div>

              {/* RINCIAN FORM (BEDA ANTARA VELG DAN BAN/SORTED) */}
              {form.category === "Others" ? (
                /* ================= FORM VELG / OTHERS ================= */
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Qty / Stok" required>
                    <input type="number" min={1} required value={form.qty} onChange={(event) => update("qty", event.target.value)} className={inputClass} />
                  </Field>
                  
                  <Field label="Standar Price (Rp) *">
                    <input value={form.standarPrice} onChange={(event) => update("standarPrice", formatNumberInput(event.target.value))} className={inputClass} placeholder="1.000.000" />
                  </Field>
                  
                  <Field label="Discount (%)" hint="Dari ketentuan supplier">
                    <input readOnly value={form.discount} className={readOnlyClass} placeholder="0" />
                  </Field>

                  <Field label="Additional Discount (Rp)">
                    <input readOnly value={fmt(additionalDiscount)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>
                  
                  <Field label="Disc Type/Cash (%)" hint="Dari ketentuan supplier">
                    <input readOnly value={form.discTypeCash} className={readOnlyClass} placeholder="Contoh: 12" />
                  </Field>
                  
                  <Field label="D'Price">
                    <input readOnly value={fmt(dealerPrice)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>

                  <Field label="Total DPrice">
                    <input readOnly value={fmt(totalDPrice)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>
                  
                  <Field label="Raw Price">
                    <input readOnly value={fmt(rawPrice)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>
                  
                  <Field label="Raws Price After Diskon">
                    <input readOnly value={fmt(rawPriceAfterDisc)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>

                  <Field label="Shipping Fee Persen">
                    <input value={form.shippingFeePercent} onChange={(event) => update("shippingFeePercent", formatNumberInput(event.target.value))} className={inputClass} placeholder="0" />
                  </Field>

                  <Field label="Shipping Fee">
                    <input readOnly value={fmt(shippingFee)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>

                  <Field label="Sub Modal PT">
                    <input readOnly value={fmt(subModalPT)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>

                  <Field label="modal/pcs">
                    <input readOnly value={fmt(modalPercent)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>

                  <Field label="Modal Toko">
                    <input value={form.modalToko} onChange={(event) => update("modalToko", formatNumberInput(event.target.value))} className={inputClass} placeholder="0" />
                  </Field>

                  <Field label="UP (Tambahan dari Modal Toko)">
                    <input readOnly value={fmt(up)} className={readOnlyClass} placeholder="Ketik di sini..." />
                  </Field>

                  <Field label="SSW Disc (%)" hint={applySsw ? `Dipotong ${fmt(rawPrice - rawPriceAfterDisc)} dari Raw Price • dari ketentuan supplier` : "Dipotong hanya bila SSW dicentang • dari ketentuan supplier"}>
                    <input readOnly value={form.sswDisc} className={readOnlyClass} placeholder="0" />
                  </Field>

                  <Field label="Pengecekan SSW">
                    <label className="flex h-[42px] items-center gap-2 rounded-xl border border-border bg-background/60 px-3 text-sm">
                      <input type="checkbox" checked={form.isSSW} onChange={(event) => setForm((c) => ({ ...c, isSSW: event.target.checked }))} />
                      <span>{form.isSSW ? "SSW (rumus Arrival Date)" : "Bukan SSW"}</span>
                    </label>
                  </Field>

                  <Field label="Tenor Bayar (Bulan)" hint={form.isSSW ? "SSW: tenggat = Arrival Date + tenor (bulan) • dari ketentuan supplier" : "Non-SSW: tenggat = Tanggal Bon + tenor (bulan) • dari ketentuan supplier"}>
                    <input readOnly value={form.tenorBulan} className={readOnlyClass} placeholder="cth: 3" />
                  </Field>
                  
                  <Field label="Payment Tipe">
                    <select value={form.paymentTipe} onChange={(event) => update("paymentTipe", event.target.value)} className={inputClass}>
                      <option value="">Pilih Payment Tipe</option>
                      {PAYMENT_TIPE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </Field>

                  <StockOwnerSelect store={form.deliverTo || storeNames[0] || ""} value={form.stockOwner} onChange={(value) => update("stockOwner", value)} className={inputClass} />

                  
                  <Field label="Arrival Date">
                    <input type="date" value={form.arrivalDate} onChange={(event) => update("arrivalDate", event.target.value)} className={inputClass} />
                  </Field>

                  {dueBox}

                  <Field label="Invoice Date">
                    <input type="date" value={form.invoiceDate} onChange={(event) => update("invoiceDate", event.target.value)} className={inputClass} />
                  </Field>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <Field label="Notes">
                      <textarea rows={2} value={form.notes} onChange={(event) => update("notes", event.target.value)} className={inputClass} />
                    </Field>
                  </div>
                </div>
              ) : (
                /* ================= FORM BAN / SORTED (SEDERHANA) ================= */
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Qty / Stok" required>
                    <input type="number" min={1} required value={form.qty} onChange={(event) => update("qty", event.target.value)} className={inputClass} />
                  </Field>
                  
                  <Field label="Harga Satuan (Rp)">
                    <input value={form.standarPrice} onChange={(event) => update("standarPrice", formatNumberInput(event.target.value))} className={inputClass} placeholder="1.000.000" />
                  </Field>

                  <Field label="Discount (%)" hint="Dari ketentuan supplier. Total otomatis dipotong.">
                    <input readOnly value={form.discount} className={readOnlyClass} placeholder="0" />
                  </Field>

                  {form.category === "Ban" && (
                    <Field label="Discount Case (%)" hint="Dari ketentuan supplier. Dipotong lagi setelah Discount (%).">
                      <input readOnly value={form.discountCase} className={readOnlyClass} placeholder="0" />
                    </Field>
                  )}

                  <Field label="Harga Total (Otomatis)">
                    <input readOnly value={fmt(totalHargaBan)} className={`${readOnlyClass} font-semibold text-primary`} placeholder="Ketik di sini..." />
                  </Field>

                  <p className="rounded-xl border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
                    Shipping Fee bersifat opsional. Jika ada biaya kirim, isi lewat Receipt PO saat barang sampai.
                  </p>

                  <Field label="Payment Tipe">
                    <select value={form.paymentTipe} onChange={(event) => update("paymentTipe", event.target.value)} className={inputClass}>
                      <option value="">Pilih Payment Tipe</option>
                      {PAYMENT_TIPE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </Field>

                  <StockOwnerSelect store={form.deliverTo || storeNames[0] || ""} value={form.stockOwner} onChange={(value) => update("stockOwner", value)} className={inputClass} />


                  <Field label="Arrival Date (Opsional)">
                    <input type="date" value={form.arrivalDate} onChange={(event) => update("arrivalDate", event.target.value)} className={inputClass} />
                  </Field>

                  <Field label={form.category === "Ban" ? "Tenor Bayar" : "Tenor Bayar (Bulan)"} hint={`Dari ketentuan supplier • Tenggat = Tanggal Bon + tenor (${form.category === "Ban" && form.tenorUnit === "minggu" ? "minggu" : "bulan"})`}>
                    <div className="flex gap-2">
                      <input readOnly value={form.tenorBulan} className={readOnlyClass} placeholder={form.category === "Ban" ? "cth: 2" : "cth: 1"} />
                      {form.category === "Ban" && (
                        <select disabled value={form.tenorUnit} className={`${readOnlyClass} w-32`}>
                          <option value="bulan">Bulan</option>
                          <option value="minggu">Minggu</option>
                        </select>
                      )}
                    </div>
                  </Field>

                  {dueBox}

                  <div className="sm:col-span-2 lg:col-span-4">
                    <Field label="Notes">
                      <textarea rows={2} value={form.notes} onChange={(event) => update("notes", event.target.value)} className={inputClass} />
                    </Field>
                  </div>
                </div>
              )}

              {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => {
                    discardDraft();
                    setIsOpen(false);
                  }} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold">Batal</button>
                <button type="submit" className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground">{editingId ? "Simpan Perubahan" : "Simpan Purchase Order"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DETAIL */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onMouseDown={closeOnBackdrop(() => setSelected(null))}
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold">Detail Purchase Order</h2>
                <p className="text-xs text-muted-foreground">{selected.invoiceNumber || "-"} - {selected.deliverTo}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="text-muted-foreground hover:text-danger">
                <X className="size-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {poColumns.filter((column) => !column.banOnly || selected.category === "Ban").map((column) => (
                <div key={column.key} className="rounded-xl border border-border bg-background/50 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {selected.category === "Ban"
                      ? (column.banLabel ?? column.label)
                      : selected.category === "Sorted"
                        ? (column.sortedLabel ?? column.label)
                        : column.label}
                  </p>
                  <p className="mt-1 text-sm font-medium">{column.value(selected)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}