import { findBanProduct } from "@/lib/ban-match";
import type { Product } from "@/lib/context/data-context";
import { parseDisplayDate } from "@/lib/display-date";
import { ledgerFromRecord, ledgerTotals } from "@/lib/finance-store";
import type { PurchaseOrderDetail } from "@/lib/purchase-data";
import type {
  FinanceLedgerEntry,
  FinanceLedgerType,
  FinanceStoreDayRecord,
  SelloutRecord,
} from "@/lib/transaction-data";
import type { ReceiptPORecord } from "@/lib/warehouse-data";

/**
 * Parses Rupiah-formatted string (e.g. "1.234.567") into a plain number.
 */
export function parseFormattedNumber(val: string): number {
  return Number(val.replace(/\./g, "").replace(/[^0-9-]/g, "")) || 0;
}

/**
 * Membuat satu entri ledger Finance Store.
 */
export function makeLedgerEntry(
  type: FinanceLedgerType,
  ref: string,
  description: string,
  amount: number,
  source: string,
): FinanceLedgerEntry {
  return {
    id: `LED-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    ref,
    description,
    amount,
    source,
  };
}

interface UpsertFinanceParams {
  store: string;
  date: string;
  entries: FinanceLedgerEntry[];
}

function rebuildFinanceRecord(record: FinanceStoreDayRecord, ledger: FinanceLedgerEntry[]): FinanceStoreDayRecord {
  const totals = ledgerTotals(ledger);
  return {
    ...record,
    payments: totals.payments,
    purchases: totals.purchases,
    sales: totals.sales,
    spends: totals.spends,
    remainder: totals.remainder,
    ledger,
    details: ledger.flatMap((entry) => (entry.description ? [entry.description] : [])).join("; "),
  };
}

/**
 * Menambahkan entri ke Finance Store untuk kombinasi store + tanggal.
 * Jika belum ada record hari itu, record baru dibuat. Hari yang sudah
 * ditutup (Closed) tidak diubah.
 */
export function upsertFinanceLedger(
  records: FinanceStoreDayRecord[],
  params: UpsertFinanceParams,
): FinanceStoreDayRecord[] {
  if (params.entries.length === 0) return records;

  const existing = records.find(
    (row) =>
      row.store === params.store &&
      (parseDisplayDate(row.date) || row.date) === (parseDisplayDate(params.date) || params.date),
  );

  if (existing) {
    if (existing.status === "Closed") return records;
    return records.map((row) => (row.id === existing.id ? rebuildFinanceRecord(row, [...ledgerFromRecord(row), ...params.entries]) : row));
  }

  const totals = ledgerTotals(params.entries);
  const record: FinanceStoreDayRecord = {
    id: `FS-${Date.now()}-${params.store}`,
    store: params.store,
    date: params.date,
    payments: totals.payments,
    purchases: totals.purchases,
    sales: totals.sales,
    spends: totals.spends,
    remainder: totals.remainder,
    details: params.entries.map((entry) => entry.description).filter(Boolean).join("; "),
    ledger: params.entries,
    status: "Open",
    createdAt: new Date().toLocaleDateString("id-ID"),
  };
  return [record, ...records];
}

/** Hapus entri ledger berdasarkan ref (+ optional type). Hari Closed tidak diubah. */
export function removeFinanceEntriesByRef(
  records: FinanceStoreDayRecord[],
  ref: string,
  type?: FinanceLedgerType,
): FinanceStoreDayRecord[] {
  if (!ref) return records;
  return records.map((row) => {
    if (row.status === "Closed") return row;
    const ledger = ledgerFromRecord(row);
    const next = ledger.filter((entry) => !(entry.ref === ref && (!type || entry.type === type)));
    return next.length === ledger.length ? row : rebuildFinanceRecord(row, next);
  });
}

/** Ganti entri ledger untuk ref tertentu (hapus ref lama lalu tambah baru). */
export function replaceFinanceEntriesByRef(
  records: FinanceStoreDayRecord[],
  params: UpsertFinanceParams & { ref: string; type?: FinanceLedgerType },
): FinanceStoreDayRecord[] {
  const removed = removeFinanceEntriesByRef(records, params.ref, params.type);
  return upsertFinanceLedger(removed, { store: params.store, date: params.date, entries: params.entries });
}

/**
 * UP milik PO Others = Modal Toko - modal/pcs ("UP (Tambahan dari Modal Toko)").
 * Dihitung dari Modal Toko karena field `up` ditimpa rumus lain saat receipt disimpan.
 * Nilai 0 atau minus dianggap tidak ada UP.
 */
export function purchaseOrderUP(po: PurchaseOrderDetail | undefined): number {
  if (!po || po.category !== "Others" || !(po.modalToko > 0) || !(po.modalPerSet > 0)) return 0;

  return Math.max(0, Math.round(po.modalToko - po.modalPerSet));
}

/** Format UP untuk field "UP Manual" (kosong bila tidak ada). */
export function formatUP(value: number): string {
  return value > 0 ? value.toLocaleString("id-ID") : "";
}

/**
 * UP Manual receipt setelah PO disimpan: mengikuti UP PO, kecuali user sudah
 * mengisi nilai lain di Receipt PO.
 */
export function manualUPAfterOrderSave(
  currentManualUP: string | undefined,
  previousOrder: PurchaseOrderDetail | undefined,
  nextOrder: PurchaseOrderDetail,
): string | undefined {
  const current = parseFormattedNumber(currentManualUP ?? "");

  if (current > 0 && current !== purchaseOrderUP(previousOrder)) return currentManualUP;

  return formatUP(purchaseOrderUP(nextOrder)) || undefined;
}

/**
 * Arrival Date yang ditampilkan di Menu Distribusi: diambil dari PO terbaru milik
 * barang tersebut (daftar PO urut dari yang terbaru), lalu dari data produk.
 */
export function resolveArrivalDate(product: Product, orders: PurchaseOrderDetail[]): string {
  const code = (product.kodeBarang ?? "").trim().toLowerCase();
  const name = product.namaBarang.trim().toLowerCase();

  const order = orders.find((po) => {
    if (!parseDisplayDate(po.arrivalDate)) return false;
    if (po.category === "Ban") {
      if (po.productId) return po.productId === product.id;
      return po.item.trim().toLowerCase() === name;
    }
    if (product.poNumber && po.number === product.poNumber) return true;
    if (product.branchScope && po.deliverTo !== product.branchScope) return false;
    if (po.productId) return po.productId === product.id;

    const orderCode = po.kodeBarang.trim().toLowerCase();

    if (code && orderCode) return code === orderCode;

    return po.category === product.kategoriUtama && po.item.trim().toLowerCase() === name;
  });

  return order?.arrivalDate || product.arrivalDate || "-";
}

function productFromPurchaseOrder(po: PurchaseOrderDetail): Product {
  const id = po.kodeBarang.trim() || `PO-${Date.now()}-${po.nomorBon}`; // unik walau beberapa barang disimpan sekaligus
  const isBan = po.category === "Ban";

  return {
    id,
    kategori: po.category,
    namaBarang: po.item || po.kodeBarang || po.number,
    subKategori: isBan ? po.merek || "Ban" : po.subKategori || po.item || "Others",
    supplier: po.supplier,
    ukuran: [po.wide, po.hole].filter(Boolean).join("/"),
    ring: po.ring,
    hargaModalAsli: isBan ? po.rawPrice || po.dealerPrice || po.standarPrice || 0 : po.modalPerSet || po.rawPrice || 0,
    hargaModalToko: po.modalToko || po.modalPerSet || 0,
    standarPrice: po.standarPrice || 0,
    stok: po.qty,
    gambar: "",
    merekBan: isBan ? po.merek : undefined,
    typeBan: isBan ? po.type : undefined,
    ukuranTapak: isBan ? po.wide : undefined,
    ukuranTinggi: isBan ? po.hole : undefined,
    merekProduk: isBan ? undefined : po.merek,
    kodeBarang: po.kodeBarang,
    typeVelg: isBan ? undefined : po.type,
    wide: po.wide,
    hole: po.hole,
    et: po.et,
    item: po.item,
    discount: po.discount,
    dealerPrice: po.dealerPrice,
    rawPrice: po.rawPrice,
    sswDisc: po.sswDisc,
    rawPriceAfterDisc: po.rawPriceAfterDisc,
    shippingFee: po.shippingFee,
    subTotalModalTP: po.subTotal,
    modal1Set: po.modalPerSet,
    up: po.up,
    modalToko: po.modalToko,
    arrivalDate: po.arrivalDate,
    paymentTipe: po.paymentTipe,
    stockOwner: po.stockOwner,
    nomorBon: po.nomorBon,
    notes: po.notes,
    kategoriUtama: po.category,
    history: [
      `[${new Date().toLocaleString("id-ID")}] Dibuat dari ${po.number}`,
    ],
  };
}

/**
 * Menambahkan stok produk dari PO yang belum pernah diterima.
 * Jika produk belum ada di master, produk baru dibuat dari data PO.
 */
export function applyPurchaseOrderToStock(
  products: Product[],
  po: PurchaseOrderDetail,
): Product[] {
  if (po.received) return products;

  const code = po.kodeBarang.trim().toLowerCase();
  const name = po.item.trim().toLowerCase();
  // Barang titipan dari Movement tidak pernah digabung dengan PO cabang sendiri.
  const match = po.category === "Ban"
    ? findBanProduct(products, po)
    : products.filter((product) => !product.asalCabang).find(
        (product) =>
          (code && product.id.toLowerCase() === code) ||
          (name && product.namaBarang.toLowerCase() === name) ||
          (code && product.kodeBarang?.toLowerCase() === code),
      );

  if (!match) {
    return [productFromPurchaseOrder(po), ...products];
  }

  return products.map((product) =>
    product.id === match.id
      ? {
          ...product,
          stok: product.stok + po.qty,
          nomorBon: po.nomorBon || product.nomorBon,
          hargaModalToko: po.modalToko || product.hargaModalToko,
          hargaModalAsli: po.modalPerSet || product.hargaModalAsli,
        }
      : product,
  );
}

export function syncPurchaseOrderCodes(
  orders: PurchaseOrderDetail[],
  previous: { id?: string; kodeBarang?: string; namaBarang: string },
  next: { kodeBarang?: string; namaBarang: string },
): PurchaseOrderDetail[] {
  const oldCode = (previous.kodeBarang ?? "").trim().toLowerCase();
  const oldName = (previous.namaBarang ?? "").trim().toLowerCase();
  const nextCode = (next.kodeBarang ?? "").trim();
  const nextName = (next.namaBarang ?? "").trim();

  return orders.map((order) => {
    const orderCode = (order.kodeBarang ?? "").trim().toLowerCase();
    const orderName = (order.item ?? "").trim().toLowerCase();
    const matches = order.category === "Ban"
      ? order.productId
        ? order.productId === previous.id
        : Boolean(oldName) && orderName === oldName
      : (Boolean(oldCode) && orderCode === oldCode) ||
        (Boolean(oldName) && orderName === oldName);

    if (!matches) return order;

    return {
      ...order,
      kodeBarang: nextCode || order.kodeBarang,
      item: nextName || order.item,
    };
  });
}

export interface ReceiptTagihanResult {
  shippingTotal: number;
  shipFeePerSet: number;
  subTotal: number;
  modalPerSet: number;
  up: number;
  modalToko: number;
  tagihanTokoPerUnit: number;
}

/**
 * Menghitung Tagihan Toko beserta ongkir & rumus UP berdasarkan data Purchase Order dan Receipt PO.
 */
export function computeReceiptTagihan(
  po: PurchaseOrderDetail,
  receiptShippingFee?: number,
  manualUP?: string,
): ReceiptTagihanResult {
  const shippingTotal = receiptShippingFee ?? po.shippingFee ?? 0;
  const qty = po.qty || 0;

  const baseRaw =
    po.category === "Others"
      ? (po.rawsPriceAfterDiskon ?? po.rawPriceAfterDisc ?? po.rawPrice ?? 0)
      : (po.rawPrice || po.standarPrice || 0);

  const shipFeePerSet = qty > 0 ? Math.round(shippingTotal / qty) : 0;

  let subTotal: number;
  let modalPerSet: number;

  if (po.category === "Others") {
    // Others: baseRaw adalah total, perlu dibagi qty untuk per satuan.
    subTotal = Math.round(baseRaw + shippingTotal);
    modalPerSet = qty > 0 ? Math.round(subTotal / qty) : subTotal;
  } else {
    // Ban/Sorted: baseRaw sudah per satuan, shipFeePerSet juga per satuan.
    subTotal = baseRaw + shipFeePerSet;
    modalPerSet = subTotal;
  }

  const manualUPValue = parseFormattedNumber(manualUP ?? "0");

  const poModalToko = po.modalToko || 0;

  let baseModalToko =
    poModalToko > 0 && Math.round(poModalToko) !== Math.round(po.modalPerSet || 0)
      ? poModalToko
      : 0;

  // Legacy: simpan lama = modal/pcs + UP manual, sehingga manual ikut terhitung dua kali.
  if (
    manualUPValue > 0 &&
    Math.round(poModalToko) === Math.round((po.modalPerSet || 0) + manualUPValue)
  ) {
    baseModalToko = 0;
  }

  const up = Math.round(modalPerSet - baseModalToko);
  const modalToko = baseModalToko > 0 ? baseModalToko : up;
  // Harga jual final = modal/pcs (hasil rumus) + UP manual (sekali saja).
  const modalTokoWithManual = modalPerSet + manualUPValue;

  return {
    shippingTotal,
    shipFeePerSet,
    subTotal,
    modalPerSet,
    up,
    modalToko: modalTokoWithManual,
    tagihanTokoPerUnit: modalTokoWithManual,
  };
}

/**
 * Mengirim / menyinkronkan data Receipt PO yang sudah selesai ke Menu Distribusi
 * beserta hasil Tagihan Toko (sudah ditambah Shipping Fee & di-UP).
 */
export function applyReceiptToDistribusi(
  products: Product[],
  po: PurchaseOrderDetail,
  receipt: ReceiptPORecord,
): Product[] {
  const pricing = computeReceiptTagihan(po, receipt.shippingFee, receipt.manualUP);
  const code = po.kodeBarang.trim().toLowerCase();
  const name = po.item.trim().toLowerCase();

  const match = po.category === "Ban"
    ? findBanProduct(products, po)
    : products.filter((product) => !product.asalCabang).find(
        (product) =>
          product.receiptNumber === receipt.number ||
          product.poNumber === po.number ||
          (code && product.id.toLowerCase() === code) ||
          (code && product.kodeBarang?.toLowerCase() === code) ||
          (name && product.namaBarang.toLowerCase() === name),
      );

  const historyLine = `[${new Date().toLocaleString("id-ID")}] Masuk dari Receipt PO ${receipt.number}`;

  if (!match) {
    const baseProduct = productFromPurchaseOrder(po);

    const created: Product = {
      ...baseProduct,
      shippingFee: pricing.shippingTotal,
      shippingPerSet: pricing.shipFeePerSet,
      subTotalModalTP: pricing.subTotal,
      modal1Set: pricing.modalPerSet,
      up: pricing.up,
      modalToko: pricing.modalToko,
      hargaModalToko: pricing.tagihanTokoPerUnit || baseProduct.hargaModalToko,
      hargaTagihanToko: pricing.tagihanTokoPerUnit,
      sentFromReceipt: true,
      receiptNumber: receipt.number,
      poNumber: po.number,
      receiptQty: po.qty,
      history: [historyLine, ...baseProduct.history],
    };

    return [created, ...products];
  }

  return products.map((product) => {
    if (product.id !== match.id) return product;

    return {
      ...product,
      stok: po.received ? product.stok : product.stok + po.qty,
      ring: po.ring || product.ring,
      hole: po.hole || product.hole,
      wide: po.wide || product.wide,
      et: po.et || product.et,
      kodeBarang: po.kodeBarang || product.kodeBarang,
      nomorBon: po.nomorBon || product.nomorBon,
      arrivalDate: parseDisplayDate(po.arrivalDate) ? po.arrivalDate : product.arrivalDate,
      standarPrice: po.standarPrice || product.standarPrice || 0,
      hargaModalAsli:
        (po.category === "Ban" ? po.rawPrice || po.dealerPrice || po.standarPrice || 0 : po.modalPerSet || po.rawPrice || 0) ||
        product.hargaModalAsli,
      shippingFee: pricing.shippingTotal,
      shippingPerSet: pricing.shipFeePerSet,
      subTotalModalTP: pricing.subTotal,
      modal1Set: pricing.modalPerSet,
      up: pricing.up,
      modalToko: pricing.modalToko,
      hargaModalToko: pricing.tagihanTokoPerUnit || product.hargaModalToko,
      hargaTagihanToko: pricing.tagihanTokoPerUnit,
      sentFromReceipt: true,
      receiptNumber: receipt.number,
      poNumber: po.number,
      receiptQty: po.qty,
      history: [historyLine, ...product.history],
    };
  });
}

/**
 * Membatalkan efek Receipt PO (Selesai) pada produk saat receipt/PO dihapus:
 * stok dikurangi sebesar qty PO, lalu barisnya hilang dari Iventory Menu Distribusi.
 * Produk yang dulu dibuat otomatis dari PO ini dan stoknya jadi 0 ikut dihapus;
 * produk yang sudah ada sebelumnya tetap ada (hanya stok dan tautan receipt dilepas).
 */
export function removeReceiptFromDistribusi(
  products: Product[],
  receipt: ReceiptPORecord,
  order: PurchaseOrderDetail | undefined,
): Product[] {
  const code = order?.kodeBarang.trim().toLowerCase() ?? "";
  const name = order?.item.trim().toLowerCase() ?? "";

  const isLinked = (product: Product) =>
    product.receiptNumber === receipt.number ||
    (order !== undefined && product.poNumber === order.number);

  const match = order?.category === "Ban"
    ? findBanProduct(products, order)
    : products.filter((product) => !product.asalCabang).find(
        (product) =>
          isLinked(product) ||
          (code && product.id.toLowerCase() === code) ||
          (code && product.kodeBarang?.toLowerCase() === code) ||
          (name && product.namaBarang.toLowerCase() === name),
      );

  if (!match) return products;

  const stok = Math.max(0, match.stok - (order?.qty ?? match.receiptQty ?? 0));

  const createdFromOrder =
    order !== undefined &&
    match.history.some((line) => line.includes(`Dibuat dari ${order.number}`));

  if (createdFromOrder && stok === 0) {
    return products.filter((product) => product.id !== match.id);
  }

  const historyLine = `[${new Date().toLocaleString("id-ID")}] Receipt PO ${receipt.number} dihapus`;

  return products.map((product) => {
    if (product.id !== match.id) return product;

    const linked = isLinked(product);

    return {
      ...product,
      stok,
      // Reset harga jual (selling price) ke harga asli (base price), bukan sebaliknya.
      hargaModalToko: linked ? product.hargaModalAsli : product.hargaModalToko,
      // Bersihkan field yang berasal dari receipt agar tidak menempel sisa data.
      sentFromReceipt: linked ? false : product.sentFromReceipt,
      receiptNumber: linked ? undefined : product.receiptNumber,
      poNumber: linked ? undefined : product.poNumber,
      receiptQty: linked ? undefined : product.receiptQty,
      shippingFee: linked ? 0 : product.shippingFee,
      shippingPerSet: linked ? 0 : product.shippingPerSet,
      subTotalModalTP: linked ? 0 : product.subTotalModalTP,
      modal1Set: linked ? 0 : product.modal1Set,
      up: linked ? 0 : product.up,
      modalToko: linked ? 0 : product.modalToko,
      hargaTagihanToko: linked ? undefined : product.hargaTagihanToko,
      history: [historyLine, ...product.history],
    };
  });
}

/**
 * Mengembalikan stok yang sudah dikurangi saat sellout dihapus.
 */
export function restoreSelloutStock(
  products: Product[],
  sellout: SelloutRecord,
): Product[] {
  return products.map((product) => {
    // Barang yang sama bisa dua baris (satu TF, satu Cash).
    const qty = sellout.items
      .filter((item) => item.productId === product.id)
      .reduce((sum, item) => sum + item.qty, 0);

    return qty ? { ...product, stok: product.stok + qty } : product;
  });
}

/**
 * Entri finance saat invoice diterbitkan: penjualan dan pembayaran.
 */
export function invoiceFinanceEntries(
  sellout: SelloutRecord,
  grandTotal: number,
): FinanceLedgerEntry[] {
  const reference = `INV-${sellout.number}`;

  return [
    makeLedgerEntry(
      "sales",
      reference,
      `Penjualan ${sellout.number} - ${sellout.customer}`,
      grandTotal,
      "Sales",
    ),
    ...(sellout.paymentKind === "campur"
      ? [
          { method: "Transfer", amount: sellout.debitAmount ?? 0 },
          { method: "Cash", amount: sellout.kreditAmount ?? 0 },
        ]
      : [{ method: sellout.paymentMethod ?? "Transfer", amount: grandTotal }]
    ).map(({ method, amount }) =>
      makeLedgerEntry("payment", reference, `Pembayaran ${sellout.customer} (${method})`, amount, method),
    ),
  ];
}

/**
 * Entri finance saat Daily Spend disimpan.
 */
export function dailySpendFinanceEntry(
  spendId: string,
  description: string,
  total: number,
): FinanceLedgerEntry {
  return makeLedgerEntry(
    "spend",
    spendId,
    description || "Pengeluaran harian toko",
    total,
    "Daily Spend",
  );
}

/**
 * Entri finance saat PO diterima/di-complete.
 */
export function purchaseFinanceEntry(
  po: PurchaseOrderDetail,
): FinanceLedgerEntry {
  // Others: subTotal sudah total seluruh qty. Ban/Sorted: subTotal adalah harga
  // per pcs, jadi total belanja = total harga barang (semua qty) + ongkir.
  const amount = po.category === "Others"
    ? po.subTotal || po.modalToko * po.qty || po.totalPrice
    : (po.totalDPrice || (po.rawPrice || po.standarPrice) * po.qty) + (po.shippingFee || 0);

  return makeLedgerEntry(
    "purchase",
    po.number,
    `Pembelian ${po.item || po.kodeBarang} (${po.supplier})`,
    amount,
    po.supplier,
  );
}

export function receiptFromPurchaseOrder(
  order: PurchaseOrderDetail,
): ReceiptPORecord {
  const status: ReceiptPORecord["status"] =
    order.status === "Completed" || order.shippingFee > 0
      ? "Completed"
      : "Pending";

  return {
    id: `RCP-${order.id}`,
    number: `RCP-${order.number.replace(/^PO-/, "")}`,
    poNumber: order.number,
    poId: order.id,
    supplier: order.supplier,
    address: order.deliverTo,
    date: order.date,
    status,
    shippingFee: order.shippingFee > 0 ? order.shippingFee : undefined,
    manualUP: formatUP(purchaseOrderUP(order)) || undefined,
    notes:
      status === "Completed"
        ? !order.notes || order.notes === "Belum sampek / Pending"
          ? "Barang sudah sampai"
          : order.notes
        : order.notes || "Belum sampek / Pending",
  };
}

/**
 * PO yang dimiliki sebuah receipt. Urutan: poId, id receipt hasil sinkron
 * (RCP-<id PO>), lalu nomor PO untuk receipt lama yang belum punya poId.
 */
export function findOrderForReceipt(
  orders: PurchaseOrderDetail[],
  receipt: ReceiptPORecord,
): PurchaseOrderDetail | undefined {
  return (
    orders.find((order) => order.id === receipt.poId) ??
    orders.find((order) => receipt.id === `RCP-${order.id}`) ??
    orders.find((order) => order.number === receipt.poNumber)
  );
}

export function receiptBelongsToOrder(
  receipt: ReceiptPORecord,
  order: PurchaseOrderDetail,
  orders: PurchaseOrderDetail[],
): boolean {
  return findOrderForReceipt(orders, receipt)?.id === order.id;
}

export function syncReceiptWithPurchaseOrder(
  receipts: ReceiptPORecord[],
  order: PurchaseOrderDetail,
  orders: PurchaseOrderDetail[],
  previousOrder?: PurchaseOrderDetail,
): ReceiptPORecord[] {
  const fallback = receiptFromPurchaseOrder(order);

  const existing = receipts.find(
    (item) =>
      item.id === fallback.id || receiptBelongsToOrder(item, order, orders),
  );

  if (!existing) {
    // Draft belum jadi order aktif; Pending & Completed langsung masuk Receipt PO.
    if (order.status === "Draft") {
      return receipts;
    }

    return [fallback, ...receipts];
  }

  return receipts.map((item) =>
    item.id === existing.id
      ? {
          ...item,
          status: fallback.status,
          poNumber: fallback.poNumber,
          poId: order.id,
          number: item.number || fallback.number,
          supplier: item.supplier || fallback.supplier,
          address: item.address || fallback.address,
          shippingFee: fallback.shippingFee ?? item.shippingFee,
          manualUP: manualUPAfterOrderSave(item.manualUP, previousOrder, order),
          notes:
            fallback.status === "Completed" &&
            (!item.notes || item.notes === "Belum sampek / Pending")
              ? "Barang sudah sampai"
              : item.notes,
        }
      : item,
  );
}

export function removeReceiptForPurchaseOrder(
  receipts: ReceiptPORecord[],
  order: PurchaseOrderDetail,
  orders: PurchaseOrderDetail[],
): ReceiptPORecord[] {
  return receipts.filter((item) => !receiptBelongsToOrder(item, order, orders));
}