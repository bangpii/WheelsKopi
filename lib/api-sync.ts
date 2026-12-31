"use client";

import { toRoleDivision } from "@/lib/master-data";
import { ApiError, fetchJson } from "@/lib/api";
import { splitCarText } from "@/lib/car-catalog";
import { parseDisplayDate } from "@/lib/display-date";
import { ledgerFromRecord, ledgerTotals } from "@/lib/finance-store";
import type { Product } from "@/lib/context/data-context";
import type { DistribusiCategory, DistribusiPayment } from "@/lib/distribusi-data";
import type {
  CommunityRecord,
  LibraryCarRecord,
  PaymentRecord,
  RolePermission,
  ServiceRecord,
  StoreRecord,
  SupplierRecord,
  UserRecord,
} from "@/lib/master-data";
import type { PurchaseOrderDetail, PurchaseOrderCategory } from "@/lib/purchase-data";
import type { FinanceLedgerEntry,
  DailySpendItemRecord,
  FinanceStoreDayRecord,
  MovementRecord,
  SelloutItem,
  SelloutRecord,
  SelloutStatus,
  TradeRecord,
} from "@/lib/transaction-data";
import type { CustomerRecord, DiscountRecord, ReceiptPORecord } from "@/lib/warehouse-data";

type RawRecord = Record<string, unknown>;

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : v == null ? fallback : String(v);
}

function num(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const parsed = Number(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function bool(v: unknown, fallback = false): boolean {
  if (typeof v === "boolean") return v;
  return fallback;
}

function arr(v: unknown): RawRecord[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as RawRecord[]) : [];
}

function dateSlice(v: unknown): string {
  const s = str(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

/* ------------------------------------------------------------------ */
/*  Mappers: Backend -> Frontend                                      */
/* ------------------------------------------------------------------ */

export function mapStoreFromApi(row: RawRecord): StoreRecord {
  const webStatus = str(row.website_status, "live");
  return {
    id: str(row.id),
    storeName: str(row.store_name ?? row.storeName),
    province: str(row.province),
    status: str(row.status, "ACTIVE"),
    primaryPhone: str(row.primary_phone ?? row.primaryPhone),
    secondaryPhone: str(row.secondary_phone ?? row.secondaryPhone),
    letterFile: str(row.letter_file ?? row.letterFile),
    alamatLengkap: str(row.address ?? row.alamatLengkap),
    kota: str(row.city ?? row.kota),
    kecamatan: str(row.kecamatan),
    kelurahan: str(row.kelurahan),
    warehouse: str(row.warehouse),
    code: str(row.code),
    locationType: str(row.location_type ?? row.locationType),
    tenantId: str(row.tenant_slug ?? row.tenantSlug) || undefined,
    websiteStatus: webStatus === "soon" ? "soon" : "live",
    logoFile: str(row.logo_file ?? row.logoFile),
    themeColor: str(row.theme_color ?? row.themeColor) || undefined,
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

export function mapUserFromApi(row: RawRecord): UserRecord {
  const period = str(row.salary_period, "Bulanan");
  const status = str(row.status, "Aktif");
  return {
    id: str(row.id),
    name: str(row.name),
    email: str(row.email),
    username: str(row.username),
    role: str(row.role_name ?? row.role, "Staff"),
    phone: str(row.phone),
    store: str(row.store_name ?? row.store),
    fotoKtp: str(row.ktp_file ?? row.fotoKtp),
    fotoProfile: str(row.profile_photo ?? row.fotoProfile),
    status: status === "Nonaktif" ? "Nonaktif" : "Aktif",
    gajiPokok: num(row.base_salary ?? row.gajiPokok),
    periodeGaji: period === "Mingguan" ? "Mingguan" : "Bulanan",
    hariGajian: str(row.payday ?? row.salary_day ?? row.hariGajian),
  };
}

export function mapSupplierFromApi(row: RawRecord): SupplierRecord {
  const tipe = str(row.type, "Badan Usaha");
  const meta = (row.meta as { terms?: SupplierRecord["terms"]; history?: string[]; fileDokumenData?: string } | null) ?? null;
  return {
    id: str(row.id),
    tipe: tipe === "Perorangan" ? "Perorangan" : "Badan Usaha",
    name: str(row.name),
    contactPerson: str(row.contact_person ?? row.contactPerson),
    email: str(row.email),
    primaryPhone: str(row.primary_phone ?? row.primaryPhone),
    phone: str(row.phone),
    fileDokumen: str(row.document_file ?? row.fileDokumen),
    fileDokumenData: typeof meta?.fileDokumenData === "string" ? meta.fileDokumenData : undefined,
    createdAt: dateSlice(row.created_at),
    history: Array.isArray(meta?.history) ? meta.history.filter((v): v is string => typeof v === "string") : [],
    terms: meta?.terms,
  };
}

export function mapCustomerFromApi(row: RawRecord, storeNameById: Map<string, string> = new Map()): CustomerRecord {
  const storeId = str(row.store_id);
  const rawType = str(row.customer_type_name ?? row.customer_type ?? row.type ?? "");
  const type = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawType) ? "" : (rawType || "Reguler");
  return {
    id: str(row.id),
    storeId,
    store: str(row.store_name ?? row.store ?? row.tenant_name) || storeNameById.get(storeId) || "",
    name: str(row.name),
    phone: str(row.phone),
    email: str(row.email),
    address: str(row.address),
    city: str(row.city),
    type,
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

export function mapPaymentFromApi(row: RawRecord): PaymentRecord {
  const status = str(row.status, "Aktif");
  return {
    id: str(row.id),
    name: str(row.name),
    status: status === "Tidak Aktif" ? "Tidak Aktif" : "Aktif",
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

export function mapServiceFromApi(row: RawRecord): ServiceRecord {
  return {
    id: str(row.id),
    name: str(row.name),
    serviceValue: num(row.service_value ?? row.serviceValue),
    mechanicBonus: num(row.mechanic_bonus),
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

export function mapLibraryCarFromApi(row: RawRecord): LibraryCarRecord {
  const sizes = arr(row.sizes);
  const firstSize = sizes[0] ?? {};
  return {
    id: str(row.id),
    merk: str(row.brand ?? row.merk),
    type: str(row.model ?? row.type),
    noPolisi: str(row.plate_number ?? row.no_polisi ?? row.noPolisi),
    pcd: str(row.pcd),
    cb: str(row.cb),
    et: str(row.et),
    sizeBan: str(firstSize.tire_size ?? row.sizeBan),
    sizeVelg: str(firstSize.wheel_size ?? row.sizeVelg),
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

export function mapCommunityFromApi(row: RawRecord): CommunityRecord {
  const status = str(row.status, "Aktif");
  return {
    id: str(row.id),
    name: str(row.name),
    leader: str(row.leader),
    status: status === "Tidak Aktif" ? "Tidak Aktif" : "Aktif",
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

export function mapDiscountFromApi(row: RawRecord, storeNameById: Map<string, string>): DiscountRecord {
  const status = str(row.status, "Aktif");
  const storeId = str(row.store_id);
  return {
    id: str(row.id),
    code: str(row.code),
    store: str(row.store_name) || storeNameById.get(storeId) || "",
    discountPercent: num(row.discount_percent),
    maxCut: num(row.max_cut),
    limit: num(row.usage_limit ?? row.limit),
    fromDate: dateSlice(row.valid_from ?? row.fromDate),
    toDate: dateSlice(row.valid_to ?? row.toDate),
    status: status === "Tidak Aktif" ? "Tidak Aktif" : "Aktif",
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

function mapProductColumns(
  row: RawRecord,
  supplierNameById: Map<string, string> = new Map(),
  storeNameById: Map<string, string> = new Map(),
): Product {
  const rawKind = str(row.kind ?? row.kategori, "Others");
  const kategori: DistribusiCategory =
    rawKind === "Ban" || rawKind === "Sorted" ? rawKind : "Others";
  const pembayaranRaw = str(row.lunas ?? row.pembayaran);
  const pembayaran: DistribusiPayment | undefined =
    pembayaranRaw === "Lunas" || pembayaranRaw === "Bon" || pembayaranRaw === "Tidak Lunas"
      ? pembayaranRaw
      : undefined;

  // Backend mengirim detail sebagai objek bersarang (tire_details, wheel_details)
  // dan stok per toko sebagai array stocks, bukan kolom datar di baris produk.
  const tire = arr([row.tire_details])[0] ?? {};
  const wheel = arr([row.wheel_details])[0] ?? {};
  const stocks = arr(row.stocks);
  const stock = stocks.length > 0 ? stocks[0] : undefined;
  const isBan = kategori === "Ban";

  return {
    id: str(row.id),
    kategori,
    kategoriUtama: kategori,
    namaBarang: str(row.name ?? row.namaBarang),
    subKategori: str(row.sub_category ?? row.subKategori),
    supplier:
      supplierNameById.get(str(row.supplier_id)) ??
      str(row.supplier_name ?? row.supplier),
    ukuran: str(row.size ?? row.ukuran),
    ring: str(row.ring),
    hargaModalAsli: num(row.capital_price ?? row.hargaModalAsli),
    hargaModalToko: num(row.store_capital ?? row.hargaModalToko),
    stok: stock ? num(stock.qty) : num(row.stock ?? row.stok),
    gambar: str(row.image ?? row.image_url ?? row.gambar),
    tanggal: dateSlice(row.created_at),
    pembayaran,
    jenisBarang: str(row.goods_type ?? row.item_type ?? row.jenisBarang) || undefined,
    owner: str(row.owner) || undefined,
    paymentDate: dateSlice(row.payment_date) || undefined,
    nomorBon: str(row.bon_number ?? row.nomorBon) || undefined,
    notes: str(row.notes) || undefined,
    keterangan: str(row.description ?? row.keterangan) || undefined,
    merekBan:
      (isBan
        ? str(tire.tire_brand) || str(row.tire_brand ?? row.merekBan) || str(row.brand)
        : "") || undefined,
    typeBan: str(tire.tire_type) || str(row.tire_type ?? row.typeBan) || undefined,
    ukuranTapak:
      str(tire.tread_size) || str(row.tire_width ?? row.ukuranTapak) || undefined,
    ukuranTinggi:
      str(tire.height_size) || str(row.tire_aspect ?? row.ukuranTinggi) || undefined,
    merekProduk:
      (isBan
        ? ""
        : str(wheel.brand) || str(row.product_brand ?? row.merekProduk) || str(row.brand)) ||
      undefined,
    typeVelg: str(wheel.wheel_type) || str(row.wheel_type ?? row.typeVelg) || undefined,
    wide: str(wheel.wide) || str(row.wide) || undefined,
    hole: str(wheel.hole) || str(row.hole) || undefined,
    et: str(wheel.et) || str(row.et) || undefined,
    colour: str(wheel.colour) || str(row.colour) || undefined,
    nobes: str(wheel.nobes) || str(row.nobes) || undefined,
    standarPrice: num(row.standard_price ?? row.standarPrice) || undefined,
    hargaTagihanToko: num(row.store_billing ?? row.hargaTagihanToko) || undefined,
    modalToko: num(row.sell_price ?? row.hargaJual) || undefined,
    stockOwner:
      (stock ? storeNameById.get(str(stock.store_id)) : undefined) ??
      (str(row.store_name ?? row.toko) || undefined),
    history: [],
  };
}

// Record milik frontend (hasil hitungan PO/Receipt/stok) disimpan utuh di kolom
// meta supaya bolak-balik ke backend tidak menghilangkan field apa pun.
function metaOf(row: RawRecord): RawRecord {
  return arr([row.meta])[0] ?? {};
}

export function mapProductFromApi(
  row: RawRecord,
  supplierNameById: Map<string, string> = new Map(),
  storeNameById: Map<string, string> = new Map(),
): Product {
  const base = mapProductColumns(row, supplierNameById, storeNameById);
  const meta = metaOf(row);
  // Stok tidak pernah ditampilkan minus.
  if (Object.keys(meta).length === 0) return { ...base, stok: Math.max(0, base.stok) };
  const merged: Product = {
    ...base,
    ...(meta as unknown as Partial<Product>),
    id: base.id,
    gambar: base.gambar,
  };
  return { ...merged, stok: Math.max(0, Number(merged.stok) || 0) };
}

function mapPurchaseOrderColumns(row: RawRecord): PurchaseOrderDetail {
  const rawCat = str(row.category, "Others");
  const category: PurchaseOrderCategory =
    rawCat === "Ban" || rawCat === "Sorted" ? rawCat : "Others";
  const statusRaw = str(row.status, "Draft");
  const status: "Draft" | "Pending" | "Completed" =
    statusRaw === "Completed" || statusRaw === "Pending" ? statusRaw : "Draft";
  const items = arr(row.items);
  const first = items[0] ?? {};
  const poDate = dateSlice(row.po_date ?? row.created_at);

  return {
    id: str(row.id),
    bulan: poDate.slice(0, 7),
    date: poDate,
    lunas: str(row.lunas, "Tidak Lunas") === "Lunas" ? "Lunas" : "Tidak Lunas",
    kodeBarang: str(first.product_code ?? row.kode_barang),
    supplier: str(row.supplier_name ?? row.supplier),
    merek: str(first.brand ?? row.merek),
    type: str(first.type ?? row.type),
    ring: str(first.ring ?? row.ring),
    wide: str(first.wide ?? row.wide),
    hole: str(first.hole ?? row.hole),
    et: str(first.et ?? row.et),
    item: str(first.product_name ?? category),
    qty: num(first.qty ?? row.qty, 1),
    standarPrice: num(first.price ?? row.standar_price),
    discount: num(row.discount),
    dealerPrice: num(row.dealer_price),
    totalPrice: num(row.total_price ?? first.total_price),
    discTypeCash: str(row.disc_type_cash),
    rawCase: num(row.raw_case),
    sswDisc: num(row.ssw_disc),
    rawPrice: num(row.raw_price),
    shippingFee: num(row.shipping_fee),
    shipFeePerSet: num(row.ship_fee_per_set),
    subTotal: num(row.sub_total ?? row.total_price),
    modalPerSet: num(row.modal_per_set),
    paymentCash: num(row.payment_cash),
    up: num(row.up),
    modalToko: num(row.modal_toko),
    arrivalDate: dateSlice(row.arrival_date),
    stockOwner: str(row.stock_owner),
    paymentDate: dateSlice(row.payment_date),
    nomorBon: str(row.nomor_bon),
    invoiceDate: dateSlice(row.invoice_date),
    notes: str(row.notes),
    status,
    number: str(row.number),
    category,
    deliverTo: str(row.deliver_to),
    invoiceNumber: str(row.invoice_number),
    rawPriceAfterDisc: num(row.raw_price_after_disc),
    shippingFeePercent: num(row.shipping_fee_percent),
    additionalDiscount: num(row.additional_discount),
    cashbackPercent: num(row.cashback_percent),
    paymentTipe: str(row.payment_type ?? row.payment_name, "Cash"),
    received: bool(row.received),
    manualUP: str(row.manual_up) || undefined,
  };
}

export function mapPurchaseOrderFromApi(row: RawRecord): PurchaseOrderDetail {
  const base = mapPurchaseOrderColumns(row);
  const meta = metaOf(row);
  if (Object.keys(meta).length === 0) return base;
  return { ...base, ...(meta as unknown as Partial<PurchaseOrderDetail>), id: base.id };
}

function mapReceiptColumns(row: RawRecord): ReceiptPORecord {
  const statusRaw = str(row.status, "Pending");
  return {
    id: str(row.id),
    number: str(row.number),
    poNumber: str(row.po_number),
    poId: str(row.purchase_order_id) || undefined,
    supplier: str(row.supplier_name ?? row.supplier),
    address: str(row.address),
    date: dateSlice(row.receipt_date ?? row.created_at),
    status: statusRaw === "Completed" ? "Completed" : "Pending",
    shippingFee: num(row.shipping_fee) || undefined,
    manualUP: str(row.manual_up) || undefined,
    notes: str(row.notes) || undefined,
    sentToDistribusi: bool(row.sent_to_distribusi),
  };
}

export function mapReceiptFromApi(row: RawRecord): ReceiptPORecord {
  const base = mapReceiptColumns(row);
  const meta = metaOf(row);
  if (Object.keys(meta).length === 0) return base;
  return { ...base, ...(meta as unknown as Partial<ReceiptPORecord>), id: base.id };
}

export function mapSelloutFromApi(row: RawRecord): SelloutRecord {
  const statusRaw = str(row.status, "Menunggu Approval");
  const status: SelloutStatus =
    statusRaw === "Siap Invoice" || statusRaw === "Sudah Invoice"
      ? statusRaw
      : "Menunggu Approval";
  const section = (row.section && typeof row.section === "object" ? (row.section as RawRecord) : {}) as RawRecord;
  const items: SelloutItem[] = [
    ...arr(row.items).map((it) => ({
      productId: str(it.product_id ?? it.productId),
      name: str(it.name ?? it.product_name),
      qty: num(it.qty, 1),
      price: num(it.price),
      unitCost: num(it.unit_cost) || undefined,
      kind: (str(it.item_kind) === "jasa" ? "jasa" : "barang") as "jasa" | "barang",
      note: str(it.note) || undefined,
      mechanicId: str(it.mechanic_id) || undefined,
      mechanicName: str(it.mechanic_name) || undefined,
      bonus: num(it.bonus) || undefined,
      paymentKind: (str(it.payment_kind) as "debit" | "kredit") || undefined,
      paymentMethod: str(it.payment_method) || undefined,
    })),
    ...arr(row.services).map((it) => ({
      productId: str(it.service_id ?? it.productId),
      name: str(it.name ?? it.service_name),
      qty: num(it.qty, 1),
      price: num(it.price),
      kind: "jasa" as const,
      note: str(it.note) || undefined,
    })),
  ];

  return {
    id: str(row.id),
    number: str(row.number ?? row.bon_number),
    date: dateSlice(row.sellout_date ?? row.created_at),
    dateISO: dateSlice(row.sellout_date ?? row.created_at),
    paymentMethod: str(row.payment_name ?? row.payment_method) || undefined,
    paymentKind: (str(row.payment_kind) as SelloutRecord["paymentKind"]) || undefined,
    customer: str(row.customer_name ?? row.customer),
    phone: str(row.customer_phone ?? section.phone ?? row.phone) || undefined,
    description: str(row.description),
    workDescription: str(row.work_description) || undefined,
    car: str(row.car_text ?? row.car ?? row.merek),
    licensePlate: str(row.license_plate ?? row.platNomor),
    unit: str(row.unit_text ?? row.unit) || undefined,
    store: str(row.store_name ?? row.store),
    items,
    total: num(row.total),
    financeAmount: row.finance_amount == null ? undefined : num(row.finance_amount),
    discount: num(row.discount_amount ?? row.discount) || undefined,
    debitAmount: num(row.debit_amount) || undefined,
    kreditAmount: num(row.kredit_amount) || undefined,
    status,
    mechanicStatus: mapMechanicStatus(row.mechanic_status),
    mechanicStartedAt: str(row.mechanic_started_at) || undefined,
    mechanicFinishedAt: str(row.mechanic_finished_at) || undefined,
    isValidated: bool(row.is_validated),
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

function mapMechanicStatus(v: unknown): SelloutRecord["mechanicStatus"] {
  return v === "Dikerjakan" || v === "Selesai" ? v : "Menunggu";
}

export function mapMovementFromApi(row: RawRecord): MovementRecord {
  const items = arr(row.items).map((it) => ({
    productId: str(it.product_id ?? it.productId),
    name: str(it.name ?? it.product_name),
    qty: num(it.qty, 1),
  }));
  return {
    id: str(row.id),
    number: str(row.number),
    date: dateSlice(row.movement_date ?? row.created_at),
    sourceStore: str(row.source_store_name ?? row.sourceStore),
    destinationStore: str(row.destination_store_name ?? row.destinationStore),
    items,
    createdAt: dateSlice(row.created_at),
  };
}

export function mapTradeFromApi(row: RawRecord): TradeRecord {
  const statusRaw = str(row.status, "Available");
  return {
    id: str(row.id),
    bonNumber: str(row.manual_bon) || str(row.bon_number ?? row.number),
    photos: Array.isArray(row.photos) ? row.photos.filter((x): x is string => typeof x === "string") : [],
    date: dateSlice(row.trade_date ?? row.created_at),
    store: str(row.store_name ?? row.store),
    product: str(row.product),
    price: num(row.price),
    notes: str(row.notes),
    status: statusRaw === "Sold" ? "Sold" : "Available",
    productId: str(row.product_id),
    qty: num(row.qty) || 1,
    fullPrice: num(row.full_price),
    salePrice: num(row.sale_price),
    soldDate: str(row.sold_date).slice(0, 10),
    customerName: str(row.customer_name),
    buyerName: str(row.buyer_name),
    extras: arr(row.extras) as unknown as TradeRecord["extras"],
    invoicedAt: str(row.invoiced_at),
    usedCategory: (str(row.used_category) || undefined) as TradeRecord["usedCategory"],
    usedName: str(row.used_name),
    usedQty: num(row.used_qty) || num(row.qty) || 1,
    paymentMethod: (str(row.payment_method) || undefined) as TradeRecord["paymentMethod"],
  };
}

export function mapDailySpendFromApi(row: RawRecord): DailySpendItemRecord {
  const statusRaw = str(row.status, "Pending");
  return {
    id: str(row.id),
    number: str(row.number) || undefined,
    date: dateSlice(row.spend_date ?? row.created_at),
    dateISO: dateSlice(row.spend_date ?? row.created_at),
    store: str(row.store_name ?? row.store),
    description: str(row.description),
    amount: num(row.amount),
    spooring: num(row.spooring),
    salary: num(row.salary),
    employeeId: str(row.employee_id) || undefined,
    employeeName: str(row.employee_name) || undefined,
    salaryPeriod: str(row.salary_period) || undefined,
    salaryPeriodType:
      str(row.salary_period_type) === "Mingguan"
        ? "Mingguan"
        : str(row.salary_period_type) === "Bulanan"
          ? "Bulanan"
          : undefined,
    category: str(row.category),
    pos: str(row.pos) || undefined,
    total: num(row.total),
    status: statusRaw === "Approved" ? "Approved" : "Pending",
    createdAt: dateSlice(row.created_at),
    history: [],
  };
}

// Baris manual (punya meta) dibaca utuh; sisa angka hari itu tetap jadi baris ringkasan.
function withManualLedger(record: FinanceStoreDayRecord, entries: unknown): FinanceStoreDayRecord {
  const manual: FinanceLedgerEntry[] = arr(entries)
    .filter((e) => e.meta)
    .map((e) => ({
      ...(e.meta as Pick<FinanceLedgerEntry, "pos" | "item" | "qty">),
      id: str(e.id),
      type: str(e.type) as FinanceLedgerEntry["type"],
      ref: str(e.ref),
      description: str(e.description),
      amount: num(e.amount),
      source: str(e.source),
    }));
  if (manual.length === 0) return record;
  const own = ledgerTotals(manual);
  const rest = ledgerFromRecord({
    ...record,
    details: "",
    payments: record.payments - own.payments,
    purchases: record.purchases - own.purchases,
    sales: record.sales - own.sales,
    spends: record.spends - own.spends,
    remainder: record.remainder - own.remainder,
  });
  return { ...record, ledger: [...rest, ...manual] };
}

export function mapFinanceStoreFromApi(row: RawRecord): FinanceStoreDayRecord {
  const statusRaw = str(row.status, "Open");
  return withManualLedger({
    id: str(row.id),
    date: dateSlice(row.day_date ?? row.created_at),
    store: str(row.store_name ?? row.store),
    payments: num(row.payments),
    purchases: num(row.purchases),
    sales: num(row.sales),
    spends: num(row.spends),
    remainder: num(row.remainder),
    details: str(row.details),
    status: statusRaw === "Closed" ? "Closed" : "Open",
    createdAt: dateSlice(row.created_at),
    closedAt: str(row.closed_at) || undefined,
    closedBy: str(row.closed_by_name) || undefined,
  }, row.entries);
}

/* ------------------------------------------------------------------ */
/*  Fetch all collections from API                                    */
/* ------------------------------------------------------------------ */

export interface ApiHydratedPayload {
  stores: StoreRecord[];
  roles: string[];
  rolePermissions: RolePermission[];
  users: UserRecord[];
  suppliers: SupplierRecord[];
  customers: CustomerRecord[];
  payments: PaymentRecord[];
  services: ServiceRecord[];
  libraryCars: LibraryCarRecord[];
  communities: CommunityRecord[];
  discounts: DiscountRecord[];
  products: Product[];
  purchaseOrders: PurchaseOrderDetail[];
  receipts: ReceiptPORecord[];
  sellouts: SelloutRecord[];
  movements: MovementRecord[];
  trades: TradeRecord[];
  dailySpends: DailySpendItemRecord[];
  financeStores: FinanceStoreDayRecord[];
}

async function safeGetList(path: string, key: "data" | "stores" = "data"): Promise<RawRecord[]> {
  try {
    const res = await fetchJson<Record<string, unknown>>(path, { method: "GET" });
    if (!res) return [];
    return arr(res[key]);
  } catch {
    return [];
  }
}

export async function fetchAllApiData(): Promise<ApiHydratedPayload> {
  const [
    rawStores,
    rawRoles,
    rawUsers,
    rawSuppliers,
    rawCustomers,
    rawPayments,
    rawServices,
    rawCars,
    rawCommunities,
    rawDiscounts,
    rawProducts,
    rawPOs,
    rawReceipts,
    rawSellouts,
    rawMovements,
    rawTrades,
    rawDailySpends,
    rawFinanceDays,
  ] = await Promise.all([
    safeGetList("/api/v1/stores?limit=500", "stores"),
    safeGetList("/api/v1/roles"),
    safeGetList("/api/v1/users?limit=500"),
    safeGetList("/api/v1/suppliers?limit=500"),
    safeGetList("/api/v1/customers?limit=500"),
    safeGetList("/api/v1/payments?limit=500"),
    safeGetList("/api/v1/services?limit=500"),
    safeGetList("/api/v1/library-cars"),
    safeGetList("/api/v1/communities?limit=500"),
    safeGetList("/api/v1/discounts?limit=500"),
    safeGetList("/api/v1/products?limit=500"),
    safeGetList("/api/v1/transactions/purchase-orders?limit=500"),
    safeGetList("/api/v1/transactions/receipts?limit=500"),
    safeGetList("/api/v1/transactions/sellouts?limit=500"),
    safeGetList("/api/v1/transactions/movements?limit=500"),
    safeGetList("/api/v1/transactions/trades?limit=500"),
    safeGetList("/api/v1/daily-spends"),
    safeGetList("/api/v1/finance-store-days"),
  ]);

  const stores = rawStores.map(mapStoreFromApi);
  const storeNameById = new Map(stores.map((s) => [s.id, s.storeName]));

  const supplierNameById = new Map(rawSuppliers.map((s) => [str(s.id), str(s.name)]));

  const roles = rawRoles.map((r) => str(r.name)).filter(Boolean);
  const rolePermissions: RolePermission[] = rawRoles.map((r) => ({
    roleName: str(r.name),
    division: toRoleDivision(r.division),
    permissions: Array.isArray(r.permissions)
      ? (r.permissions.filter((p) => typeof p === "string") as string[])
      : [],
  }));

  return {
    stores,
    roles,
    rolePermissions,
    users: rawUsers.map(mapUserFromApi),
    suppliers: rawSuppliers.map(mapSupplierFromApi),
    customers: rawCustomers.map((row) => mapCustomerFromApi(row, storeNameById)),
    payments: rawPayments.map(mapPaymentFromApi),
    services: rawServices.map(mapServiceFromApi),
    libraryCars: rawCars.map(mapLibraryCarFromApi),
    communities: rawCommunities.map(mapCommunityFromApi),
    discounts: rawDiscounts.map((d) => mapDiscountFromApi(d, storeNameById)),
    products: rawProducts.map((p) => mapProductFromApi(p, supplierNameById, storeNameById)),
    purchaseOrders: rawPOs.map(mapPurchaseOrderFromApi),
    receipts: rawReceipts.map(mapReceiptFromApi),
    sellouts: rawSellouts.map(mapSelloutFromApi),
    movements: rawMovements.map(mapMovementFromApi),
    trades: rawTrades.map(mapTradeFromApi),
    dailySpends: rawDailySpends.map(mapDailySpendFromApi),
    financeStores: rawFinanceDays.map(mapFinanceStoreFromApi),
  };
}

/* ------------------------------------------------------------------ */
/*  Pemuatan per bagian (progresif) + refresh per event realtime      */
/* ------------------------------------------------------------------ */

/** Satu "bagian" data aplikasi; "roles" mengisi roles + rolePermissions. */
export type ApiLoadSlice = SyncSliceName | "roles";

export const ALL_API_SLICES: ApiLoadSlice[] = [
  "stores",
  "roles",
  "users",
  "suppliers",
  "customers",
  "payments",
  "services",
  "libraryCars",
  "communities",
  "discounts",
  "products",
  "purchaseOrders",
  "receipts",
  "sellouts",
  "movements",
  "trades",
  "dailySpends",
  "financeStores",
];

const LOAD_PATH: Record<ApiLoadSlice, string> = {
  stores: "/api/v1/stores?limit=500",
  roles: "/api/v1/roles",
  users: "/api/v1/users?limit=500",
  suppliers: "/api/v1/suppliers?limit=500",
  customers: "/api/v1/customers?limit=500",
  payments: "/api/v1/payments?limit=500",
  services: "/api/v1/services?limit=500",
  libraryCars: "/api/v1/library-cars",
  communities: "/api/v1/communities?limit=500",
  discounts: "/api/v1/discounts?limit=500",
  products: "/api/v1/products?limit=500",
  purchaseOrders: "/api/v1/transactions/purchase-orders?limit=500",
  receipts: "/api/v1/transactions/receipts?limit=500",
  sellouts: "/api/v1/transactions/sellouts?limit=500",
  movements: "/api/v1/transactions/movements?limit=500",
  trades: "/api/v1/transactions/trades?limit=500",
  dailySpends: "/api/v1/daily-spends",
  financeStores: "/api/v1/finance-store-days",
};

/** Data yang sudah ada di aplikasi; dipakai untuk mencari nama toko/supplier. */
export interface ApiKnownData {
  stores: StoreRecord[];
  suppliers: SupplierRecord[];
}

/** Seperti safeGetList, tetapi null bila gagal agar data lama tidak terhapus. */
async function getListOrNull(
  path: string,
  key: "data" | "stores",
): Promise<RawRecord[] | null> {
  try {
    const res = await fetchJson<Record<string, unknown>>(path, { method: "GET" });

    if (!res) return null;

    return arr(res[key]);
  } catch {
    return null;
  }
}

/**
 * Mengambil bagian data yang diminta SECARA PARALEL dan memanggil onPart
 * begitu satu bagian siap, tanpa menunggu bagian lain. Halaman yang hanya
 * butuh sebagian data (mis. dashboard) langsung terisi. Bagian yang gagal
 * diambil dilewati (data lama tetap dipakai).
 */
export async function loadApiSlices(
  slices: ApiLoadSlice[],
  known: ApiKnownData,
  onPart: (part: Partial<ApiHydratedPayload>) => void,
): Promise<void> {
  const wanted = new Set<ApiLoadSlice>(slices);
  const rawBySlice = new Map<ApiLoadSlice, Promise<RawRecord[] | null>>();

  const rawOf = (slice: ApiLoadSlice): Promise<RawRecord[] | null> => {
    const existing = rawBySlice.get(slice);

    if (existing) return existing;

    const created = getListOrNull(
      LOAD_PATH[slice],
      slice === "stores" ? "stores" : "data",
    ).then((rows) => {
      // /roles hanya untuk Administrator/Owner (403 untuk role lain, mis. "Admin").
      // Role lain cukup membaca role dan izin miliknya sendiri agar akses tetap
      // mengikuti pengaturan Utility.
      if (rows === null && slice === "roles") {
        return getListOrNull("/api/v1/roles/mine", "data");
      }

      return rows;
    });

    rawBySlice.set(slice, created);

    return created;
  };

  // Semua permintaan dikirim sekarang juga (paralel).
  for (const slice of wanted) rawOf(slice);

  const storeNameById = async (): Promise<Map<string, string>> => {
    const rows = wanted.has("stores") ? await rawOf("stores") : null;
    const stores = rows ? rows.map(mapStoreFromApi) : known.stores;

    return new Map(stores.map((store) => [store.id, store.storeName]));
  };

  const supplierNameById = async (): Promise<Map<string, string>> => {
    const rows = wanted.has("suppliers") ? await rawOf("suppliers") : null;

    if (rows) return new Map(rows.map((row) => [str(row.id), str(row.name)]));

    return new Map(known.suppliers.map((item) => [item.id, item.name]));
  };

  const run = async (slice: ApiLoadSlice): Promise<void> => {
    const rows = await rawOf(slice);

    if (!rows) return;

    switch (slice) {
      case "stores":
        onPart({ stores: rows.map(mapStoreFromApi) });
        return;
      case "roles":
        onPart({
          roles: rows.map((r) => str(r.name)).filter(Boolean),
          rolePermissions: rows.map((r) => ({
            roleName: str(r.name),
            division: toRoleDivision(r.division),
            permissions: Array.isArray(r.permissions)
              ? (r.permissions.filter((p) => typeof p === "string") as string[])
              : [],
          })),
        });
        return;
      case "users":
        onPart({ users: rows.map(mapUserFromApi) });
        return;
      case "suppliers":
        onPart({ suppliers: rows.map(mapSupplierFromApi) });
        return;
      case "customers": {
        const storeNames = await storeNameById();
        onPart({ customers: rows.map((row) => mapCustomerFromApi(row, storeNames)) });
        return;
      }
      case "payments":
        onPart({ payments: rows.map(mapPaymentFromApi) });
        return;
      case "services":
        onPart({ services: rows.map(mapServiceFromApi) });
        return;
      case "libraryCars":
        onPart({ libraryCars: rows.map(mapLibraryCarFromApi) });
        return;
      case "communities":
        onPart({ communities: rows.map(mapCommunityFromApi) });
        return;
      case "discounts": {
        const storeNames = await storeNameById();

        onPart({ discounts: rows.map((d) => mapDiscountFromApi(d, storeNames)) });
        return;
      }
      case "products": {
        const [supplierNames, storeNames] = await Promise.all([
          supplierNameById(),
          storeNameById(),
        ]);

        onPart({
          products: rows.map((p) => mapProductFromApi(p, supplierNames, storeNames)),
        });
        return;
      }
      case "purchaseOrders":
        onPart({ purchaseOrders: rows.map(mapPurchaseOrderFromApi) });
        return;
      case "receipts":
        onPart({ receipts: rows.map(mapReceiptFromApi) });
        return;
      case "sellouts":
        onPart({ sellouts: rows.map(mapSelloutFromApi) });
        return;
      case "movements":
        onPart({ movements: rows.map(mapMovementFromApi) });
        return;
      case "trades":
        onPart({ trades: rows.map(mapTradeFromApi) });
        return;
      case "dailySpends":
        onPart({ dailySpends: rows.map(mapDailySpendFromApi) });
        return;
      case "financeStores":
        onPart({ financeStores: rows.map(mapFinanceStoreFromApi) });
        return;
    }
  };

  await Promise.allSettled(Array.from(wanted, run));
}

const EVENT_SLICES: Record<string, ApiLoadSlice[]> = {
  stores: ["stores"],
  // Nama rekening dimuat ulang oleh lib/pos, bukan data toko.
  "store-pos": [],
  users: ["users"],
  roles: ["roles"],
  suppliers: ["suppliers", "products"],
  customers: ["customers"],
  payments: ["payments"],
  services: ["services"],
  communities: ["communities"],
  discounts: ["discounts"],
  "library-cars": ["libraryCars"],
  products: ["products"],
  "daily-spends": ["dailySpends", "financeStores"],
  "finance-days": ["financeStores"],
  invoices: ["sellouts", "financeStores"],
  // Transaksi ikut mengubah stok, customer, dan laporan keuangan toko.
  "transactions.purchase_order": ["purchaseOrders", "receipts", "products", "financeStores"],
  "transactions.receipt": ["purchaseOrders", "receipts", "products", "financeStores"],
  "transactions.sellout": ["sellouts", "products", "customers", "financeStores"],
  "transactions.movement": ["movements", "products"],
  "transactions.trade": ["trades", "sellouts", "products", "financeStores"],
  // Perubahan status mekanik hanya menyentuh data sellout.
  "transactions.sellout.mechanic_updated": ["sellouts"],
  // Tidak memengaruhi data yang dimuat di sini.
  "daily-ops": [],
  activity: [],
  media: [],
};

/**
 * Bagian data yang perlu diambil ulang untuk satu event WebSocket
 * (mis. "transactions.sellout.created"). Event yang tidak dikenal
 * mengambil ulang semua bagian agar data tidak pernah basi.
 */
export function slicesForEvent(eventType: string): ApiLoadSlice[] {
  const exact = EVENT_SLICES[eventType];

  if (exact) return exact;

  const parts = eventType.split(".");

  for (let length = Math.min(parts.length - 1, 2); length >= 1; length -= 1) {
    const prefixed = EVENT_SLICES[parts.slice(0, length).join(".")];

    if (prefixed) return prefixed;
  }

  return ALL_API_SLICES;
}

/* ------------------------------------------------------------------ */
/*  Diff-based Mutation Sync (FE -> BE)                               */
/* ------------------------------------------------------------------ */

export type SyncSliceName =
  | "stores"
  | "users"
  | "suppliers"
  | "customers"
  | "payments"
  | "services"
  | "libraryCars"
  | "communities"
  | "discounts"
  | "products"
  | "purchaseOrders"
  | "receipts"
  | "sellouts"
  | "movements"
  | "trades"
  | "dailySpends"
  | "financeStores";

type IdRecord = { id: string };

function storeIdByName(stores: StoreRecord[], name?: string): string | undefined {
  if (!name) return undefined;
  const found = stores.find((s) => s.storeName.toLowerCase() === name.toLowerCase());
  return found?.id;
}

function buildPayload(
  slice: SyncSliceName,
  item: unknown,
  stores: StoreRecord[],
): Record<string, unknown> {
  switch (slice) {
    case "stores": {
      const s = item as StoreRecord;
      const tenantId = s.tenantId?.trim() ?? "";
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          tenantId,
        );
      const payload: Record<string, unknown> = {
        store_name: s.storeName,
        warehouse: s.warehouse ?? "",
        province: s.province,
        city: s.kota ?? "",
        kecamatan: s.kecamatan ?? "",
        kelurahan: s.kelurahan ?? "",
        address: s.alamatLengkap ?? "",
        location_type: s.locationType ?? "",
        primary_phone: s.primaryPhone,
        secondary_phone: s.secondaryPhone,
        letter_file: s.letterFile,
        logo_file: s.logoFile ?? "",
        theme_color: s.themeColor ?? "",
        website_status: s.websiteStatus ?? "live",
        status: s.status || "ACTIVE",
        code: s.code,
      };

      if (isUuid) payload.tenant_id = tenantId;
      else if (tenantId) payload.tenant_slug = tenantId;

      return payload;
    }
    case "users": {
      const u = item as UserRecord;
      return {
        name: u.name,
        email: u.email,
        username: u.username,
        ...(u.password ? { password: u.password } : {}),
        role: u.role,
        phone: u.phone,
        store: u.store,
        store_id: storeIdByName(stores, u.store),
        ktp_file: u.fotoKtp,
        // Hanya kirim bila datanya ada, agar update lain tidak menghapus foto.
        ...(u.fotoProfile !== undefined ? { profile_photo: u.fotoProfile } : {}),
        status: u.status,
        // Nama key harus sama dengan json tag backend (userPayload di users.go).
        gajiPokok: u.gajiPokok,
        periodeGaji: u.periodeGaji,
        hariGajian: u.hariGajian,
      };
    }
    case "suppliers": {
      const sup = item as SupplierRecord;
      const meta: Record<string, unknown> = {};
      if (sup.terms) meta.terms = sup.terms;
      if (sup.history?.length) meta.history = sup.history.slice(0, 50);
      if (sup.fileDokumenData) meta.fileDokumenData = sup.fileDokumenData;
      return {
        name: sup.name,
        type: sup.tipe,
        contact_person: sup.contactPerson,
        email: sup.email,
        primary_phone: sup.primaryPhone,
        phone: sup.phone,
        document_file: sup.fileDokumen,
        status: "Aktif",
        ...(Object.keys(meta).length ? { meta } : {}),
      };
    }
    case "customers": {
      const c = item as CustomerRecord;
      return {
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        city: c.city,
        status: "Aktif",
      };
    }
    case "payments": {
      const p = item as PaymentRecord;
      return { name: p.name, status: p.status };
    }
    case "services": {
      const sv = item as ServiceRecord;
      return { name: sv.name, service_value: sv.serviceValue, mechanic_bonus: sv.mechanicBonus ?? 0, status: "Aktif" };
    }
    case "libraryCars": {
      const lc = item as LibraryCarRecord;
      return {
        merk: lc.merk,
        type: lc.type,
        noPolisi: lc.noPolisi ?? "",
        plate_number: lc.noPolisi ?? "",
        pcd: lc.pcd,
        cb: lc.cb,
        et: lc.et,
        sizeBan: lc.sizeBan,
        sizeVelg: lc.sizeVelg,
      };
    }
    case "communities": {
      const cm = item as CommunityRecord;
      return { name: cm.name, leader: cm.leader, status: cm.status };
    }
    case "discounts": {
      const d = item as DiscountRecord;
      return {
        code: d.code,
        store_id: storeIdByName(stores, d.store),
        discount_type: "Discount",
        discount_percent: d.discountPercent,
        max_cut: d.maxCut,
        usage_limit: d.limit,
        valid_from: d.fromDate || null,
        valid_to: d.toDate || null,
        status: d.status,
      };
    }
    case "products": {
      const p = item as Product;
      return {
        kategori: p.kategori,
        namaBarang: p.namaBarang,
        subKategori: p.subKategori,
        supplier: p.supplier,
        ukuran: p.ukuran,
        ring: p.ring,
        hargaModalAsli: p.hargaModalAsli,
        hargaModalToko: p.hargaModalToko,
        stok: p.stok,
        gambar: p.gambar,
        merekBan: p.merekBan,
        typeBan: p.typeBan,
        ukuranTapak: p.ukuranTapak,
        ukuranTinggi: p.ukuranTinggi,
        merekProduk: p.merekProduk,
        typeVelg: p.typeVelg,
        wide: p.wide,
        hole: p.hole,
        et: p.et,
        colour: p.colour,
        nobes: p.nobes,
        standarPrice: p.standarPrice,
        hargaTagihanToko: p.hargaTagihanToko,
        hargaJual: p.modalToko,
        store_id: storeIdByName(stores, p.stockOwner),
        branch_scope: str(p.branchScope),
        notes: p.notes,
        keterangan: p.keterangan,
        nomorBon: p.nomorBon,
        item_code: p.kodeBarang,
        meta: { ...p, gambar: undefined },
      };
    }
    case "purchaseOrders": {
      const po = item as PurchaseOrderDetail;
      return {
        frontend_managed: true,
        number: po.number,
        category: po.category,
        supplier: po.supplier,
        supplier_id: po.supplierId || undefined,
        channel: "Distributor",
        deliver_to: po.deliverTo,
        invoice_number: po.invoiceNumber,
        status: po.status,
        received: Boolean(po.received),
        lunas: po.lunas,
        shipping_fee: po.shippingFee,
        shipping_fee_percent: po.shippingFeePercent,
        additional_discount: po.additionalDiscount,
        cashback_percent: po.cashbackPercent,
        payment_type: po.paymentTipe,
        // Kolom angka: buang titik ribuan ("100.000" jangan terbaca 100).
        manual_up: (po.manualUP ?? "").replace(/\./g, ""),
        notes: po.notes,
        meta: po,
        items: [
          {
            product_name: po.item,
            item_code: po.kodeBarang,
            brand: po.merek,
            type: po.type,
            ring: po.ring,
            wide: po.wide,
            hole: po.hole,
            et: po.et,
            qty: po.qty,
            price: po.standarPrice,
            total_price: po.totalPrice,
          },
        ],
      };
    }
    case "receipts": {
      const r = item as ReceiptPORecord;
      return {
        number: r.number,
        po_number: r.poNumber,
        purchase_order_id: r.poId,
        supplier: r.supplier,
        address: r.address,
        status: r.status,
        shipping_fee: r.shippingFee ?? 0,
        manual_up: (r.manualUP ?? "").replace(/\./g, ""),
        notes: r.notes ?? "",
        sent_to_distribusi: Boolean(r.sentToDistribusi),
        frontend_managed: true,
        meta: r,
      };
    }
    case "sellouts": {
      const s = item as SelloutRecord;
      return {
        number: s.number,
        // Pilihan "Jenis Bon" di form dipakai langsung; bon lama (tanpa pilihan) ditebak dari nomornya.
        sellout_kind:
          s.selloutKind ??
          ((s.number || "").startsWith("K") || s.number === "" ? "umum" : "others-velg"),
        customer_name: s.customer,
        customer_phone: s.phone ?? "",
        description: s.description,
        work_description: s.workDescription ?? "",
        car_text: s.car,
        car_brand: splitCarText(s.car).merk,
        car_model: splitCarText(s.car).type,
        license_plate: s.licensePlate,
        unit_text: s.unit ?? "",
        store_id: storeIdByName(stores, s.store),
        sellout_date: s.dateISO ?? "",
        // id-ID menulis jam sebagai "09.21", database butuh "09:21".
        sellout_time: (s.time ?? "").replace(".", ":"),
        mechanic_status: s.mechanicStatus ?? "",
        payment_method: s.paymentMethod ?? "",
        payment_kind: s.paymentKind ?? "",
        discount_amount: s.discount ?? 0,
        // Dipakai server hanya untuk input manual Administrator (tanpa item).
        total: s.total,
        manual: s.items.length === 0,
        debit_amount: s.debitAmount ?? 0,
        kredit_amount: s.kreditAmount ?? 0,
        status: s.status,
        is_validated: Boolean(s.isValidated),
        items: s.items.map((it) => ({
          product_id: isUuid(it.productId) ? it.productId : undefined,
          name: it.name,
          qty: it.qty,
          price: it.price,
          item_kind: it.kind ?? "barang",
          mechanic_id: it.mechanicId ?? "",
          mechanic_name: it.mechanicName ?? "",
          note: it.note ?? "",
          payment_kind: it.paymentKind ?? "",
          payment_method: it.paymentMethod ?? "",
        })),
      };
    }
    case "movements": {
      const m = item as MovementRecord;
      return {
        number: m.number,
        source_store_id: storeIdByName(stores, m.sourceStore),
        destination_store_id: storeIdByName(stores, m.destinationStore),
        items: m.items.map((it) => ({
          product_id: isUuid(it.productId) ? it.productId : undefined,
          name: it.name,
          qty: it.qty,
        })),
      };
    }
    case "trades": {
      const t = item as TradeRecord;
      return {
        bon_number: t.bonNumber,
        trade_date: parseDisplayDate(t.date),
        store_id: storeIdByName(stores, t.store),
        product: t.product,
        price: t.price,
        notes: t.notes ?? "",
        status: t.status,
      };
    }
    case "dailySpends": {
      const ds = item as DailySpendItemRecord;
      return {
        store_id: storeIdByName(stores, ds.store),
        number: ds.number ?? "",
        employee_id: ds.employeeId ?? "",
        spend_date: ds.dateISO ?? "",
        description: ds.description,
        amount: ds.amount,
        spooring: ds.spooring,
        salary: ds.salary,
        employee_name: ds.employeeName ?? "",
        salary_period: ds.salaryPeriod ?? "",
        salary_period_type: ds.salaryPeriodType ?? "",
        category: ds.category,
        pos: ds.pos ?? "",
        total: ds.total,
        status: ds.status,
      };
    }
    case "financeStores": {
      const f = item as FinanceStoreDayRecord;
      return {
        store_id: storeIdByName(stores, f.store),
        day_date: parseDisplayDate(f.date),
        payments: f.payments,
        purchases: f.purchases,
        sales: f.sales,
        spends: f.spends,
        adjustments: ledgerTotals(ledgerFromRecord(f)).adjustments,
        remainder: f.remainder,
        status: f.status,
        entries: ledgerFromRecord(f)
          .filter((entry) => entry.pos)
          .map(({ type, ref, description, amount, source, pos, item, qty }) => ({
            type, ref, description, amount, source, meta: { pos, item, qty },
          })),
      };
    }
  }
}

const SLICE_ENDPOINT: Record<SyncSliceName, string> = {
  stores: "/api/v1/stores",
  users: "/api/v1/users",
  suppliers: "/api/v1/suppliers",
  customers: "/api/v1/customers",
  payments: "/api/v1/payments",
  services: "/api/v1/services",
  libraryCars: "/api/v1/library-cars",
  communities: "/api/v1/communities",
  discounts: "/api/v1/discounts",
  products: "/api/v1/products",
  purchaseOrders: "/api/v1/transactions/purchase-orders",
  receipts: "/api/v1/transactions/receipts",
  sellouts: "/api/v1/transactions/sellouts",
  movements: "/api/v1/transactions/movements",
  trades: "/api/v1/transactions/trades",
  dailySpends: "/api/v1/daily-spends",
  financeStores: "/api/v1/finance-store-days",
};

const SUPPORTS_PUT: Record<SyncSliceName, boolean> = {
  stores: true,
  users: true,
  suppliers: true,
  customers: true,
  payments: true,
  services: true,
  libraryCars: true,
  communities: true,
  discounts: true,
  products: true,
  purchaseOrders: true,
  receipts: true,
  sellouts: true,
  movements: false,
  trades: true,
  dailySpends: true,
  financeStores: true,
};

const SUPPORTS_DELETE: Record<SyncSliceName, boolean> = {
  stores: true,
  users: true,
  suppliers: true,
  customers: true,
  payments: true,
  services: true,
  libraryCars: true,
  communities: true,
  discounts: true,
  products: true,
  purchaseOrders: true,
  receipts: true,
  sellouts: true,
  movements: false,
  trades: false,
  dailySpends: true,
  financeStores: false,
};

function extractCreatedId(res: unknown): string {
  if (!res || typeof res !== "object") return "";
  const obj = res as RawRecord;
  if (typeof obj.id === "string") return obj.id;
  if (obj.data && typeof obj.data === "object") {
    const d = obj.data as RawRecord;
    if (typeof d.id === "string") return d.id;
  }
  if (obj.store && typeof obj.store === "object") {
    const s = obj.store as RawRecord;
    if (typeof s.id === "string") return s.id;
  }
  return "";
}

/**
 * Sebelumnya semua error POST/PUT diabaikan, sehingga user "tampak" tersimpan
 * di layar tetapi hilang setelah refresh. Untuk data user tampilkan pesan
 * dari server (mis. "Email sudah digunakan.").
 */
function reportSyncFailure(slice: string, action: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);

  console.error(`[sync] gagal ${action} ${slice}:`, err);

  if (typeof window !== "undefined") {
    const label = slice === "users" ? "user" : slice === "sellouts" ? "sellout" : slice;

    window.alert(`Gagal ${action} ${label} di server: ${message}`);
  }
}

export async function syncSliceDiff<T extends IdRecord>(
  slice: SyncSliceName,
  prev: T[],
  next: T[],
  stores: StoreRecord[],
  onIdAssigned?: (tempId: string, serverId: string, extra?: { number?: string }) => void,
): Promise<void> {
  const endpoint = SLICE_ENDPOINT[slice];
  const prevMap = new Map(prev.map((item) => [item.id, item]));
  const nextMap = new Map(next.map((item) => [item.id, item]));

  // Created items
  for (const item of next) {
    if (!prevMap.has(item.id)) {
      try {
        const payload = buildPayload(slice, item, stores);
        // Sellout dari website pusat ditulis ke database cabang yang dipilih.
        const branchStore = slice === "sellouts" ? (payload as { store_id?: string }).store_id : undefined;
        const res = await fetchJson<unknown>(endpoint, {
          method: "POST",
          body: JSON.stringify(payload),
          ...(branchStore ? { headers: { "X-Branch-Store": branchStore } } : {}),
        });
        const serverId = extractCreatedId(res);
        if (serverId && serverId !== item.id && onIdAssigned) {
          // Nomor bon dibuat server; ikut dikirim balik supaya langsung tampil.
          const number =
            res && typeof res === "object" && typeof (res as RawRecord).number === "string"
              ? String((res as RawRecord).number)
              : undefined;
          onIdAssigned(item.id, serverId, number ? { number } : undefined);
        }
      } catch (err) {
        // Kegagalan sync tidak menjatuhkan UI; bisa dilihat di network tab.
        reportSyncFailure(slice, "membuat", err);
      }
    }
  }

  // Updated items
  if (SUPPORTS_PUT[slice]) {
    for (const item of next) {
      const old = prevMap.get(item.id);
      if (old && old !== item && JSON.stringify(old) !== JSON.stringify(item)) {
        try {
          if (
            slice === "financeStores" &&
            (old as unknown as FinanceStoreDayRecord).status !== "Closed" &&
            (item as unknown as FinanceStoreDayRecord).status === "Closed"
          ) {
            await fetchJson<unknown>(`${endpoint}/${item.id}/close`, {
              method: "POST",
              body: JSON.stringify({
                closed_by_name: (item as unknown as FinanceStoreDayRecord).closedBy ?? "",
              }),
            });
          } else {
            await fetchJson<unknown>(`${endpoint}/${item.id}`, {
              method: "PUT",
              body: JSON.stringify(buildPayload(slice, item, stores)),
            });
          }
        } catch (err) {
          reportSyncFailure(slice, "memperbarui", err);
        }
      }
    }
  }

  // Deleted items
  if (SUPPORTS_DELETE[slice]) {
    for (const old of prev) {
      if (!nextMap.has(old.id) && isUuid(old.id)) {
        try {
          const branchScope = "branchScope" in old ? String((old as { branchScope?: string }).branchScope ?? "") : "";
          const suffix = branchScope ? `?branch_scope=${encodeURIComponent(branchScope)}` : "";
          await fetchJson<unknown>(`${endpoint}/${old.id}${suffix}`, { method: "DELETE" });
        } catch (err) {
          // Data sudah tidak ada di server: anggap sukses (hindari error klik ganda/sync ulang).
          if (err instanceof ApiError && err.status === 404) continue;
          // UI tetap responsif; untuk sellout user diberi tahu bila gagal.
          reportSyncFailure(slice, "menghapus", err);
        }
      }
    }
  }
}

export interface BranchOption {
  storeId: string;
  storeName: string;
  storeCode: string;
  databaseName: string;
  mode: string;
  status: string;
  lastError: string;
}

/** Daftar database cabang untuk pemilih konteks cabang di UI pusat. */
export async function fetchBranchOptions(): Promise<BranchOption[]> {
  try {
    const res = await fetchJson<{ branches?: RawRecord[] }>("/api/v1/branches", {
      method: "GET",
    });

    return arr(res?.branches).map((row) => ({
      storeId: str(row.store_id),
      storeName: str(row.store_name),
      storeCode: str(row.store_code),
      databaseName: str(row.database_name),
      mode: str(row.mode),
      status: str(row.status),
      lastError: str(row.last_error),
    }));
  } catch {
    return [];
  }
}

export interface CreateStoreApiResult {
  store: StoreRecord;
  branchStatus: string;
  branchDatabase: string;
  branchMode: string;
  branchError: string;
  owner: OwnerCredentials | null;
  ownerError: string;
}

export interface OwnerCredentials {
  userId: string;
  name: string;
  email: string;
  username: string;
  password: string;
  roleName: string;
  created: boolean;
}

/**
 * Membuat toko baru lewat API lalu menunggu sampai provisioning database
 * cabang selesai. Berbeda dengan syncSliceDiff yang fire-and-forget, fungsi
 * ini menunggu respons server agar UI bisa menampilkan status "build database".
 */
export async function createStoreViaApi(
  store: StoreRecord,
): Promise<CreateStoreApiResult> {
  const res = await fetchJson<RawRecord>("/api/v1/stores", {
    method: "POST",
    body: JSON.stringify(buildPayload("stores", store, [])),
  });

  const body = (res ?? {}) as RawRecord;
  const raw = (body.store ?? body.data ?? body) as RawRecord;
  const rawOwner = raw.owner as RawRecord | undefined;

  return {
    store: mapStoreFromApi(raw),
    branchStatus: str(raw.branch_status),
    branchDatabase: str(raw.branch_database),
    branchMode: str(raw.branch_mode),
    branchError: str(raw.branch_error),
    owner: rawOwner
      ? {
          userId: str(rawOwner.user_id),
          name: str(rawOwner.name),
          email: str(rawOwner.email),
          username: str(rawOwner.username),
          password: str(rawOwner.password),
          roleName: str(rawOwner.role_name),
          created: rawOwner.created === true,
        }
      : null,
    ownerError: str(raw.owner_error),
  };
}

/**
 * Menghapus toko cabang lewat API. Berbeda dengan syncSliceDiff yang
 * fire-and-forget, fungsi ini menunggu respons agar kegagalan (mis. toko
 * pusat dilindungi atau database gagal dihapus) bisa ditampilkan ke user.
 */
export async function deleteStoreViaApi(id: string): Promise<void> {
  await fetchJson<unknown>(`/api/v1/stores/${id}`, { method: "DELETE" });
}

export async function syncRolesDiff(
  prev: string[],
  next: string[],
  details: RolePermission[] = [],
): Promise<void> {
  const prevSet = new Set(prev);
  const nextSet = new Set(next);

  for (const name of next) {
    if (!prevSet.has(name)) {
      try {
        await fetchJson("/api/v1/roles", {
          method: "POST",
          body: JSON.stringify({
            name,
            division: details.find((r) => r.roleName === name)?.division,
          }),
        });
      } catch (err) {
        reportSyncFailure("role", "membuat", err);
      }
    }
  }

  if (prevSet.size > nextSet.size) {
    try {
      const res = await fetchJson<{ data?: RawRecord[] }>("/api/v1/roles", { method: "GET" });
      for (const row of res?.data ?? []) {
        const name = str(row.name);
        const id = str(row.id);
        if (name && id && prevSet.has(name) && !nextSet.has(name)) {
          await fetchJson(`/api/v1/roles/${id}`, { method: "DELETE" });
        }
      }
    } catch (err) {
      reportSyncFailure("role", "menghapus", err);
    }
  }
}

export async function syncRolePermissionsDiff(
  prev: RolePermission[],
  next: RolePermission[],
): Promise<void> {
  const prevMap = new Map(prev.map((r) => [r.roleName, r.permissions]));
  const changed = next.filter(
    (r) => JSON.stringify(prevMap.get(r.roleName) ?? []) !== JSON.stringify(r.permissions),
  );
  const prevDivision = new Map(prev.map((r) => [r.roleName, r.division]));
  const moved = next.filter(
    (r) => prevMap.has(r.roleName) && r.division && prevDivision.get(r.roleName) !== r.division,
  );
  if (changed.length === 0 && moved.length === 0) return;

  try {
    const res = await fetchJson<{ data?: RawRecord[] }>("/api/v1/roles", { method: "GET" });
    const roleIdByName = new Map(
      (res?.data ?? []).map((r) => [str(r.name), str(r.id)]),
    );
    for (const item of changed) {
      const id = roleIdByName.get(item.roleName);
      if (id) {
        await fetchJson(`/api/v1/roles/${id}/permissions`, {
          method: "PUT",
          body: JSON.stringify({ permissions: item.permissions }),
        });
      }
    }
    for (const item of moved) {
      const id = roleIdByName.get(item.roleName);
      if (id) {
        await fetchJson(`/api/v1/roles/${id}`, {
          method: "PUT",
          body: JSON.stringify({ name: item.roleName, division: item.division }),
        });
      }
    }
  } catch (err) {
    reportSyncFailure("izin role", "menyimpan", err);
    throw err;
  }
}