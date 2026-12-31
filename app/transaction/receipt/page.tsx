"use client";

import { splitOrder } from "@/lib/po-split";
import { commitBonSequence, formatBonNumber, nextBonSequence } from "@/lib/po-number";
import { poSub } from "@/lib/po-sub";
import { OtherSplitChips, matchSplit, type OtherSplit } from "@/components/other-split";
import { findBanProduct } from "@/lib/ban-match";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Eye, Pencil, Plus, Printer, ReceiptText, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { rupiah } from "@/lib/dashboard-data";
import {
  applyPurchaseOrderToStock,
  applyReceiptToDistribusi,
  findOrderForReceipt,
  formatUP,
  purchaseOrderUP,
  receiptBelongsToOrder,
  removeReceiptFromDistribusi,
  upsertFinanceLedger,
  removeFinanceEntriesByRef,
  receiptFromPurchaseOrder,
} from "@/lib/integration";
import { parseDisplayDate } from "@/lib/display-date";
import { todayInputDate } from "@/lib/transaction-data";
import type { ReceiptPORecord } from "@/lib/warehouse-data";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { BILL_BADGE, billSummary, orderPayments, withPayments } from "@/lib/supplier-billing";
import { poColumns } from "@/app/purchase-orders/page";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { useCategoryAccess } from "@/lib/role-limits";
import { SalesBonChecklist, bonLines, useSalesBon, type BonPick } from "@/components/sales-ongkir";

const PAGE_SIZE = 8;

const thClass =
  "whitespace-nowrap px-4 py-3.5 text-left text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase";
const tdClass = "whitespace-nowrap px-4 py-3.5 text-sm";
const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-ring/30";

type ReceiptForm = {
  number: string;
  poId: string;
  poNumber: string;
  /** Kosong = datang semua. */
  receivedQty: string;
  bonOngkir?: string;
  bonPicks?: Record<string, BonPick>;
  supplier: string;
  address: string;
  date: string;
  status: "Pending" | "Completed";
  shippingFee: string;
  shippingFeePercent: string;
  manualUP: string;
  notes: string;
};

const emptyForm: ReceiptForm = {
  number: "",
  poId: "",
  poNumber: "",
  receivedQty: "",
  supplier: "",
  address: "",
  date: "",
  status: "Pending",
  shippingFee: "",
  shippingFeePercent: "",
  manualUP: "",
  notes: "",
};

const formatNumberInput = (val: string) => {
  const numberString = val.replace(/[^,\d]/g, "").toString();
  const split = numberString.split(",");
  const sisa = split[0].length % 3;
  let out = split[0].substr(0, sisa);
  const ribuan = split[0].substr(sisa).match(/\d{3}/gi);
  if (ribuan) {
    const separator = sisa ? "." : "";
    out += separator + ribuan.join(".");
  }
  return split[1] !== undefined ? out + "," + split[1] : out;
};
const parseFormattedNumber = (val: string) => Number(val.replace(/\./g, "")) || 0;
const toInputDate = (value: string) => parseDisplayDate(value) || todayInputDate();

/** UP Manual awal form: nilai tersimpan, bila kosong ikut UP dari Purchase Order. */
function initialManualUP(saved: string | undefined, order: PurchaseOrderDetail | undefined): string {
  if (parseFormattedNumber(saved ?? "") > 0) return saved ?? "";

  return formatUP(purchaseOrderUP(order));
}
const money = (v: number) => rupiah.format(v);

/** ID receipt baru. Dipanggil dari handler simpan, bukan saat render. */
const newReceiptId = () => `RCP-${Date.now()}`;

const newSplitId = (nomorBon: string) => `PO-${nomorBon}-${Date.now()}`;

const PENDING_NOTE = "Belum sampek / Pending";
const DONE_NOTE = "Barang sudah sampai";

/**
 * Notes/Keterangan otomatis mengikuti status receipt. Catatan yang diketik
 * manual oleh user tidak ditimpa; hanya teks otomatis yang diganti.
 */
function autoNote(status: "Pending" | "Completed", current: string | undefined): string {
  const text = (current ?? "").trim();

  if (status === "Completed") {
    return !text || text === PENDING_NOTE ? DONE_NOTE : text;
  }

  return !text || text === DONE_NOTE ? PENDING_NOTE : text;
}

/**
 * Modal Toko milik PO yang dipakai sebagai dasar rumus UP. Nilai yang sama
 * dengan Modal/Set dianggap hasil isi otomatis sebelumnya (bukan input manual),
 * jadi dasarnya 0 agar UP tidak berubah jadi 0 saat receipt diedit ulang.
 * Nilai lama yang tersimpan sebagai (Modal/Set + UP Manual) juga dinormalisasi
 * agar UP Manual tidak terhitung dua kali.
 */
function baseModalTokoOf(po: PurchaseOrderDetail): number {
  const modalToko = po.modalToko || 0;

  if (modalToko <= 0) return 0;

  const modalPerSet = po.modalPerSet || 0;
  const manualUP = parseFormattedNumber(String(po.manualUP ?? "0"));

  // Legacy: simpan lama = modal/pcs + UP manual, sehingga manual ikut terhitung dua kali.
  if (manualUP > 0 && Math.round(modalToko) === Math.round(modalPerSet + manualUP)) {
    return 0;
  }

  return Math.round(modalToko) === Math.round(modalPerSet) ? 0 : modalToko;
}

/**
 * Total ongkir receipt. Others: otomatis = Shipping Fee Persen x Qty (tanpa input
 * manual). Ban/Sorted: tetap memakai Shipping Fee Total yang diinput user.
 */
function shippingTotalFor(
  order: PurchaseOrderDetail | undefined,
  shippingFee: string,
  shippingFeePercent: string,
): number {
  if (!order) return 0;

  if (order.category === "Others") {
    return Math.round(parseFormattedNumber(shippingFeePercent) * (order.qty || 0));
  }

  return parseFormattedNumber(shippingFee);
}

/** Nilai awal field Shipping Fee Persen (per set) untuk form; kosong bila belum ada ongkir. */
function percentInputOf(order: PurchaseOrderDetail | undefined, shippingTotal: number): string {
  if (!order || order.category !== "Others") return "";

  const perSet = order.shippingFeePercent || (order.qty > 0 ? Math.round(shippingTotal / order.qty) : 0);

  return perSet > 0 ? formatNumberInput(String(Math.round(perSet))) : "";
}

function recalcPurchaseOrder(po: PurchaseOrderDetail, shippingTotal: number) {
  const qty = po.qty || 0;
  const rawsPriceAfterDiskon = po.category === "Others"
    ? po.rawsPriceAfterDiskon ?? po.rawPriceAfterDisc ?? po.rawPrice ?? 0
    : po.rawPrice || po.standarPrice || 0;
  const shipFeePerSet = qty > 0 ? Math.round(shippingTotal / qty) : 0;

  let subModalPT: number;
  let modalPercent: number;

  if (po.category === "Others") {
    // Others: rawsPriceAfterDiskon adalah total, perlu dibagi qty untuk per satuan.
    subModalPT = rawsPriceAfterDiskon + shippingTotal;
    modalPercent = qty > 0 ? subModalPT / qty : 0;
  } else {
    // Ban/Sorted: rawsPriceAfterDiskon sudah per satuan, shipFeePerSet juga per satuan.
    subModalPT = rawsPriceAfterDiskon + shipFeePerSet;
    modalPercent = subModalPT;
  }

  // Rumus UP tetap: Modal/Set - Modal Toko dasar (milik PO). Bila PO belum punya
  // Modal Toko (atau nilainya hasil isi otomatis sebelumnya), dasarnya 0 sehingga
  // UP = Modal/Set, lalu Modal Toko otomatis terisi dengan nilai UP tersebut.
  const baseModalToko = baseModalTokoOf(po);
  const up = modalPercent - baseModalToko;
  const modalToko = baseModalToko > 0 ? baseModalToko : up;
  const subTotal = subModalPT;
  const modalPerSet = modalPercent;
  return {
    rawsPriceAfterDiskon,
    shippingFee: shippingTotal,
    shipFeePerSet,
    subTotal,
    modalPerSet,
    modalToko,
    up,
  };
}

export default function ReceiptPurchaseOrderPage() {
  const { products, purchaseOrders, setPurchaseOrders, receipts, setReceipts, setProducts, setFinanceStores, suppliers } = useData();
  const can = useCan();
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();
  const access = useCategoryAccess();
  const canAdd = (category: string | undefined) => access.canAdd("receipt", category);
  const canWrite = (category: string | undefined) => access.canWrite("receipt", category);
  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ReceiptPORecord | null>(null);
  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState("All");
  const [split, setSplit] = useState<OtherSplit>("Semua");
  const [categoryFilter, setCategoryFilter] = useState<"Semua" | "Ban" | "Others" | "Sorted">("Semua");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { form, setForm, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft(emptyForm);

  const fullOrder = useMemo(
    () => purchaseOrders.find((e) => e.id === form.poId),
    [purchaseOrders, form.poId],
  );
  // Barang datang sebagian membuat PO baru untuk sisanya, jadi perlu izin input PO dan Receipt.
  const canSplit = !!fullOrder && !fullOrder.received && fullOrder.qty > 1 &&
    can("purchase-order", "input") && access.canAdd("purchase-order", fullOrder.category) && can("receipt", "input");
  const arrivedQty = Number(form.receivedQty) || 0;
  const isPartial = canSplit && arrivedQty > 0 && arrivedQty < fullOrder.qty &&
    (form.status === "Completed" || shippingTotalFor(fullOrder, form.shippingFee, form.shippingFeePercent) > 0);
  // Semua hitungan di form memakai jumlah yang datang.
  const selectedOrder = useMemo(
    () => (fullOrder && isPartial ? splitOrder(fullOrder, arrivedQty, { id: "", nomorBon: "" }).received : fullOrder),
    [fullOrder, isPartial, arrivedQty],
  );
  // Khusus PO dari Sales Order: semua PO satu bon yang belum diterima.
  const salesBon = useSalesBon(fullOrder?.salesLineId);
  const bonOrders = salesBon && fullOrder && !fullOrder.received
    ? purchaseOrders.filter((order) => !order.received && !!order.salesLineId && salesBon.lineIds.includes(order.salesLineId))
    : [];
  const bonOngkir = parseFormattedNumber(form.bonOngkir ?? "");
  const bon = bonOrders.length > 0 ? bonLines(bonOrders, form.bonPicks ?? {}, bonOngkir) : undefined;
  const receiptOf = (order: PurchaseOrderDetail) => receipts.find((item) => receiptBelongsToOrder(item, order, purchaseOrders));
  const upOf = (order: PurchaseOrderDetail) =>
    form.bonPicks?.[order.id]?.up ??
    (order.id === form.poId ? form.manualUP ?? "" : initialManualUP(receiptOf(order)?.manualUP ?? order.manualUP, order));
  const canPartial = (order: PurchaseOrderDetail) =>
    order.qty > 1 && can("purchase-order", "input") && access.canAdd("purchase-order", order.category) && can("receipt", "input");
  const viewingOrder = useMemo(
    () => (viewing ? findOrderForReceipt(purchaseOrders, viewing) : undefined),
    [purchaseOrders, viewing],
  );
  const derived = useMemo(() => {
    if (!selectedOrder) return null;
    const shippingTotal = shippingTotalFor(selectedOrder, form.shippingFee, form.shippingFeePercent);
    const r = recalcPurchaseOrder(selectedOrder, shippingTotal);
    const manualUP = parseFormattedNumber(String(form.manualUP ?? "0"));
    return {
      ...r,
      // Harga jual final = modal/pcs (hasil rumus) + UP manual (sekali saja).
      modalTokoWithManual: r.modalPerSet + manualUP,
    };
  }, [selectedOrder, form.shippingFee, form.shippingFeePercent, form.manualUP]);

  const isOthersOrder = selectedOrder?.category === "Others";
  const shippingTotalView = shippingTotalFor(selectedOrder, form.shippingFee, form.shippingFeePercent);

  const filteredReceipts = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return receipts.filter((receipt) => {
      const order = findOrderForReceipt(purchaseOrders, receipt);
      if (categoryFilter !== "Semua" && order?.category !== categoryFilter) return false;
      if (!matchSplit(split, categoryFilter, poSub(products, order))) return false;
      if (branchFilter !== "All" && order?.deliverTo !== branchFilter) return false;
      if (!keyword) return true;
      return [
        receipt.number,
        receipt.poNumber,
        receipt.supplier,
        receipt.address,
        order?.category ?? "",
        order?.item ?? "",
        order?.kodeBarang ?? "",
      ].some((value) => String(value).toLowerCase().includes(keyword));
    });
  }, [receipts, purchaseOrders, categoryFilter, branchFilter, search, split, products]);

  const visiblePoColumns = useMemo(() => {
    return poColumns.filter((column) => {
      if (categoryFilter === "Ban" && column.hideForBan) return false;
      if (categoryFilter === "Sorted" && column.hideForSorted) return false;
      if (categoryFilter === "Others" && column.banOnly) return false;
      // Status bayar sudah punya kolom sendiri di tabel ini.
      if (column.key === "paymentStatus") return false;
      if (categoryFilter === "Semua") {
        // Saat "Semua", sembunyikan kolom yang khusus Others saja agar tabel tidak terlalu lebar;
        // detail lengkap tetap bisa dilihat per kategori via filter.
        if (column.hideForBan && column.hideForSorted) return false;
      }
      return true;
    });
  }, [categoryFilter, split]);

  const { page: currentPage, rows: pagedReceipts } = paginateRows(filteredReceipts, page, PAGE_SIZE);

  const openCreate = () => {
    setEditingId(null);
    startCreate({ ...emptyForm, date: todayInputDate() });
    setError("");
    setIsOpen(true);
  };

  const handlePoChange = (poId: string) => {
    const order = purchaseOrders.find((e) => e.id === poId);
    const poNumber = order?.number ?? "";
    const shippingTotal = Number(order?.shippingFee) || 0;
    const isSelesai = shippingTotal > 0;
    setForm((c) => ({
      ...c,
      poId,
      poNumber,
      receivedQty: "",
      bonOngkir: "",
      bonPicks: {},
      supplier: order?.supplier ?? c.supplier,
      address: order?.deliverTo ?? c.address,
      number: c.number || (poNumber ? `RCP-${poNumber.replace("PO-", "")}` : ""),
      status: isSelesai ? "Completed" : "Pending",
      shippingFee: isSelesai ? formatNumberInput(String(shippingTotal)) : "",
      shippingFeePercent: percentInputOf(order, shippingTotal),
      manualUP: initialManualUP(order?.manualUP, order),
      date: parseDisplayDate(order?.arrivalDate) || c.date,
      notes: autoNote(isSelesai ? "Completed" : "Pending", c.notes),
    }));
  };

  const openEdit = (receipt: ReceiptPORecord) => {
    const order = findOrderForReceipt(purchaseOrders, receipt);
    setEditingId(receipt.id);
    startEdit({
      number: receipt.number,
      poId: order?.id ?? "",
      poNumber: receipt.poNumber,
      receivedQty: "",
      bonOngkir: "",
      bonPicks: {},
      supplier: receipt.supplier,
      address: receipt.address,
      date: parseDisplayDate(order?.arrivalDate) || toInputDate(receipt.date),
      status: receipt.status,
      shippingFee: formatNumberInput(String(receipt.shippingFee ?? order?.shippingFee ?? 0)),
      shippingFeePercent: percentInputOf(order, receipt.shippingFee ?? order?.shippingFee ?? 0),
      manualUP: initialManualUP(receipt.manualUP ?? order?.manualUP, order),
      notes: autoNote(receipt.status, receipt.notes),
    });
    setError("");
    setIsOpen(true);
  };

  const handleDelete = (receipt: ReceiptPORecord) => {
    const order = findOrderForReceipt(purchaseOrders, receipt);
    if (!canWrite(order?.category)) return;
    if (order?.received && order.category) {
      const current = products.find((p) => p.poNumber === order.number || p.receiptNumber === receipt.number || (p.kodeBarang && p.kodeBarang === order.kodeBarang));
      const available = current?.stok ?? 0;
      if (available < order.qty) {
        window.alert(`Tidak bisa hapus Receipt/PO ${order.number}: stok saat ini (${available}) lebih kecil dari qty (${order.qty}). Kemungkinan sudah terjual.`);
        return;
      }
    }
    if (order?.splitFrom && orderPayments(order).length > 0) {
      window.alert(`${order.number} sudah menyimpan pembayaran. Minta supplier mengembalikan uangnya, lalu hapus pembayarannya di Menu Supplier sebelum membatalkan sisa barang.`);
      return;
    }
    if (!window.confirm(`Hapus Receipt PO ${receipt.number}?`)) return;
    setReceipts((current) => current.filter((item) => item.id !== receipt.id));
    if (order) {
      setPurchaseOrders((current) => current.filter((item) => item.id !== order.id));
      if (order.received) setFinanceStores((current) => removeFinanceEntriesByRef(current, order.number, "purchase"));
    }
    if (receipt.status === "Completed") {
      setProducts((current) => removeReceiptFromDistribusi(current, receipt, order));
    }
  };

  const saveOne = (found: PurchaseOrderDetail, form: ReceiptForm, editingId: string | null, freeShipping = false, newId = "") => {
    const arrivedQty = Number(form.receivedQty) || 0;
    const canSplit = !found.received && found.qty > 1 &&
      can("purchase-order", "input") && access.canAdd("purchase-order", found.category) && can("receipt", "input");
    const isPartial = canSplit && arrivedQty > 0 && arrivedQty < found.qty &&
      (form.status === "Completed" || shippingTotalFor(found, form.shippingFee, form.shippingFeePercent) > 0);
    let order: PurchaseOrderDetail = found;
    if (!(editingId ? canWrite(order.category) : canAdd(order.category))) { setError(`Role Anda tidak boleh menyimpan Receipt PO kategori ${order.category}.`); return undefined; }

    const existingReceipt = receipts.find((item) => receiptBelongsToOrder(item, order, purchaseOrders));

    if (!editingId && existingReceipt) {
      setError(`Receipt untuk PO ${form.poNumber} sudah ada. Silakan edit receipt tersebut.`);

      return undefined;
    }

    if (canSplit && form.receivedQty && (arrivedQty < 1 || arrivedQty > order.qty)) {
      setError(`Jumlah yang datang harus 1 sampai ${order.qty}. Kalau belum ada yang datang, biarkan Pending.`);
      return undefined;
    }
    // Datang sebagian: PO ini jadi sebesar yang datang, sisanya PO baru.
    let rest: PurchaseOrderDetail | undefined;
    if (isPartial) {
      const sequence = nextBonSequence(purchaseOrders);
      const nomorBon = formatBonNumber(sequence);
      const parts = splitOrder(order, arrivedQty, { id: newSplitId(nomorBon), nomorBon });
      commitBonSequence(sequence);
      order = parts.received;
      rest = parts.rest;
    }

    const shippingTotal = shippingTotalFor(order, form.shippingFee, form.shippingFeePercent);
    const finalStatus = shippingTotal > 0 ? "Completed" : form.status;
    if (finalStatus === "Completed" && order.received && !editingId) {
      setError("PO ini sudah selesai diterima.");
      return undefined;
    }
    if (finalStatus === "Completed" && shippingTotal <= 0 && order.category === "Others" && !freeShipping) {
      setError("Shipping Fee Persen wajib diisi untuk status Selesai.");
      return undefined;
    }

    const finalNotes = rest
      ? `${autoNote(finalStatus, form.notes)}. Datang ${order.qty} dari ${order.qty + rest.qty}, sisa di ${rest.number}`
      : autoNote(finalStatus, form.notes);
    const shipFeePerSet = order.qty > 0 ? Math.round(shippingTotal / order.qty) : 0;

    // Siapkan update PO (ongkir/modal/UP/dates) - bisa diisi walau Pending, final saat Completed
    const r = recalcPurchaseOrder(order, shippingTotal);
    const manualUP = parseFormattedNumber(String(form.manualUP ?? "0"));

    const receivedOrder: PurchaseOrderDetail = {
      ...order,
      ...r,
      // Harga jual final = modal/pcs (hasil rumus) + UP manual (sekali saja).
      modalToko: r.modalPerSet + manualUP,
      ...(order.category === "Others"
        ? { shippingFeePercent: parseFormattedNumber(form.shippingFeePercent) }
        : {}),
      arrivalDate: new Date(form.date).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }),
      status: finalStatus === "Completed" ? "Completed" : "Pending",
      received: finalStatus === "Completed" ? true : editingId ? false : order.received,
      notes: finalNotes,
    };

    // Status bayar hanya berubah lewat pembayaran di Menu Supplier.
    const updatedOrder = withPayments(receivedOrder, orderPayments(order));

    const previousReceipt = editingId ? receipts.find((item) => item.id === editingId) : undefined;

    const receipt: ReceiptPORecord = {
      id: editingId ?? (newId || newReceiptId()),
      number: form.number,
      poNumber: order.number,
      poId: order.id,
      supplier: form.supplier || order.supplier,
      address: form.address || order.deliverTo,
      date: new Date(form.date).toLocaleDateString("id-ID"),
      status: finalStatus,
      shippingFee: shippingTotal || undefined,
      manualUP: form.manualUP || undefined,
      notes: finalNotes,
      sentToDistribusi: finalStatus === "Completed",
    };

    setReceipts((c) => editingId ? c.map((item) => (item.id === editingId ? receipt : item)) : [receipt, ...c]);

    if (finalStatus === "Completed" && !order.received) {
      // Selesai: update PO, tambah stok, lalu otomatis masukkan ke Menu Distribusi.
      setPurchaseOrders((c) => c.map((e) => (e.id === order.id ? updatedOrder : e)));
      setProducts((c) => {
        const withStock = applyPurchaseOrderToStock(c, { ...updatedOrder, received: false });
        return applyReceiptToDistribusi(withStock, updatedOrder, receipt);
      });
    } else {
      // Pending/draft penerimaan: simpan update ongkir/modal ke PO tanpa proses stok/finance
      setPurchaseOrders((c) => c.map((e) => (e.id === order.id ? updatedOrder : e)));

      if (finalStatus === "Completed") {
        // Sudah received: sinkron harga/ongkir saja; pastikan finance ledger ada (idempotent by ref).
        setProducts((c) => applyReceiptToDistribusi(c, updatedOrder, receipt));
      }

      if (finalStatus !== "Completed" && editingId && previousReceipt?.status === "Completed" && order.received) {
        // Rollback: batalkan efek penerimaan (stok + finance).
        setProducts((current) => removeReceiptFromDistribusi(current, previousReceipt!, updatedOrder));
        setFinanceStores((c) => removeFinanceEntriesByRef(c, updatedOrder.number, "purchase"));
      }
    }

    if (rest) {
      const restOrder = rest;
      setPurchaseOrders((c) => [restOrder, ...c]);
      setReceipts((c) => [receiptFromPurchaseOrder(restOrder), ...c]);
    }

    if (finalStatus === "Completed" && !previousReceipt?.sentToDistribusi) {
      setNotice(`${receipt.number} otomatis masuk ke Menu Distribusi.${rest ? ` Sisa ${rest.qty} menunggu di ${rest.number}.` : ""}`);
    }

    return { number: receipt.number, rest };
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    const found = purchaseOrders.find((e) => e.id === form.poId);
    if (!found) { setError("Pilih PO terlebih dahulu."); return; }

    if (!bon) {
      if (!saveOne(found, form, editingId)) return;
    } else {
      const picked = bon.lines.filter((line) => line.on);
      if (picked.length === 0) { setError("Centang minimal satu barang yang datang."); return; }
      if (picked.some((line) => line.ship) && bonOngkir <= 0) { setError("Isi ongkir, atau matikan \"Kena ongkir\" untuk barang tanpa ongkir."); return; }
      // Periksa semua dulu supaya tidak ada yang tersimpan setengah jalan.
      for (const { order, qty } of picked) {
        const allowed = receiptOf(order) ? canWrite(order.category) : canAdd(order.category);
        if (!allowed) { setError(`Role Anda tidak boleh menyimpan Receipt PO kategori ${order.category}.`); return; }
        if (qty < 1 || qty > order.qty) { setError(`Qty datang ${order.number} harus 1 sampai ${order.qty}.`); return; }
      }
      const done: string[] = [];
      picked.forEach(({ order, qty, share }, index) => {
        const existing = receiptOf(order);
        const selected = order.id === form.poId;
        const saved = saveOne(order, {
          ...form,
          poId: order.id,
          poNumber: order.number,
          number: existing?.number ?? (selected ? form.number : `RCP-${order.number.replace("PO-", "")}`),
          supplier: selected ? form.supplier : order.supplier,
          address: selected ? form.address : order.deliverTo,
          receivedQty: qty < order.qty ? String(qty) : "",
          status: "Completed",
          shippingFee: share ? String(share) : "",
          shippingFeePercent: share ? String(Math.round(share / qty)) : "",
          manualUP: upOf(order),
          notes: selected ? form.notes : existing?.notes ?? "",
        }, existing?.id ?? null, share === 0, `${newReceiptId()}-${index}`);
        if (saved) done.push(saved.rest ? `${saved.number} (sisa di ${saved.rest.number})` : saved.number);
      });
      setNotice(`${done.join(", ")} masuk ke Menu Distribusi.`);
    }

    setIsOpen(false);
    discardDraft();
  };

  // Lebar modal Edit/Create menyesuaikan panjang angka agar nilai besar tidak saling menabrak.
  const rawsPriceText = selectedOrder
    ? money((selectedOrder.rawsPriceAfterDiskon ?? selectedOrder.rawPriceAfterDisc ?? selectedOrder.rawPrice) || 0)
    : "";
  const longestValue = derived && selectedOrder
    ? Math.max(
        rawsPriceText.length,
        money(shippingTotalView).length,
        money(derived.shipFeePerSet).length,
        money(derived.subTotal).length,
        money(derived.modalPerSet).length,
        money(derived.up).length,
        money(derived.modalToko).length,
        form.shippingFeePercent.length,
        form.shippingFee.length,
      )
    : 0;
  const modalMaxWidth = `min(95vw, ${Math.max(42, Math.round(4 * (longestValue * 0.6 + 2.5) + 4))}rem)`;

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-primary uppercase">Transaction</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Receipt Purchase Order</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Catat penerimaan PO. Status <b>Pending</b> = barang belum sampai (ongkir/UP bisa diisi nanti). Status <b>Selesai</b> = barang diterima, ongkir final, stok & finance ter-update realtime.
            </p>
          </div>
          {can("receipt", "input") && (["Ban", "Others", "Sorted"] as const).some((category) => canAdd(category)) && (
            <button type="button" onClick={openCreate} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5">
              <Plus className="size-4" />
              Create Receipt PO
            </button>
          )}
        </header>

        <div className="surface flex flex-wrap items-center gap-3 p-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Cari nomor receipt, PO, supplier, atau barang..."
              className="w-full rounded-xl border border-border bg-background/70 py-2.5 pr-3 pl-9 text-sm outline-none focus:border-primary/50"
            />
          </div>
          {showBranchFilter && (
            <select
              value={branchFilter}
              onChange={(event) => {
                setBranchFilter(event.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50"
              aria-label="Filter cabang"
            >
              <option value="All">Semua Cabang</option>
              {branchOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}
          <div className="flex items-center gap-1 rounded-xl border border-border bg-background/70 p-1">
            {(["Semua", "Ban", "Others", "Sorted"] as const).map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => {
                  setCategoryFilter(category);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${categoryFilter === category ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {category}
              </button>
            ))}
          </div>
          <OtherSplitChips category={categoryFilter} value={split} onChange={(value) => { setSplit(value); setPage(1); }} />
        </div>

        {notice && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-primary-soft px-4 py-3 text-xs font-medium text-accent-foreground">
            <span>{notice}</span>
            <div className="flex items-center gap-3">
              <Link href="/distribusi" className="font-semibold text-primary underline underline-offset-2">
                Lihat di Menu Distribusi
              </Link>
              <button type="button" onClick={() => setNotice("")} className="rounded-lg p-1 hover:bg-black/5">
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[4200px] text-left">
              <thead className="border-b border-border bg-muted/60">
                <tr>
                  <th className={thClass}>Number Receipt</th>
                  <th className={thClass}>Number PO</th>
                  <th className={thClass}>Status Bayar (PO)</th>
                  <th className={thClass}>Keterangan</th>
                  {visiblePoColumns.map((column) => (
                    <th
                      key={`header-${column.key}`}
                      className={`${thClass} ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""}`}
                    >
                      {categoryFilter === "Ban"
                        ? (column.banLabel ?? column.label)
                        : categoryFilter === "Sorted"
                          ? (column.sortedLabel ?? column.label)
                          : column.label}
                    </th>
                  ))}
                  <th className={`${thClass} text-center`}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {pagedReceipts.map((receipt) => {
                  const linkedOrder = findOrderForReceipt(purchaseOrders, receipt);
                  const payStatus = linkedOrder ? billSummary(linkedOrder).status : "Belum Lunas";
                  const isPaid = payStatus === "Lunas";
                  const isLate = payStatus === "Telat Bayar";
                  const arrived = receipt.status === "Completed";
                  // Lunas & barang sudah sampai => hijau. Lunas tapi belum sampai => tanpa warna. Telat => merah.
                  const rowTint = isPaid && arrived ? "bg-emerald-50/70 hover:bg-emerald-50" : isLate ? "bg-danger-soft/60 hover:bg-danger-soft" : "hover:bg-muted/40";
                  return (
                    <tr key={receipt.id} className={`transition-colors ${rowTint}`}>
                      <td className={tdClass}>
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 items-center justify-center rounded-xl bg-primary-soft text-primary">
                            <ReceiptText className="size-4" />
                          </span>
                          <span className="font-mono font-semibold">{receipt.number}</span>
                        </div>
                      </td>
                      <td className={`${tdClass} font-mono text-muted-foreground`}>{receipt.poNumber}</td>
                      <td className={`${tdClass} text-center`}>
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${isPaid && arrived ? "bg-emerald-100 text-emerald-700" : isPaid ? "bg-muted text-muted-foreground" : BILL_BADGE[payStatus]}`}>
                          {isPaid && !arrived ? "Lunas (Belum Sampai)" : payStatus}
                        </span>
                      </td>
                      <td className={`${tdClass} max-w-64 truncate text-muted-foreground`}>
                        {autoNote(receipt.status, receipt.notes)}
                      </td>
                      {visiblePoColumns.map((column) => {
                        const value = linkedOrder ? column.value(linkedOrder) : "-";
                        return (
                          <td
                            key={`cell-${column.key}`}
                            className={`${tdClass} ${column.align === "right" ? "text-right font-mono tabular-nums" : column.align === "center" ? "text-center" : ""}`}
                          >
                            {column.key === "status" ? (
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${value === "Selesai" || value === "Completed" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>
                                {value}
                              </span>
                            ) : column.key === "priceHikeMarker" ? (
                              <span className={value !== "-" ? "font-semibold text-red-600" : "text-muted-foreground"}>{value}</span>
                            ) : (
                              value
                            )}
                          </td>
                        );
                      })}
                      <td className={`${tdClass} text-center`}>
                        <div className="flex justify-center gap-2">
                          <button type="button" className="rounded-lg bg-primary p-2 text-primary-foreground hover:bg-primary/90" title="Print receipt">
                            <Printer className="size-4" />
                          </button>
                          <button type="button" onClick={() => setViewing(receipt)} className="rounded-lg bg-muted p-2 text-muted-foreground hover:text-foreground" title="View receipt">
                            <Eye className="size-4" />
                          </button>
                          {can("receipt", "edit") && canWrite(linkedOrder?.category) && (
                            <button type="button" onClick={() => openEdit(receipt)} className="rounded-lg bg-muted p-2 text-muted-foreground hover:text-primary" title="Edit receipt">
                              <Pencil className="size-4" />
                            </button>
                          )}
                          {can("receipt", "delete") && canWrite(linkedOrder?.category) && (
                            <button type="button" onClick={() => handleDelete(receipt)} className="rounded-lg bg-muted p-2 text-muted-foreground hover:text-danger" title="Hapus receipt">
                              <Trash2 className="size-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredReceipts.length} onPageChange={setPage} />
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
          <div
            style={{ maxWidth: modalMaxWidth }}
            className="max-h-[90vh] w-full overflow-y-auto rounded-2xl p-6 transition-[max-width] duration-300 liquid-glass"
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">{editingId ? "Edit Receipt PO" : "Create Receipt PO"}</h2>
              <button type="button" onClick={() => {
                  discardDraft();
                  setIsOpen(false);
                }} className="text-muted-foreground hover:text-danger">
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Number Receipt</span>
                  <input required value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} className={fieldClass} placeholder="RCP-2604" />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Number PO</span>
                  <select required value={form.poId} onChange={(e) => handlePoChange(e.target.value)} className={fieldClass}>
                    <option value="">Pilih nomor PO</option>
                    {purchaseOrders.filter((order) => canAdd(order.category) || (!!editingId && order.id === form.poId)).map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.number} — {order.supplier} ({order.received ? "Selesai" : order.status})
                      </option>
                    ))}
                  </select>
                </label>
                {!bon && (
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Status</span>
                  <select value={form.status} onChange={(e) => {
                      const status = e.target.value as "Pending" | "Completed";
                      setForm({ ...form, status, notes: autoNote(status, form.notes) });
                    }} className={fieldClass}>
                    <option value="Pending">Pending (barang belum sampai)</option>
                    <option value="Completed">Selesai (barang diterima)</option>
                  </select>
                </label>
                )}
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Tanggal Terima / Arrival</span>
                  <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={fieldClass} />
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Supplier</span>
                  <select required value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} className={fieldClass}>
                    <option value="">Pilih supplier</option>
                    {form.supplier && !suppliers.some((item) => item.name === form.supplier) && (
                      <option value={form.supplier}>{form.supplier}</option>
                    )}
                    {suppliers.map((item) => (
                      <option key={item.id} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm sm:col-span-2">
                  <span className="font-medium">Alamat / Deliver To</span>
                  <textarea required rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={fieldClass} />
                </label>
              </div>

              {bon && (
                <SalesBonChecklist
                  title={salesBon?.number ?? ""}
                  ongkir={form.bonOngkir ?? ""}
                  perPcs={bon.perPcs}
                  pcs={bon.pcs}
                  inputClass={fieldClass}
                  canPartial={(id) => bonOrders.some((order) => order.id === id && canPartial(order))}
                  onOngkir={(value) => setForm({ ...form, bonOngkir: formatNumberInput(value) })}
                  onPick={(id, patch) => setForm({
                    ...form,
                    bonPicks: { ...form.bonPicks, [id]: { ...form.bonPicks?.[id], ...patch, ...(patch.up === undefined ? {} : { up: formatNumberInput(patch.up) }) } },
                  })}
                  lines={bon.lines.map(({ order, pick, on, ship, qty, share }) => {
                    const part = qty > 0 && qty < order.qty ? splitOrder(order, qty, { id: "", nomorBon: "" }).received : order;
                    return {
                      id: order.id,
                      name: order.item,
                      number: order.number,
                      max: order.qty,
                      qty: pick.qty ?? "",
                      on,
                      ship,
                      share,
                      up: upOf(order),
                      modal: recalcPurchaseOrder(part, share).modalPerSet,
                    };
                  })}
                />
              )}

              {selectedOrder && !bon && (
                <div className="rounded-xl border border-border/70 bg-background/40 p-4 space-y-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data PO (realtime)</p>
                  <div className="grid grid-cols-2 gap-2 break-all text-sm sm:grid-cols-4 [&>div]:min-w-0">
                    <div><span className="text-muted-foreground">Item</span><div className="font-medium">{selectedOrder.item}</div></div>
                    <div><span className="text-muted-foreground">Kategori</span><div className="font-medium">{selectedOrder.category}</div></div>
                    <div><span className="text-muted-foreground">Qty</span><div className="font-medium">{selectedOrder.qty}</div></div>
                    <div>
                      <span className="text-muted-foreground">Raws Price After Diskon</span>
                      <div className="font-medium">{rawsPriceText}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Shipping Fee Persen</span>
                      <div className="font-medium">{money(isOthersOrder ? parseFormattedNumber(form.shippingFeePercent) : selectedOrder.shippingFeePercent || 0)}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Shipping Fee PO</span>
                      <div className="font-medium">{money(isOthersOrder ? shippingTotalView : selectedOrder.shippingFee || 0)}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>label]:min-w-0">
                    {canSplit && (
                      <label className="space-y-1.5 text-sm sm:col-span-2">
                        <span className="font-medium">Jumlah yang datang (dipesan {fullOrder.qty})</span>
                        <input
                          inputMode="numeric"
                          value={form.receivedQty}
                          onChange={(e) => setForm({ ...form, receivedQty: e.target.value.replace(/\D/g, "") })}
                          className={fieldClass}
                          placeholder={`Kosongkan kalau datang semua (${fullOrder.qty})`}
                        />
                        <span className="text-[11px] text-muted-foreground">
                          {isPartial
                            ? `Masuk stok ${arrivedQty}. Sisa ${fullOrder.qty - arrivedQty} jadi PO baru yang menunggu.`
                            : "Kalau datang sebagian, isi jumlahnya. Sisanya otomatis jadi PO baru."}
                        </span>
                      </label>
                    )}
                    {isOthersOrder ? (
                      <>
                        <label className="space-y-1.5 text-sm">
                          <span className="font-medium">Shipping Fee Persen</span>
                          <input
                            value={form.shippingFeePercent}
                            onChange={(e) => {
                              const shippingFeePercent = formatNumberInput(e.target.value);
                              const isSelesai = parseFormattedNumber(shippingFeePercent) > 0;
                              setForm({
                                ...form,
                                shippingFeePercent,
                                status: isSelesai ? "Completed" : "Pending",
                                notes: autoNote(isSelesai ? "Completed" : "Pending", form.notes),
                              });
                            }}
                            className={fieldClass}
                            placeholder="isi saat barang sampai/ongkir final"
                          />
                          <span className="text-[11px] text-muted-foreground">Diisi manual oleh user (nilai per set).</span>
                        </label>
                        <label className="space-y-1.5 text-sm">
                          <span className="font-medium">Shipping Fee Total / Ongkir (Rp)</span>
                          <div className={`${fieldClass} cursor-not-allowed break-all bg-muted/50 text-muted-foreground`}>
                            {money(shippingTotalView)}
                          </div>
                          <span className="text-[11px] text-muted-foreground">Otomatis = Shipping Fee Persen × Qty ({selectedOrder.qty}).</span>
                        </label>
                      </>
                    ) : (
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Shipping Fee Total / Ongkir (Rp) <span className="font-normal text-muted-foreground">(opsional)</span></span>
                      <input
                        value={form.shippingFee}
                        onChange={(e) => {
                          const shippingFee = formatNumberInput(e.target.value);
                          setForm({
                            ...form,
                            shippingFee,
                          });
                        }}
                        className={fieldClass}
                        placeholder="Kosongkan bila tidak ada ongkir"
                      />
                      <span className="text-[11px] text-muted-foreground">Opsional untuk Ban/Sorted. Ongkir dihitung per set (Qty {selectedOrder.qty}).</span>
                    </label>
                    )}
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">Harga Jual (Rp)</span>
                      <div className={`${fieldClass} cursor-not-allowed break-all bg-muted/50 text-muted-foreground`}>
                        {money(derived?.modalTokoWithManual ?? 0)}
                      </div>
                      <span className="text-[11px] text-muted-foreground">Otomatis = Modal/pcs ({money(derived?.modalPerSet ?? 0)}) + UP Manual ({money(parseFormattedNumber(String(form.manualUP ?? "0")))}).</span>
                    </label>
                    <label className="space-y-1.5 text-sm">
                      <span className="font-medium">UP Manual (Rp)</span>
                      <input
                        value={form.manualUP}
                        onChange={(e) => {
                          const manualUP = formatNumberInput(e.target.value);
                          setForm({ ...form, manualUP });
                        }}
                        className={fieldClass}
                        placeholder="cth: 10.000"
                      />
                      <span className="text-[11px] text-muted-foreground">{isOthersOrder ? "Otomatis dari UP (Tambahan dari Modal Toko) di PO. Bisa diubah bila perlu." : "Tambahan UP yang ditetapkan ke Harga Jual"}</span>
                    </label>
                    {(() => {
                      const bill = billSummary(selectedOrder);
                      return (
                        <div className={`rounded-xl border px-3 py-3 text-sm sm:col-span-2 ${bill.status === "Telat Bayar" ? "border-danger/40 bg-danger-soft" : "border-border bg-background/70"}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">Pembayaran ke {selectedOrder.supplier}</span>
                            <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${BILL_BADGE[bill.status]}`}>{bill.status}</span>
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                            <div><span className="text-muted-foreground">Tagihan</span><div className="font-semibold">{money(bill.total)}</div></div>
                            <div><span className="text-muted-foreground">Dibayar</span><div className="font-semibold">{money(bill.paid)}</div></div>
                            <div><span className="text-muted-foreground">Sisa</span><div className="font-semibold">{money(bill.remaining)}</div></div>
                            <div><span className="text-muted-foreground">Tenggat</span><div className="font-semibold">{bill.due ? new Date(`${bill.due}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "-"}</div></div>
                          </div>
                          <p className="mt-2 text-[11px] text-muted-foreground">Bayar cicil atau lunas lewat profil supplier di Menu Supplier.</p>
                        </div>
                      );
                    })()}
                  </div>
                  {derived && (
                    <div className="grid grid-cols-2 gap-2 break-all text-sm sm:grid-cols-4 rounded-lg bg-muted/40 p-3 [&>div]:min-w-0">
                      <div><span className="text-muted-foreground text-xs">Ship Fee/pcs</span><div className="font-semibold">{money(derived.shipFeePerSet)}</div></div>
                      <div><span className="text-muted-foreground text-xs">Sub Modal PT</span><div className="font-semibold">{money(derived.subTotal)}</div></div>
                      <div><span className="text-muted-foreground text-xs">modal/pcs</span><div className="font-semibold">{money(derived.modalPerSet)}</div></div>
                      <div><span className="text-muted-foreground text-xs">UP</span><div className="font-semibold text-primary">{money(derived.up)}</div></div>
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">Shipping Fee kosong = <b>Pending</b>. Shipping Fee terisi = <b>Selesai</b> dan produk otomatis masuk ke <b>Menu Distribusi</b>.</p>
                </div>
              )}

              {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => {
                    discardDraft();
                    setIsOpen(false);
                  }} className="rounded-xl border border-border px-4 py-2.5 text-sm font-medium hover:bg-muted">
                  Batal
                </button>
                <button type="submit" className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
                  {editingId ? "Simpan Perubahan" : "Simpan Receipt"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onMouseDown={closeOnBackdrop(() => setViewing(null))}
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 liquid-glass">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold">Detail Receipt PO</h2>
                <p className="text-xs text-muted-foreground">{viewing.number} - {viewing.poNumber}</p>
              </div>
              <button type="button" onClick={() => setViewing(null)} className="text-muted-foreground hover:text-danger">
                <X className="size-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Number Receipt", viewing.number],
                ["Number PO", viewing.poNumber],
                ["Supplier", viewing.supplier],
                ["Alamat", viewing.address],
                ["Tanggal", viewing.date],
                ["Status", viewing.status === "Completed" ? "Selesai" : "Pending"],
                ["Status Bayar (PO)", viewingOrder ? billSummary(viewingOrder).status : "-"],
                ["Shipping Fee", viewing.shippingFee != null ? money(viewing.shippingFee) : "-"],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl border border-border bg-background/50 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{String(label)}</p>
                  <p className="mt-1 break-words text-sm font-medium">{String(value)}</p>
                </div>
              ))}
              <div className="rounded-xl border border-border bg-background/50 px-3 py-2 sm:col-span-2 lg:col-span-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Notes</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm font-medium">{viewing.notes || "-"}</p>
              </div>
            </div>
            {viewingOrder && (
              <>
                <p className="mt-5 mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Data Purchase Order</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {poColumns.filter((column) => !column.banOnly || viewingOrder.category === "Ban").map((column) => (
                    <div key={column.key} className="rounded-xl border border-border bg-background/50 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {viewingOrder.category === "Ban" && column.banLabel ? column.banLabel : column.label}
                      </p>
                      <p className="mt-1 break-words text-sm font-medium">{column.value(viewingOrder)}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}