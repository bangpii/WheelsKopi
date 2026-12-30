"use client";

import { useEffect, useState } from "react";
import { Plus, Edit, Trash2, X, History, CreditCard, Globe, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { TablePagination, paginateRows } from "@/components/table-pagination";

const PAGE_SIZE = 8;

interface PaymentMethod {
  id: string;
  name: string;
  status: "Aktif" | "Tidak Aktif";
  createdAt: string;
  history: string[];
}

interface PaymentFormData {
  name: string;
  status: "Aktif" | "Tidak Aktif";
}

const emptyForm: PaymentFormData = { name: "", status: "Aktif" };

export default function PaymentsPage() {
  const { payments, setPayments } = useData();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState<string[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<PaymentMethod | null>(null);
  const { form: formData, setForm: setFormData, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft(emptyForm);
  
  const [viewPayment, setViewPayment] = useState<PaymentMethod | null>(null);

  const loadCatalog = async () => {
    setCatalogLoading(true);
    setCatalogError("");
    try {
      const res = await fetch("/api/catalog/payments", { cache: "no-store" });
      if (!res.ok) throw new Error("Gagal memuat katalog payment.");
      const json = (await res.json()) as { data?: Array<{ name: string }> };
      const names = Array.from(new Set((json.data ?? []).map((x) => x.name).filter(Boolean)));
      setCatalog(names);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : "Gagal memuat katalog payment.");
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  const handleAddClick = () => {
    setEditingPayment(null);
    startCreate(emptyForm);
    setIsModalOpen(true);
  };

  const handleEditClick = (payment: PaymentMethod) => {
    setEditingPayment(payment);
    startEdit({ name: payment.name, status: payment.status });
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    if (confirm("Apakah Anda yakin ingin menghapus alat pembayaran ini?")) {
      setPayments(payments.filter((p) => p.id !== id));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    if (editingPayment) {
      // --- LOGIKA HISTORY EDIT ---
      const changes: string[] = [];

      if (editingPayment.name !== formData.name) changes.push(`Nama: "${editingPayment.name}" -> "${formData.name}"`);

      if (editingPayment.status !== formData.status) changes.push(`Status: "${editingPayment.status}" -> "${formData.status}"`);

      const newHistory = changes.length > 0 
        ? [`[${new Date().toLocaleString()}] Diubah: ${changes.join(", ")}`, ...editingPayment.history]
        : editingPayment.history;

      setPayments(payments.map((p) => p.id === editingPayment.id ? { ...p, ...formData, history: newHistory } : p));
    } else {
      // --- TAMBAH BARU ---
      const newPayment: PaymentMethod = {
        id: Date.now().toString(),
        ...formData,
        createdAt: new Date().toLocaleString(),
        history: ["Dibuat pada " + new Date().toLocaleString()]
      };

      setPayments([...payments, newPayment]);
    }

    setIsModalOpen(false);
    discardDraft();
  };

  const filteredPayments = payments.filter(
    (p) => p.name.toLowerCase().includes(search.toLowerCase())
  );
  const { rows: pagedPayments } = paginateRows(filteredPayments, page, PAGE_SIZE);

  const filteredCatalog = catalog.filter((name) => {
    const q = search.trim().toLowerCase();
    if (q && !name.toLowerCase().includes(q)) return false;
    return !payments.some((p) => p.name.toLowerCase() === name.toLowerCase());
  });

  const addFromCatalog = (name: string) => {
    if (payments.some((p) => p.name.toLowerCase() === name.toLowerCase())) return;
    const stamp = new Date().toLocaleString();
    const newPayment: PaymentMethod = {
      id: `${stamp.replace(/[^0-9]/g, "").slice(-10)}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 16)}`,
      name,
      status: "Aktif",
      createdAt: stamp,
      history: ["Diimpor dari katalog API pada " + stamp],
    };
    setPayments([...payments, newPayment]);
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        
        {/* HEADER */}
        <div>
          <h1 className="text-2xl font-bold text-foreground">Management Payment</h1>
          <p className="text-sm text-muted-foreground mt-1">Kelola metode pembayaran yang tersedia untuk customer.</p>
        </div>

        {/* ACTION BAR */}
        <div className="glow-surface flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/95 p-4 shadow-[0_8px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            {can("payment", "input") && (
              <button onClick={handleAddClick} className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors">
                <Plus className="size-4" /> Tambah Payment
              </button>
            )}
            <button type="button" onClick={() => void loadCatalog()} className="flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors">
              {catalogLoading ? <RefreshCw className="size-4 animate-spin" /> : <Globe className="size-4" />}
              {catalogLoading ? "Memuat API..." : "Refresh Katalog API"}
            </button>
          </div>

          <div className="flex w-full items-center gap-2 text-sm sm:w-auto">
            <span className="text-muted-foreground">Cari:</span>
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} className="field-input w-full sm:w-64" placeholder="Cari metode..." />
          </div>
          </div>

        {/* TABEL PAYMENT */}
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-border/60 bg-muted/25">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Nama Alat Pembayaran</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Status</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Dibuat Pada</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pagedPayments.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-muted/25">
                    <td className="px-5 py-4 font-medium text-foreground flex items-center gap-2">
                      <CreditCard className="size-4 text-primary" /> {p.name}
                    </td>
                    <td className="px-5 py-4">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${p.status === 'Aktif' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-muted-foreground">{p.createdAt}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-center gap-2">
                        {can("payment", "edit") && (
                          <button onClick={() => handleEditClick(p)} className="rounded-lg border border-primary/20 bg-primary-soft/60 p-2 text-primary transition-colors hover:bg-primary hover:text-primary-foreground" title="Edit"><Edit className="size-4" /></button>
                        )}
                        <button onClick={() => setViewPayment(p)} className="rounded-lg bg-warning p-2 text-[#1f1402] hover:bg-warning/90 transition-colors" title="Lihat History"><History className="size-4" /></button>
                        {can("payment", "delete") && (
                          <button onClick={() => handleDelete(p.id)} className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-600 transition-colors hover:bg-red-600 hover:text-white dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-300" title="Hapus"><Trash2 className="size-4" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredPayments.length === 0 && (
                  <tr><td colSpan={4} className="px-5 py-12 text-center text-muted-foreground">Belum ada metode pembayaran. Silakan tambah.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {can("payment", "input") && (
          <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/25 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Katalog Payment (API/Global)</h2>
                <p className="text-xs text-muted-foreground">Pilih lalu tambahkan ke data payment. Tetap bisa tambah manual lewat tombol di atas.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{filteredCatalog.length} tersedia</span>
                {filteredCatalog.length > 0 && (
                  <button type="button" onClick={() => {
                    const existing = new Set(payments.map((p) => p.name.toLowerCase()));
                    const toAdd = filteredCatalog.filter((n) => !existing.has(n.toLowerCase())).map((name) => ({
                      id: Date.now().toString() + Math.random().toString(36).slice(2,7),
                      name, status: "Aktif" as const, createdAt: new Date().toLocaleString(),
                      history: ["Diimpor dari katalog API pada " + new Date().toLocaleString()],
                    }));
                    if (toAdd.length) setPayments([...payments, ...toAdd]);
                  }} className="rounded-lg border border-primary/30 bg-primary-soft/40 px-2.5 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary-soft">Tambah semua</button>
                )}
              </div>
            </div>
            <div className="max-h-72 overflow-auto p-4">
              {catalogError && <p className="mb-3 text-xs text-red-600">{catalogError}</p>}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredCatalog.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => addFromCatalog(name)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left text-sm hover:border-primary/40 hover:bg-primary-soft/30"
                  >
                    <span className="truncate">{name}</span>
                    <Plus className="size-3.5 shrink-0 text-primary" />
                  </button>
                ))}
                {!catalogLoading && filteredCatalog.length === 0 && (
                  <p className="text-sm text-muted-foreground">Semua katalog sudah ditambahkan / tidak ada hasil.</p>
                )}
                {catalogLoading && <p className="text-sm text-muted-foreground">Memuat katalog...</p>}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL CREATE / EDIT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsModalOpen(false); })}>
          <div className="w-full max-w-md rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">{editingPayment ? "Edit Payment" : "Tambah Payment Baru"}</h2>
              <button onClick={() => { discardDraft(); setIsModalOpen(false); }} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Pilih dari Katalog API (opsional)</label>
                <select
                  value=""
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value) setFormData({ ...formData, name: value });
                  }}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all"
                >
                  <option value="">{catalogLoading ? "Memuat katalog..." : "Pilih metode dari API/global"}</option>
                  {catalog.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Sumber: katalog API global. Anda tetap bisa ketik manual / ubah nama sebelum simpan.
                </p>
                {catalogError && <p className="mt-1 text-[11px] text-red-600">{catalogError}</p>}
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Nama Alat Pembayaran</label>
                <input required type="text" value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="Cth: Cash, OVO, QRIS..." />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Status</label>
                <select value={formData.status} onChange={(e) => setFormData({...formData, status: e.target.value === "Aktif" ? "Aktif" : "Tidak Aktif"})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all">
                  <option value="Aktif">Aktif</option>
                  <option value="Tidak Aktif">Tidak Aktif</option>
                </select>
              </div>
              
              <div className="mt-8 flex justify-end gap-3">
                <button type="button" onClick={() => { discardDraft(); setIsModalOpen(false); }} className="rounded-lg px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors">Batal</button>
                <button type="submit" className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-sm">Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL HISTORY */}
      {viewPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setViewPayment(null))}>
          <div className="w-full max-w-md rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground flex items-center gap-2"><History className="size-6"/> History Payment</h2>
              <button onClick={() => setViewPayment(null)} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>
            
            <div className="mb-6 text-sm bg-muted/30 p-4 rounded-xl border border-border text-foreground space-y-2">
              <p><strong className="text-muted-foreground">Nama:</strong> {viewPayment.name}</p>
              <p><strong className="text-muted-foreground">Status:</strong> {viewPayment.status}</p>
              <p><strong className="text-muted-foreground">Dibuat:</strong> {viewPayment.createdAt}</p>
            </div>

            <div className="rounded-xl bg-primary-soft p-4 border border-primary/20 max-h-60 overflow-y-auto">
              <h3 className="font-semibold mb-2 text-sm text-accent-foreground flex items-center gap-2"><History className="size-4"/> Riwayat Perubahan</h3>
              <ul className="list-disc list-inside text-xs space-y-1 text-accent-foreground/80">
                {viewPayment.history.map((hist, index) => (
                  <li key={index}>{hist}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
