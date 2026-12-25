"use client";

import { useState } from "react";
import { Plus, Edit, Trash2, X, History, Wrench } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { TablePagination, paginateRows } from "@/components/table-pagination";

interface Service {
  id: string;
  name: string;
  serviceValue: number;
  mechanicBonus?: number;
  createdAt: string;
  history: string[];
}

const emptyForm = { name: "", serviceValue: "", mechanicBonus: "" };

const PAGE_SIZE = 8;

export default function ServicesPage() {
  // PERBAIKAN: Gunakan array kosong jika initialServices tidak ada
  const { services, setServices } = useData();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("All");
  const [page, setPage] = useState(1);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const { form: formData, setForm: setFormData, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft(emptyForm);
  
  const [viewService, setViewService] = useState<Service | null>(null);

  const handleAddClick = () => {
    setEditingService(null);
    startCreate(emptyForm);
    setIsModalOpen(true);
  };

  const handleEditClick = (service: Service) => {
    setEditingService(service);
    startEdit({ name: service.name, serviceValue: service.serviceValue.toString(), mechanicBonus: String(service.mechanicBonus || "") });
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    if (confirm("Apakah Anda yakin ingin menghapus service ini?")) {
      setServices(services.filter((s) => s.id !== id));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    if (editingService) {
      // --- LOGIKA HISTORY EDIT ---
      const changes: string[] = [];

      if (editingService.name !== formData.name) changes.push(`Nama: "${editingService.name}" -> "${formData.name}"`);

      if (editingService.serviceValue !== Number(formData.serviceValue)) changes.push(`Harga: Rp ${editingService.serviceValue.toLocaleString()} -> Rp ${Number(formData.serviceValue).toLocaleString()}`);

      if ((editingService.mechanicBonus ?? 0) !== Number(formData.mechanicBonus)) changes.push(`Bonus: Rp ${(editingService.mechanicBonus ?? 0).toLocaleString()} -> Rp ${Number(formData.mechanicBonus).toLocaleString()}`);

      const newHistory = changes.length > 0 
        ? [`[${new Date().toLocaleString()}] Diubah: ${changes.join(", ")}`, ...editingService.history]
        : editingService.history;

      setServices(services.map((s) => s.id === editingService.id ? { ...s, name: formData.name, serviceValue: Number(formData.serviceValue), mechanicBonus: Number(formData.mechanicBonus) || 0, history: newHistory } : s));
    } else {
      // --- TAMBAH BARU ---
      const newService: Service = {
        id: Date.now().toString(),
        name: formData.name,
        serviceValue: Number(formData.serviceValue),
        mechanicBonus: Number(formData.mechanicBonus) || 0,
        createdAt: new Date().toLocaleString(),
        history: ["Dibuat pada " + new Date().toLocaleString()]
      };

      setServices([...services, newService]);
    }

    setIsModalOpen(false);
    discardDraft();
  };

  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();

  const filteredServices = services.filter(
    (s) => {
      const matchSearch = s.name.toLowerCase().includes(search.toLowerCase());
      const matchBranch = branch === "All";
      return matchSearch && matchBranch;
    },
  );

  const { page: currentPage, rows: pagedServices } = paginateRows(filteredServices, page, PAGE_SIZE);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        
        {/* HEADER */}
        <div>
          <h1 className="text-2xl font-bold text-foreground">Management Service</h1>
          <p className="text-sm text-muted-foreground mt-1">Kelola jenis layanan servis dan harga yang ditawarkan toko.</p>
        </div>

        {/* ACTION BAR */}
        <div className="glow-surface flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/95 p-4 shadow-[0_8px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="sm:shrink-0">
            {can("service", "input") && (
              <button onClick={handleAddClick} className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 transition-colors shadow-sm">
                <Plus className="size-4" /> Create
              </button>
            )}
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-1 sm:flex-row sm:items-center">
            <div className="flex w-full items-center gap-2 text-sm sm:w-auto">
              <span className="text-muted-foreground">Search:</span>
              <input type="text" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="field-input w-full sm:w-64" placeholder="Cari service..." />
            </div>
            {showBranchFilter && (
              <select
                value={branch}
                onChange={(e) => { setBranch(e.target.value); setPage(1); }}
                className="field-select w-full sm:ml-auto sm:w-64"
              >
                <option value="All">Semua Cabang</option>
                {branchOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}
          </div>
          </div>

        {/* TABEL SERVICE */}
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-border/60 bg-muted/25">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Name</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Service Value</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Bonus Mekanik</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Created At</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pagedServices.map((s) => (
                  <tr key={s.id} className="transition-colors hover:bg-muted/25">
                    <td className="px-5 py-4 font-medium text-foreground flex items-center gap-2">
                      <Wrench className="size-4 text-primary" /> {s.name}
                    </td>
                    <td className="px-5 py-4 text-muted-foreground tabular-nums">
                      Rp {s.serviceValue.toLocaleString()}
                    </td>
                    <td className="px-5 py-4 text-muted-foreground tabular-nums">
                      Rp {(s.mechanicBonus ?? 0).toLocaleString()}
                    </td>
                    <td className="px-5 py-4 text-xs text-muted-foreground">{s.createdAt}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-center gap-2">
                        {can("service", "edit") && (
                          <button onClick={() => handleEditClick(s)} className="rounded-lg bg-green-500 p-1.5 text-white hover:bg-green-600 transition-colors" title="Edit">
                            <Edit className="size-4" />
                          </button>
                        )}
                        <button onClick={() => setViewService(s)} className="rounded-lg bg-yellow-500 p-1.5 text-white hover:bg-yellow-600 transition-colors" title="History">
                          <History className="size-4" />
                        </button>
                        {can("service", "delete") && (
                          <button onClick={() => handleDelete(s.id)} className="rounded-lg bg-red-500 p-1.5 text-white hover:bg-red-600 transition-colors" title="Hapus">
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredServices.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-12 text-center text-muted-foreground">Belum ada data service. Silakan klik &ldquo;Create&rdquo;.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredServices.length} onPageChange={setPage} />
        </div>
      </div>

      {/* MODAL CREATE / EDIT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsModalOpen(false); })}>
          <div className="w-full max-w-md rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">{editingService ? "Edit Service" : "Tambah Service Baru"}</h2>
              <button onClick={() => { discardDraft(); setIsModalOpen(false); }} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Nama Service</label>
                <input required type="text" value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="Cth: Spooring, Balancing..." />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Service Value (Harga)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">Rp</span>
                  <input required type="number" value={formData.serviceValue} onChange={(e) => setFormData({...formData, serviceValue: e.target.value})} className="w-full rounded-lg border border-border bg-background pl-10 pr-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="0" />
                </div>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Bonus Mekanik (per pengerjaan)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">Rp</span>
                  <input type="number" min="0" value={formData.mechanicBonus ?? ""} onChange={(e) => setFormData({...formData, mechanicBonus: e.target.value})} className="w-full rounded-lg border border-border bg-background pl-10 pr-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="0" />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Cth: Spooring 7000, Spooring Balancing 15000. Di luar gaji pokok.</p>
              </div>

              <div className="mt-8 flex justify-end gap-3">
                <button type="button" onClick={() => { discardDraft(); setIsModalOpen(false); }} className="rounded-lg px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors">Batal</button>
                <button type="submit" className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-primary/90 transition-colors shadow-sm">Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL HISTORY */}
      {viewService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setViewService(null))}>
          <div className="w-full max-w-md rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground flex items-center gap-2"><History className="size-6"/> History Service</h2>
              <button onClick={() => setViewService(null)} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>
            
            <div className="mb-6 text-sm bg-muted/30 p-4 rounded-xl border border-border text-foreground space-y-2">
              <p><strong className="text-muted-foreground">Nama:</strong> {viewService.name}</p>
              <p><strong className="text-muted-foreground">Harga:</strong> Rp {viewService.serviceValue.toLocaleString()}</p>
              <p><strong className="text-muted-foreground">Bonus Mekanik:</strong> Rp {(viewService.mechanicBonus ?? 0).toLocaleString()}</p>
              <p><strong className="text-muted-foreground">Dibuat:</strong> {viewService.createdAt}</p>
            </div>

            <div className="rounded-xl bg-primary-soft p-4 border border-primary/20 max-h-60 overflow-y-auto">
              <h3 className="font-semibold mb-2 text-sm text-accent-foreground flex items-center gap-2"><History className="size-4"/> Riwayat Perubahan</h3>
              <ul className="list-disc list-inside text-xs space-y-1 text-accent-foreground/80">
                {viewService.history.map((hist, index) => (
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