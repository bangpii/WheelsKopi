export interface SelloutItem {
  productId: string;
  name: string;
  qty: number;
  price: number;
  /** Modal per unit yang dikunci saat transaksi. */
  unitCost?: number;
  kind?: "barang" | "jasa";
  note?: string;
  /** Cara bayar barang ini: debit = TF, kredit = Cash. */
  paymentKind?: "debit" | "kredit";
  paymentMethod?: string;
  /** Mekanik yang mengerjakan jasa, dan bonusnya (qty x bonus jasa). */
  mechanicId?: string;
  mechanicName?: string;
  bonus?: number;
}

export type SelloutStatus =
  | "Menunggu Approval"
  | "Siap Invoice"
  | "Sudah Invoice";

export interface SelloutRecord {
  /** Angka yang sudah masuk Finance Store; kosong = belum tercatat. */
  financeAmount?: number;
  id: string;
  number: string;
  /** Jenis bon yang dipilih di form: Umum (K0001) atau Others Velg (00001). */
  selloutKind?: "umum" | "others-velg";
  date: string;
  dateISO?: string;
  time?: string;
  /** Nama metode pembayaran, mengikuti master Payments. */
  paymentMethod?: string;
  paymentKind?: "debit" | "kredit" | "cash" | "tf" | "campur";
  customer: string;
  phone?: string;
  description: string;
  workDescription?: string;
  car: string;
  licensePlate: string;
  unit?: string;
  store: string;
  items: SelloutItem[];
  total: number;
  discount?: number;
  debitAmount?: number;
  kreditAmount?: number;
  status: SelloutStatus;
  mechanicStatus?: "Menunggu" | "Dikerjakan" | "Selesai";
  mechanicStartedAt?: string;
  mechanicFinishedAt?: string;
  isValidated?: boolean;
  createdAt: string;
  history?: string[];
}

export interface MovementItem {
  productId: string;
  name: string;
  qty: number;
}

export interface MovementRecord {
  id: string;
  number: string;
  date: string;
  sourceStore: string;
  destinationStore: string;
  items: MovementItem[];
  createdAt: string;
}

export interface DailySpendItemRecord {
  id: string;
  /** Nomor dokumen dari server (Number Daily). */
  number?: string;
  date: string;
  dateISO?: string;
  store: string;
  description: string;
  category: string;
  /** Pos: ban, velg, nonvelg, sorted. */
  pos?: string;
  amount: number;
  spooring: number;
  salary: number;
  employeeId?: string;
  employeeName?: string;
  salaryPeriod?: string;
  salaryPeriodType?: "Mingguan" | "Bulanan";
  total: number;
  status?: "Approved" | "Pending";
  createdAt: string;
  history?: string[];
}

export interface TradeRecord {
  id: string;
  store: string;
  date: string;
  bonNumber: string;
  product: string;
  price: number;
  notes: string;
  status: "Available" | "Sold";
  /* Tukar Tambah: price = harga bekas pelanggan. */
  productId?: string;
  qty?: number;
  fullPrice?: number;
  salePrice?: number;
  soldDate?: string;
  customerName?: string;
  buyerName?: string;
  extras?: TradeExtra[];
  /** Terisi bila sudah dibuatkan invoice. */
  invoicedAt?: string;
  /** Barang bekas dari pelanggan; boleh beda kategori dengan barang baru. */
  usedCategory?: "ban" | "velg" | "nonvelg" | "sorted";
  usedName?: string;
  usedQty?: number;
  /** Cara pelanggan membayar selisih; kosong pada data lama atau bila toko yang bayar. */
  paymentMethod?: "tf" | "cash";
  /** Foto barang bekas (URL atau data URL). */
  photos?: string[];
}

/** Barang atau jasa tambahan pada bon Tukar Tambah. */
export interface TradeExtra {
  kind: "barang" | "jasa";
  productId: string;
  name: string;
  qty: number;
  price: number;
  mechanicId?: string;
  mechanicName?: string;
  bonus?: number;
}

/** Positif = pelanggan bayar, negatif = toko bayar pelanggan. */
export const tradeNet = (t: TradeRecord) => (t.fullPrice ?? 0) - t.price + extrasTotal(t.extras);

export const extrasTotal = (list: TradeExtra[] | undefined) =>
  (list ?? []).reduce((sum, item) => sum + item.qty * item.price, 0);

export const SELLOUT_STORAGE_KEY = "wheelskopi_v5_sellouts";
export const MOVEMENT_STORAGE_KEY = "wheelskopi_v5_movements";
export const DAILY_SPEND_STORAGE_KEY = "wheelskopi_v5_daily_spends";
export const TRADE_STORAGE_KEY = "wheelskopi_v5_trade_sellouts";

export function displayDate(value: string) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function todayInputDate() {
  // Pakai tanggal lokal (WIB). toISOString() memakai UTC, sehingga sebelum
  // jam 07.00 pagi masih terbaca tanggal kemarin.
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${now.getFullYear()}-${month}-${day}`;
}

export function inputTime() {
  return new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function selloutSubtotal(items: SelloutItem[]) {
  return items.reduce((sum, item) => sum + item.qty * item.price, 0);
}

export type FinanceLedgerType =
  | "payment"
  | "purchase"
  | "sales"
  | "spend"
  | "adjustment";

export interface FinanceLedgerEntry {
  id: string;
  type: FinanceLedgerType;
  ref: string;
  description: string;
  amount: number;
  source: string;
  /** Hanya input manual: kategori, barang, dan jumlahnya. */
  pos?: "ban" | "nonvelg" | "velg" | "sorted";
  item?: string;
  qty?: number;
}

export interface FinanceStoreSnapshot {
  payments: number;
  purchases: number;
  sales: number;
  spends: number;
  adjustments: number;
  remainder: number;
  ledger: FinanceLedgerEntry[];
  closedAt: string;
  closedBy: string;
}

export interface FinanceStoreDayRecord {
  id: string;
  store: string;
  date: string;
  payments: number;
  purchases: number;
  sales: number;
  spends: number;
  remainder: number;
  details: string;
  ledger?: FinanceLedgerEntry[];
  status: "Open" | "Closed";
  createdAt: string;
  closedAt?: string;
  closedBy?: string;
  snapshot?: FinanceStoreSnapshot;
}

export const FINANCE_STORE_STORAGE_KEY = "wheelskopi_v5_finance_stores";