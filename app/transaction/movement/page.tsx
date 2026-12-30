"use client";

import { OtherSplitChips, matchSplit, type OtherSplit } from "@/components/other-split";
import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Check, Minus, Plus, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { BxPencil, BxShow, BxTrash } from "@/components/box-icons";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { isApiMode } from "@/lib/api";
import { rupiah } from "@/lib/dashboard-data";
import { hasFullAccessRole, isOwnerRole } from "@/lib/auth";
import { useCurrentUser } from "@/lib/use-current-user";
import { closeOnBackdrop } from "@/lib/modal";
import {
  createTransfer,
  deleteTransfer,
  listTransferBranches,
  listTransferStock,
  runTransferAction,
  transferProgress,
  useTransfers,
  type Transfer,
  type TransferAction,
  type TransferBranch,
  type TransferStock,
} from "@/lib/movement";
import { useCan } from "@/lib/permissions";
import { useAppStore } from "@/lib/store/app-store";
import { displayDate, todayInputDate } from "@/lib/transaction-data";
import { useShowBranchFilter } from "@/lib/use-branch-options";

const PAGE_SIZE = 8;

const fieldClass =
  "w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-primary/50";

const thClass =
  "whitespace-nowrap border-b border-border px-2.5 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground";

const tdClass = "whitespace-nowrap border-b border-border/70 px-2.5 py-3 align-top text-sm";

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60";

const plainButton = "rounded-xl border border-border px-4 py-2.5 text-sm font-semibold";

const smallButton =
  "rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-semibold hover:bg-muted disabled:opacity-50";

const iconButton = "rounded-lg p-2 transition-colors disabled:cursor-not-allowed disabled:opacity-35";

type Tab = "request" | "receive";

type ModalAction = TransferAction | "delete";

const STATUS_STYLE: Record<Transfer["status"], string> = {
  Menunggu: "bg-warning-soft text-warning",
  Diproses: "bg-warning-soft text-warning",
  Disetujui: "bg-success-soft text-success",
  Ditolak: "bg-danger-soft text-danger",
  Dibatalkan: "bg-muted text-muted-foreground",
};

const ACTION_TITLE: Record<ModalAction, string> = {
  approve: "ACC Permintaan",
  reject: "Tolak Permintaan",
  cancel: "Batalkan Permintaan",
  arrival: "Ubah Tanggal Sampai",
  pay: "Pembayaran",
  unpay: "Batalkan Pembayaran Terakhir",
  edit: "Ubah Permintaan",
  "post-spend": "Masukkan ke Daily Spend",
  delete: "Hapus Permintaan",
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Terjadi kesalahan.");

const CATEGORIES = ["Semua", "Ban", "Others", "Sorted"] as const;

const dateText = (value: string) => (value ? displayDate(value) : "-");

export default function MovementPage() {
  const can = useCan();
  const { role } = useCurrentUser();
  const showBranchFilter = useShowBranchFilter();
  const { transfers, loading, loadError, reload } = useTransfers();
  const [branches, setBranches] = useState<TransferBranch[]>([]);
  const [ownStoreId, setOwnStoreId] = useState("");
  const [branchFilter, setBranchFilter] = useState("All");
  const [tab, setTab] = useState<Tab>("request");
  const [paymentFilter, setPaymentFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [requestOpen, setRequestOpen] = useState(false);
  const [action, setAction] = useState<{ row: Transfer; type: ModalAction } | null>(null);
  const [editing, setEditing] = useState<Transfer | null>(null);
  const [viewing, setViewing] = useState<Transfer | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!isApiMode()) return;
    let active = true;
    listTransferBranches()
      .then((result) => {
        if (!active) return;
        setBranches(result.branches);
        setOwnStoreId(result.ownStoreId);
      })
      .catch((error) => active && setNotice(messageOf(error)));
    return () => {
      active = false;
    };
  }, []);

  // Cabang yang sedang dilihat: website cabang = toko sendiri, pusat = filter.
  const currentStoreId = ownStoreId || (branchFilter === "All" ? "" : branchFilter);
  const canInput = can("movement", "input");
  const canEdit = can("movement", "edit");
  const canDelete = can("movement", "delete");

  const rowsFor = (which: Tab) =>
    transfers.filter(
      (row) => !currentStoreId || (which === "request" ? row.requesterStoreId : row.sourceStoreId) === currentStoreId,
    );

  const filtered = rowsFor(tab).filter((row) => {
    if (paymentFilter === "All") return true;
    if (row.status !== "Disetujui") return false;
    return paymentFilter === "Lunas" ? row.paid : !row.paid;
  });

  const unpaidTotal = rowsFor(tab)
    .filter((row) => row.status === "Disetujui" && !row.paid)
    .reduce((sum, row) => sum + transferProgress(row).outstanding, 0);
  const waitingCount = rowsFor("receive").filter((row) => row.status === "Menunggu" || row.status === "Diproses").length;

  const { page: currentPage, rows } = paginateRows(filtered, page, PAGE_SIZE);

  const afterChange = async (message: string) => {
    setNotice(message);
    const { refreshFromEvent } = useAppStore.getState();
    refreshFromEvent("transactions.movement");
    refreshFromEvent("daily-spends");
    await reload();
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-primary">Transaction</p>
            <h1 className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Movement</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showBranchFilter && (
              <select
                value={branchFilter}
                onChange={(event) => {
                  setBranchFilter(event.target.value);
                  setPage(1);
                }}
                className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm outline-none focus:border-primary/50"
                aria-label="Filter cabang"
              >
                <option value="All">Semua Cabang</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            )}
            {tab === "request" && canInput && (
              <button type="button" onClick={() => setRequestOpen(true)} className={primaryButton}>
                <Plus className="size-4" />
                Minta Barang
              </button>
            )}
          </div>
        </header>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2" role="tablist">
            {([["request", "Permintaan"], ["receive", "Penerimaan (ACC)"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => {
                  setTab(value);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${
                  tab === value ? "bg-primary text-primary-foreground" : "border border-border bg-background hover:bg-muted"
                }`}
              >
                {label}
                {value === "receive" && waitingCount > 0 && (
                  <span className="rounded-full bg-danger px-1.5 text-[10px] text-white">{waitingCount}</span>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs text-muted-foreground">
              {tab === "request" ? "Belum dibayar ke cabang lain" : "Belum diterima dari cabang lain"}:{" "}
              <span className="font-mono font-semibold text-foreground">{rupiah.format(unpaidTotal)}</span>
            </p>
            <select
              value={paymentFilter}
              onChange={(event) => {
                setPaymentFilter(event.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none"
              aria-label="Filter pembayaran"
            >
              <option value="All">Semua Pembayaran</option>
              <option value="Belum">Belum Lunas</option>
              <option value="Lunas">Lunas</option>
            </select>
          </div>
        </div>

        {transfers.some((row) => row.outdated) && (
          <p role="alert" className="surface p-3 text-sm font-semibold text-danger">
            Backend masih versi lama. Build ulang lalu restart backend untuk bisa input pembayaran.
          </p>
        )}

        {(notice || loadError) && (
          <p role="status" className="surface flex items-center justify-between gap-3 p-3 text-sm">
            <span>{loadError || notice}</span>
            {notice && !loadError && (
              <button type="button" onClick={() => setNotice("")} aria-label="Tutup"><X className="size-4" /></button>
            )}
          </p>
        )}

        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thClass}>Nomor</th>
                  <th className={thClass}>Cabang</th>
                  <th className={thClass}>Tanggal</th>
                  <th className={thClass}>Barang</th>
                  <th className={`${thClass} text-right`}>Total</th>
                  <th className={thClass}>Terjual</th>
                  <th className={thClass}>Pembayaran</th>
                  <th className={thClass}>Transaction</th>
                  <th className={`${thClass} text-center`}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-14 text-center text-sm text-muted-foreground">
                      {!isApiMode()
                        ? "Movement antar cabang butuh backend (mode API)."
                        : loading
                          ? "Memuat data…"
                          : tab === "request"
                            ? "Belum ada permintaan."
                            : "Belum ada permintaan masuk."}
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const open = row.status === "Menunggu";
                    const approved = row.status === "Disetujui";
                    const progress = transferProgress(row);
                    const payments = row.payments ?? [];
                    const pending = payments.filter((payment) => payment.done && payment.spendPending);
                    // Administrator/Owner, atau Owner cabang peminta: boleh ubah/hapus
                    // selama belum ada yang terjual atau dibayar.
                    const override =
                      hasFullAccessRole(role) || (isOwnerRole(role) && ownStoreId === row.requesterStoreId);
                    const lockReason = !override
                      ? `status ${row.status}`
                      : payments.length > 0 || row.paid
                        ? "sudah ada pembayaran, batalkan dulu"
                        : approved && progress.sold > 0
                          ? "sudah ada yang terjual"
                          : "";
                    const editable = override ? !lockReason : row.status === "Menunggu";
                    const deletable = override
                      ? !lockReason
                      : row.status === "Menunggu" || row.status === "Ditolak" || row.status === "Dibatalkan";
                    const button = (type: ModalAction, label: string) => (
                      <button type="button" className={smallButton} onClick={() => setAction({ row, type })}>{label}</button>
                    );
                    return (
                      <tr key={row.id} className="hover:bg-muted/30">
                        <td className={tdClass}>
                          <p className="font-mono text-xs font-semibold">{row.number}</p>
                          <span title={row.rejectReason || undefined} className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[row.status]}`}>{row.status}</span>
                        </td>
                        <td className={tdClass}>
                          <p className="font-semibold">{row.requesterName}</p>
                          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                            <ArrowRightLeft className="size-3 text-primary" />
                            {row.sourceName}
                          </p>
                        </td>
                        <td
                          className={tdClass}
                          title={`Minta ${dateText(row.requestDate)} · ACC ${dateText(row.approvedDate)} · Sampai ${dateText(row.arrivalDate)}`}
                        >
                          <p>{dateText(row.requestDate)}</p>
                          {row.arrivalDate && <p className="mt-1 text-xs text-muted-foreground">Tiba {dateText(row.arrivalDate)}</p>}
                        </td>
                        <td className={tdClass} title={row.notes || undefined}>
                          {row.items.map((item) => (
                            <p key={item.productId} className="flex gap-1.5" title={`${item.name} @${rupiah.format(item.price)}`}>
                              <span className="max-w-36 truncate">{item.name}</span>
                              <span className="font-semibold">×{item.qty}</span>
                            </p>
                          ))}
                        </td>
                        <td className={`${tdClass} text-right font-mono font-semibold tabular-nums`}>{rupiah.format(row.total)}</td>
                        <td className={tdClass}>
                          {!approved || row.outdated ? "-" : (
                            <div className="w-14" title={`Keluar lewat Sellout: ${progress.sold} · Sudah dibayar: ${progress.paidQty}`}>
                              <p className="font-mono font-semibold">{progress.settled}<span className="text-muted-foreground">/{progress.qty}</span></p>
                              <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-primary" style={{ width: `${progress.qty ? (progress.settled / progress.qty) * 100 : 0}%` }} />
                              </div>
                              <p className="mt-1 text-[11px] text-muted-foreground">sisa {progress.qty - progress.settled}</p>
                            </div>
                          )}
                        </td>
                        <td
                          className={tdClass}
                          title={payments.map((payment) => `${dateText(payment.date)}: ${rupiah.format(payment.amount)}${payment.done ? "" : " (belum selesai)"}`).join("\n") || undefined}
                        >
                          {!approved ? "-" : (
                            <>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${row.paid ? "bg-success-soft text-success" : row.paidAmount > 0 ? "bg-warning-soft text-warning" : "bg-danger-soft text-danger"}`}>
                                {row.paid ? "Lunas" : row.paidAmount > 0 ? "Sebagian" : "Belum"}
                              </span>
                              {row.paid ? (
                                row.paidDate && <p className="mt-1.5 text-xs text-muted-foreground">{dateText(row.paidDate)}</p>
                              ) : (
                                <p className="mt-1.5 text-xs">
                                  Sisa <span className="font-mono font-semibold">{rupiah.format(progress.outstanding)}</span>
                                </p>
                              )}
                            </>
                          )}
                        </td>
                        <td className={tdClass}>
                          <div className="flex items-center gap-1.5">
                            {tab === "receive" && canInput && (
                              <>
                                {(open || row.status === "Diproses") && button("approve", open ? "ACC" : "Lanjutkan ACC")}
                                {open && button("reject", "Tolak")}
                                {approved && button("arrival", "Tgl Sampai")}
                                {approved && !row.outdated && (!row.paid || payments.length > 0) && button("pay", "Pembayaran")}
                              </>
                            )}
                            {tab === "request" && pending.length > 0 && canInput && (
                              <button type="button" className="rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90" onClick={() => setAction({ row, type: "post-spend" })}>
                                Masukkan Daily Spend ({rupiah.format(pending[0].amount)}){pending.length > 1 ? ` +${pending.length - 1}` : ""}
                              </button>
                            )}
                            {tab === "request" && pending.length === 0 && (
                              <span className="text-xs text-muted-foreground">{payments.some((payment) => payment.done) ? "Sudah di Daily Spend" : "-"}</span>
                            )}
                          </div>
                        </td>
                        <td className={tdClass}>
                          <div className="flex justify-center gap-2">
                            <button type="button" onClick={() => setViewing(row)} className={`${iconButton} bg-muted text-muted-foreground hover:text-foreground`} title="Lihat Detail" aria-label="Lihat Detail">
                              <BxShow className="size-4" />
                            </button>
                            {tab === "request" && canEdit && (
                              <button type="button" disabled={!editable} onClick={() => setEditing(row)} className={`${iconButton} bg-primary text-primary-foreground`} title={editable ? "Edit" : `Tidak bisa diubah: ${lockReason}`} aria-label="Edit">
                                <BxPencil className="size-4" />
                              </button>
                            )}
                            {tab === "request" && canDelete && (
                              <button type="button" disabled={!deletable} onClick={() => setAction({ row, type: "delete" })} className={`${iconButton} bg-red-600 text-white`} title={deletable ? "Hapus" : `Tidak bisa dihapus: ${lockReason}`} aria-label="Hapus">
                                <BxTrash className="size-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
        </div>
      </div>

      {requestOpen && (
        <RequestModal
          branches={branches}
          requesterId={currentStoreId}
          lockRequester={Boolean(ownStoreId)}
          onClose={() => setRequestOpen(false)}
          onSaved={(number) => {
            setRequestOpen(false);
            void afterChange(`Permintaan ${number} terkirim. Menunggu ACC cabang pemberi.`);
          }}
        />
      )}

      {editing && (
        <RequestModal
          editing={editing}
          branches={branches}
          requesterId={editing.requesterStoreId}
          lockRequester
          onClose={() => setEditing(null)}
          onSaved={(number) => {
            setEditing(null);
            void afterChange(`Permintaan ${number} diperbarui.`);
          }}
        />
      )}

      {viewing && <DetailModal row={viewing} onClose={() => setViewing(null)} />}

      {action && (
        <ActionModal
          row={action.row}
          type={action.type}
          onClose={() => setAction(null)}
          onDone={(done) => {
            setAction(null);
            void afterChange(`${ACTION_TITLE[done]} ${action.row.number} berhasil.`);
          }}
          onFailed={() => void reload()}
        />
      )}
    </AppShell>
  );
}

function RequestModal({
  editing,
  branches,
  requesterId,
  lockRequester,
  onClose,
  onSaved,
}: {
  editing?: Transfer;
  branches: TransferBranch[];
  requesterId: string;
  lockRequester: boolean;
  onClose: () => void;
  onSaved: (number: string) => void;
}) {
  const [requester, setRequester] = useState(requesterId);
  const [source, setSource] = useState(editing?.sourceStoreId ?? "");
  const [date, setDate] = useState(() => editing?.requestDate ?? todayInputDate());
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [loaded, setLoaded] = useState<{ store: string; rows: TransferStock[] }>({ store: "", rows: [] });
  const [split, setSplit] = useState<OtherSplit>("Semua");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Semua");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Record<string, number>>(() =>
    Object.fromEntries((editing?.items ?? []).map((item) => [item.productId, item.qty])),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!source) return;
    let active = true;
    listTransferStock(source, editing?.id)
      .then((rows) => active && setLoaded({ store: source, rows }))
      .catch((failure) => {
        if (!active) return;
        setLoaded({ store: source, rows: [] });
        setError(messageOf(failure));
      });
    return () => {
      active = false;
    };
  }, [source, editing?.id]);

  const stockLoading = Boolean(source) && loaded.store !== source;
  const stock = useMemo(() => (loaded.store === source ? loaded.rows : []), [loaded, source]);
  const visible = stock.filter(
    (product) =>
      (category === "Semua" || product.kind === category) &&
      matchSplit(split, category, product.velg ? "velg" : "") &&
      product.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  // Total selalu dihitung langsung dari qty yang diisi.
  const items = stock.flatMap((product) => (picked[product.productId] ? [{ product, qty: picked[product.productId] }] : []));
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);
  const total = items.reduce((sum, item) => sum + item.qty * item.product.price, 0);
  // Saat edit: barang lama yang stoknya berkurang atau habis di cabang pemberi.
  const shortage =
    editing && source === editing.sourceStoreId && loaded.store === source
      ? editing.items.filter((item) => (stock.find((p) => p.productId === item.productId)?.stock ?? 0) < item.qty)
      : [];

  const setQty = (product: TransferStock, value: number) => {
    const qty = Math.min(product.stock, Math.max(0, Math.floor(value) || 0));
    setPicked((current) => ({ ...current, [product.productId]: qty }));
    setError("");
  };

  const resetPick = () => {
    setPicked({});
    setError("");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!requester || !source) {
      setError("Pilih cabang peminta dan cabang pemberi.");
      return;
    }
    if (items.length === 0) {
      setError("Isi jumlah minimal satu barang.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = {
        requester_store_id: requester,
        source_store_id: source,
        request_date: date,
        notes,
        items: items.map((item) => ({ product_id: item.product.productId, qty: Math.min(item.qty, item.product.stock) })),
      };
      if (editing) {
        await runTransferAction(editing.id, "edit", body);
        onSaved(editing.number);
      } else {
        onSaved((await createTransfer(body)).number);
      }
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(onClose)}>
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 liquid-glass">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">{editing ? `Ubah Permintaan ${editing.number}` : "Minta Barang"}</h2>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-danger" aria-label="Tutup">
            <X className="size-5" />
          </button>
        </div>

        <form
          onSubmit={submit}
          // Enter saat mengisi qty / mencari tidak langsung mengirim permintaan.
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") event.preventDefault();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Cabang Peminta</span>
              <select
                value={requester}
                disabled={lockRequester}
                onChange={(event) => {
                  setRequester(event.target.value);
                  if (event.target.value === source) {
                    setSource("");
                    resetPick();
                  }
                }}
                className={fieldClass}
              >
                <option value="">Pilih cabang</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Minta ke Cabang</span>
              <select
                value={source}
                onChange={(event) => {
                  setSource(event.target.value);
                  resetPick();
                }}
                className={fieldClass}
              >
                <option value="">Pilih cabang pemberi</option>
                {branches.filter((branch) => branch.id !== requester).map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Tanggal Permintaan</span>
              <input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Catatan</span>
              <input value={notes} onChange={(event) => setNotes(event.target.value)} className={fieldClass} placeholder="Contoh: dibutuhkan bulan November" />
            </label>
          </div>

          <div className="rounded-2xl border border-border bg-muted/30 p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setCategory(name)}
                    aria-pressed={category === name}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${category === name ? "bg-primary text-primary-foreground" : "border border-border bg-background"}`}
                  >
                    {name}
                    <span className="ml-1.5 opacity-70">{stock.filter((p) => name === "Semua" || p.kind === name).length}</span>
                  </button>
                ))}
              </div>
              <OtherSplitChips category={category} value={split} onChange={(value) => { setSplit(value); }} />
              <div className="relative sm:w-56">
                <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} className={`${fieldClass} py-2 pl-8`} placeholder="Cari barang..." aria-label="Cari barang" />
              </div>
            </div>

            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
              {visible.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {!source ? "Pilih cabang pemberi dulu." : stockLoading ? "Memuat stok…" : "Tidak ada stok tersedia."}
                </p>
              ) : (
                visible.map((product) => {
                  const qty = picked[product.productId] ?? 0;
                  return (
                    <div key={product.productId} className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 ${qty ? "border-primary/60 bg-primary/5" : "border-border bg-background/70"}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{product.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {product.kind} · stok {product.stock} · {product.price > 0 ? rupiah.format(product.price) : "harga belum diisi"}
                        </p>
                      </div>
                      <div className="flex items-center overflow-hidden rounded-xl border border-border bg-background">
                        <button type="button" className="px-2.5 py-2 hover:bg-muted disabled:opacity-40" disabled={!qty} onClick={() => setQty(product, qty - 1)} aria-label={`Kurangi ${product.name}`}>
                          <Minus className="size-3.5" />
                        </button>
                        <input
                          inputMode="numeric"
                          value={qty}
                          onFocus={(event) => event.target.select()}
                          onChange={(event) => setQty(product, Number(event.target.value.replace(/\D/g, "")))}
                          className="w-12 bg-transparent py-1.5 text-center text-sm font-semibold tabular-nums outline-none"
                          aria-label={`Jumlah ${product.name}`}
                        />
                        <button type="button" className="px-2.5 py-2 hover:bg-muted disabled:opacity-40" disabled={qty >= product.stock} onClick={() => setQty(product, qty + 1)} aria-label={`Tambah ${product.name}`}>
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      <p className="w-28 text-right font-mono text-sm font-semibold">{rupiah.format(qty * product.price)}</p>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border p-4">
            {items.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {items.map((item) => (
                  <span key={item.product.productId} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs">
                    {item.product.name} × {item.qty}
                    <button type="button" onClick={() => setQty(item.product, 0)} className="text-danger" aria-label={`Hapus ${item.product.name}`}>
                      <Trash2 className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-end justify-between">
              <p className="text-sm text-muted-foreground">{totalQty} barang</p>
              <p className="font-display text-2xl font-bold tabular-nums">{rupiah.format(total)}</p>
            </div>
          </div>

          {shortage.length > 0 && (
            <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">
              Stok sudah berkurang: {shortage.map((item) => item.name).join(", ")}. Periksa jumlahnya sebelum menyimpan.
            </p>
          )}
          {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={plainButton}>Batal</button>
            <button type="submit" disabled={saving || stockLoading} className={primaryButton}>{saving ? "Menyimpan…" : editing ? "Simpan Perubahan" : "Kirim Permintaan"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DetailModal({ row, onClose }: { row: Transfer; onClose: () => void }) {
  const progress = transferProgress(row);
  const payments = row.payments ?? [];
  const facts: [string, string][] = [
    ["Cabang Peminta", row.requesterName],
    ["Cabang Pemberi", row.sourceName],
    ["Status", row.status],
    ["Tanggal Minta", dateText(row.requestDate)],
    ["Tanggal ACC", dateText(row.approvedDate)],
    ["Tanggal Sampai", dateText(row.arrivalDate)],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(onClose)}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 liquid-glass">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-mono text-base font-semibold">{row.number}</h2>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-danger" aria-label="Tutup">
            <X className="size-5" />
          </button>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 space-y-2 rounded-xl border border-border p-3 text-sm">
          {row.items.map((item) => (
            <p key={item.productId} className="flex justify-between gap-3">
              <span>{item.name} <span className="text-muted-foreground">×{item.qty} @{rupiah.format(item.price)}</span></span>
              <span className="font-mono font-semibold">{rupiah.format(item.qty * item.price)}</span>
            </p>
          ))}
          <p className="flex justify-between border-t border-border pt-2 font-semibold">
            <span>Total</span>
            <span className="font-mono">{rupiah.format(row.total)}</span>
          </p>
        </div>
        {row.status === "Disetujui" && (
          <p className="mt-3 text-sm">
            Terjual {progress.settled}/{progress.qty} · Dibayar {rupiah.format(row.paidAmount)} · Sisa {rupiah.format(progress.outstanding)}
          </p>
        )}
        <PaymentHistory payments={payments} />
        {row.notes && <p className="mt-3 text-sm">Catatan: {row.notes}</p>}
        {row.rejectReason && <p className="mt-2 text-sm text-danger">Alasan ditolak: {row.rejectReason}</p>}
      </div>
    </div>
  );
}

function PaymentHistory({ payments }: { payments: NonNullable<Transfer["payments"]> }) {
  if (payments.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1 rounded-xl border border-border px-3 py-2 text-xs">
      {payments.map((payment, index) => (
        <li key={payment.id || index} className="flex justify-between gap-3">
          <span>
            Ke-{index + 1} · {dateText(payment.date)}
            <span className="ml-1.5 text-muted-foreground">
              {!payment.done ? "belum selesai" : payment.spendPending ? "menunggu konfirmasi Daily Spend" : "sudah di Daily Spend"}
            </span>
          </span>
          <span className="font-mono font-semibold">{rupiah.format(payment.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function ActionModal({
  row,
  type: openedAs,
  onClose,
  onDone,
  onFailed,
}: {
  row: Transfer;
  type: ModalAction;
  onClose: () => void;
  onDone: (type: ModalAction) => void;
  onFailed: () => void;
}) {
  // Dari modal Pembayaran bisa pindah ke konfirmasi batal, lalu kembali.
  const [type, setType] = useState(openedAs);
  const toConfirm = (row.payments ?? []).find((payment) => payment.done && payment.spendPending);
  const [date, setDate] = useState(() =>
    type === "arrival" && row.arrivalDate ? row.arrivalDate : type === "post-spend" && toConfirm ? toConfirm.date : todayInputDate(),
  );
  const [arrival, setArrival] = useState(todayInputDate);
  const [reason, setReason] = useState("");
  const progress = transferProgress(row);
  const pending = (row.payments ?? []).find((payment) => !payment.done);
  const last = (row.payments ?? []).at(-1);
  // Nominal awal = nilai barang yang sudah terjual tapi belum dibayar.
  const [amount, setAmount] = useState(pending?.amount ?? (progress.due || progress.outstanding));
  const after = transferProgress(row, row.paidAmount + amount);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const explanation: Record<ModalAction, string> = {
    approve: `Stok ${row.sourceName} pindah ke ${row.requesterName}.`,
    reject: "Stok tidak berubah.",
    cancel: "Permintaan dibatalkan. Stok tidak berubah.",
    arrival: "Tanggal barang benar-benar sampai di cabang peminta.",
    pay: row.paid
      ? "Movement ini sudah lunas."
      : `Masuk ke Finance Store ${row.sourceName}. Daily Spend ${row.requesterName} baru terisi setelah mereka mengonfirmasi di tab Permintaan.`,
    unpay: `Pembayaran ${last ? `${rupiah.format(last.amount)} tanggal ${dateText(last.date)}` : ""} dihapus dari Finance Store ${row.sourceName}${last?.spendPending ? "" : ` dan Daily Spend ${row.requesterName}`}.`,
    edit: "",
    "post-spend": toConfirm
      ? `${rupiah.format(toConfirm.amount)} akan dicatat sebagai pengeluaran (Movement) di Daily Spend ${row.requesterName}.`
      : "",
    delete:
      row.status === "Disetujui" || row.status === "Diproses"
        ? `Movement ini dihapus permanen. Stok dikembalikan dari ${row.requesterName} ke ${row.sourceName}.`
        : "Permintaan ini dihapus permanen. Stok tidak berubah.",
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (type === "pay" && !pending && (amount <= 0 || amount > progress.outstanding)) {
      setError(`Isi nominal antara 1 dan ${rupiah.format(progress.outstanding)}.`);
      return;
    }
    setSaving(true);
    setError("");
    const body: Record<string, string> =
      type === "post-spend"
        ? { spend_date: date, payment_id: toConfirm?.id ?? "" }
        : type === "approve"
        ? { approved_date: date, arrival_date: arrival }
        : type === "arrival"
          ? { arrival_date: date }
          : type === "pay"
            ? { paid_date: date, amount: String(amount) }
            : type === "reject"
              ? { reason }
              : {};
    try {
      if (type === "delete") await deleteTransfer(row.id);
      else await runTransferAction(row.id, type, body);
      onDone(type);
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
      onFailed();
    }
  };

  const dateLabel =
    type === "approve" ? "Tanggal ACC" : type === "arrival" ? "Tanggal Sampai" : type === "post-spend" ? "Tanggal Daily Spend" : "Tanggal Pembayaran";
  // Sudah lunas: modal hanya menampilkan riwayat dan tombol batal.
  const settledView = type === "pay" && row.paid;
  const hasDate = type === "approve" || type === "arrival" || type === "post-spend" || (type === "pay" && !row.paid);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(onClose)}>
      <div className="w-full max-w-md rounded-2xl p-6 liquid-glass">
        <h2 className="font-display text-lg font-semibold">{ACTION_TITLE[type]}</h2>
        <p className="mt-1 font-mono text-xs text-muted-foreground">{row.number} · {row.requesterName} → {row.sourceName}</p>
        <p className="mt-3 text-sm text-muted-foreground">{explanation[type]}</p>
        {row.notes && <p className="mt-2 text-sm">Catatan: {row.notes}</p>}

        <form onSubmit={submit} className="mt-4 space-y-3">
          {type === "pay" && !row.paid && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2 text-center">
                <p className="rounded-xl bg-muted/50 p-2 text-[11px]">Dikirim<span className="block text-base font-bold">{progress.qty}</span></p>
                <p className="rounded-xl bg-muted/50 p-2 text-[11px]">Terjual<span className="block text-base font-bold">{progress.settled}</span></p>
                <p className="rounded-xl bg-muted/50 p-2 text-[11px]">Sudah dibayar<span className="block text-base font-bold">{progress.paidQty}</span></p>
              </div>
              <label className="block space-y-1.5">
                <span className="font-medium">Nominal Pembayaran</span>
                <input
                  inputMode="numeric"
                  value={amount.toLocaleString("id-ID")}
                  disabled={Boolean(pending)}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setAmount(Number(event.target.value.replace(/\D/g, "")))}
                  className={`${fieldClass} font-mono text-lg font-semibold`}
                />
              </label>
              {!pending && (
                <div className="flex flex-wrap gap-1.5">
                  {progress.due > 0 && (
                    <button type="button" className={smallButton} onClick={() => setAmount(progress.due)}>
                      Sesuai terjual {rupiah.format(progress.due)}
                    </button>
                  )}
                  <button type="button" className={smallButton} onClick={() => setAmount(progress.outstanding)}>
                    Lunasi semua {rupiah.format(progress.outstanding)}
                  </button>
                </div>
              )}
              <p className="rounded-xl border border-border px-3 py-2 text-xs">
                Setelah ini: <b>{after.paidQty}</b> barang dibayar, sisa <b>{after.unpaidQty}</b> barang ({rupiah.format(after.outstanding)}).
              </p>
            </div>
          )}
          {type === "pay" && <PaymentHistory payments={row.payments ?? []} />}
          {hasDate && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">{dateLabel}</span>
              <input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className={fieldClass} />
            </label>
          )}
          {type === "pay" && (row.payments ?? []).length > 0 && (
            <button
              type="button"
              onClick={() => {
                setType("unpay");
                setError("");
              }}
              className="text-xs font-semibold text-danger underline underline-offset-2"
            >
              Batalkan pembayaran terakhir
            </button>
          )}
          {type === "approve" && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Tanggal Barang Sampai</span>
              <input type="date" required value={arrival} onChange={(event) => setArrival(event.target.value)} className={fieldClass} />
            </label>
          )}
          {type === "reject" && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Alasan</span>
              <input value={reason} onChange={(event) => setReason(event.target.value)} className={fieldClass} />
            </label>
          )}

          {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                if (type === openedAs) return onClose();
                setType(openedAs);
                setError("");
              }}
              className={plainButton}
            >
              Kembali
            </button>
            {!settledView && (
              <button type="submit" disabled={saving} className={primaryButton}>
                <Check className="size-4" />
                {saving ? "Memproses…" : "Ya, Lanjutkan"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
