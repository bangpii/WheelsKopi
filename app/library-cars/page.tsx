"use client";

import { useState } from "react";
import { Plus, Edit, Trash2, X, Search } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { useBranchOptions } from "@/lib/use-branch-options";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";

interface CarData {
  id: string;
  merk: string;
  type: string;
  pcd: string;
  cb: string;
  et: string;
  sizeBan: string; 
  sizeVelg: string; 
  createdAt: string;
  history: string[];
}

const emptyForm = {
  merk: "", type: "", pcd: "", cb: "", et: "", sizeBan: "", sizeVelg: ""
};

export default function LibraryCarsPage() {
  // PERBAIKAN: Gunakan array kosong jika initialCars tidak ada
  const { libraryCars: cars, setLibraryCars: setCars } = useData();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("All");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCar, setEditingCar] = useState<CarData | null>(null);
  
  const { form: formData, setForm: setFormData, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft(emptyForm);
  
  const handleAddClick = () => {
    setEditingCar(null);
    startCreate(emptyForm);
    setIsModalOpen(true);
  };

  const handleEditClick = (car: CarData) => {
    setEditingCar(car);
    startEdit({
      merk: car.merk, type: car.type, pcd: car.pcd, cb: car.cb, et: car.et,
      sizeBan: car.sizeBan, sizeVelg: car.sizeVelg
    });
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    if (confirm("Apakah Anda yakin ingin menghapus data mobil ini?")) {
      setCars(cars.filter((c) => c.id !== id));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    if (editingCar) {
      // --- LOGIKA HISTORY EDIT ---
      const changes: string[] = [];

      if (editingCar.merk !== formData.merk) changes.push(`Merk: "${editingCar.merk}" -> "${formData.merk}"`);

      if (editingCar.type !== formData.type) changes.push(`Type: "${editingCar.type}" -> "${formData.type}"`);

      if (editingCar.pcd !== formData.pcd) changes.push(`Pcd: "${editingCar.pcd}" -> "${formData.pcd}"`);

      if (editingCar.cb !== formData.cb) changes.push(`Cb: "${editingCar.cb}" -> "${formData.cb}"`);

      if (editingCar.et !== formData.et) changes.push(`Et: "${editingCar.et}" -> "${formData.et}"`);

      if (editingCar.sizeBan !== formData.sizeBan) changes.push(`Size Ban: Diperbarui`);

      if (editingCar.sizeVelg !== formData.sizeVelg) changes.push(`Size Velg: Diperbarui`);

      const newHistory = changes.length > 0 
        ? [`[${new Date().toLocaleString()}] Diubah: ${changes.join(", ")}`, ...editingCar.history]
        : editingCar.history;

      setCars(cars.map((c) => c.id === editingCar.id ? { ...c, ...formData, history: newHistory } : c));
    } else {
      // --- TAMBAH BARU ---
      const newCar: CarData = {
        id: Date.now().toString(),
        ...formData,
        createdAt: new Date().toLocaleString(),
        history: ["Dibuat pada " + new Date().toLocaleString()]
      };

      setCars([...cars, newCar]);
    }

    setIsModalOpen(false);
    discardDraft();
  };

  const branchOptions = useBranchOptions();

  const filteredCars = cars.filter(
    (c) => {
      const matchSearch = c.merk.toLowerCase().includes(search.toLowerCase()) || c.type.toLowerCase().includes(search.toLowerCase());
      const matchBranch = branch === "All";
      return matchSearch && matchBranch;
    },
  );

  // Fungsi untuk merender teks multi-baris menjadi list
  const renderMultiline = (text: string) => {
    if (!text) return <span className="text-muted-foreground italic">-</span>;

    return (
      <ul className="space-y-1 text-xs text-muted-foreground">
        {text.split("\n").map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    );
  };

  return (
    <AppShell>
      <div className="w-full space-y-6">
        
        {/* HEADER */}
        <div>
          <h1 className="text-2xl font-bold text-foreground">Management Library Cars</h1>
          <p className="text-sm text-muted-foreground mt-1">Kelola data mobil dan ukuran ban/velg yang kompatibel.</p>
        </div>

        {/* ACTION BAR */}
        <div className="glow-surface flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/95 p-4 shadow-[0_8px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex shrink-0 gap-2">
            {can("library", "input") && (
              <button onClick={handleAddClick} className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 transition-colors shadow-sm">
                <Plus className="size-4" /> Create
              </button>
            )}
            <button className="flex items-center gap-2 rounded-lg border border-primary bg-background px-4 py-2 text-sm font-medium text-primary hover:bg-primary-soft transition-colors">
              <Search className="size-4" /> Search Detail
            </button>
          </div>
          
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-1 sm:flex-row sm:items-center">
            <div className="flex w-full items-center gap-2 text-sm sm:w-auto">
              <span className="text-muted-foreground">Cari:</span>
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} className="field-input w-full sm:w-64" placeholder="Merk atau tipe mobil..." />
            </div>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="field-select w-full sm:ml-auto sm:w-64"
            >
              <option value="All">Semua Cabang</option>
              {branchOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          </div>

        {/* TABEL CAR */}
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="border-b border-border/60 bg-muted/25">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Merk</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Type</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Pcd</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Cb</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Et</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground w-48">Size Ban</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground w-48">Size Velg</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {filteredCars.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-muted/25">
                    <td className="px-4 py-4 font-medium text-foreground align-top">{c.merk}</td>
                    <td className="px-4 py-4 text-muted-foreground align-top">{c.type}</td>
                    <td className="px-4 py-4 text-muted-foreground align-top">{c.pcd}</td>
                    <td className="px-4 py-4 text-muted-foreground align-top">{c.cb}</td>
                    <td className="px-4 py-4 text-muted-foreground align-top">{c.et}</td>
                    <td className="px-4 py-4 align-top border-l border-border/50">{renderMultiline(c.sizeBan)}</td>
                    <td className="px-4 py-4 align-top border-l border-border/50">{renderMultiline(c.sizeVelg)}</td>
                    <td className="px-4 py-4 align-top">
                      <div className="flex justify-center gap-2">
                        {can("library", "edit") && (
                          <button onClick={() => handleEditClick(c)} className="rounded bg-green-500 p-1.5 text-white hover:bg-green-600 transition-colors" title="Edit">
                            <Edit className="size-4" />
                          </button>
                        )}
                        {can("library", "delete") && (
                          <button onClick={() => handleDelete(c.id)} className="rounded bg-red-500 p-1.5 text-white hover:bg-red-600 transition-colors" title="Hapus">
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredCars.length === 0 && (
                  <tr><td colSpan={8} className="px-5 py-12 text-center text-muted-foreground">Belum ada data mobil. Silakan klik &ldquo;Create&rdquo;.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* MODAL CREATE / EDIT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsModalOpen(false); })}>
          <div className="w-full max-w-3xl rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] max-h-[90vh] overflow-y-auto liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">{editingCar ? "Edit Library Car" : "Tambah Data Mobil"}</h2>
              <button onClick={() => { discardDraft(); setIsModalOpen(false); }} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              {/* Baris 1: Detail Mobil */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Merk</label>
                  <input required type="text" value={formData.merk} onChange={(e) => setFormData({...formData, merk: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="Honda" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Type</label>
                  <input required type="text" value={formData.type} onChange={(e) => setFormData({...formData, type: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="Brio" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Pcd</label>
                  <input type="text" value={formData.pcd} onChange={(e) => setFormData({...formData, pcd: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="4x100" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Cb</label>
                  <input type="text" value={formData.cb} onChange={(e) => setFormData({...formData, cb: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="-" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Et</label>
                  <input type="text" value={formData.et} onChange={(e) => setFormData({...formData, et: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="-" />
                </div>
              </div>

              {/* Baris 2: Size Ban & Velg (Textarea Multi-line) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Size Ban (Pisahkan dengan Enter)</label>
                  <textarea required value={formData.sizeBan} onChange={(e) => setFormData({...formData, sizeBan: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all font-mono text-sm leading-relaxed" rows={6} placeholder="1. 175/65 r14&#10;2. 195/55 r15" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Size Velg (Pisahkan dengan Enter)</label>
                  <textarea required value={formData.sizeVelg} onChange={(e) => setFormData({...formData, sizeVelg: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all font-mono text-sm leading-relaxed" rows={6} placeholder="1. 175/65 r14&#10;2. 195/55 r15" />
                </div>
              </div>
              
              <div className="mt-8 flex justify-end gap-3 border-t border-border pt-6">
                <button type="button" onClick={() => { discardDraft(); setIsModalOpen(false); }} className="rounded-lg px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors">Batal</button>
                <button type="submit" className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-primary/90 transition-colors shadow-sm">Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
