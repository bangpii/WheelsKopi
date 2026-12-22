"use client";

import { useState } from "react";
import { Plus, Edit, Trash2, X } from "lucide-react";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { AppShell } from "@/components/app-shell";
import { CarCombobox } from "@/components/car-combobox";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { joinCarText, splitCarText } from "@/lib/car-catalog";

interface CarData {
  id: string;
  merk: string;
  type: string;
  noPolisi?: string;
  pcd: string;
  cb: string;
  et: string;
  sizeBan: string;
  sizeVelg: string;
  createdAt: string;
  history: string[];
}

/** Jumlah baris tabel per halaman. */
const PAGE_SIZE = 8;

/** Form hanya Merek / Jenis Mobil dan No Polisi. */
const emptyForm = {
  car: "", noPolisi: ""
};

export default function LibraryCarsPage() {
  // PERBAIKAN: Gunakan array kosong jika initialCars tidak ada
  const { libraryCars: cars, setLibraryCars: setCars } = useData();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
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
      car: joinCarText(car.merk, car.type),
      noPolisi: car.noPolisi || "",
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

    // "Toyota Avanza" => merek "Toyota", type "Avanza" (disimpan seperti data lama).
    const { merk, type } = splitCarText(formData.car);
    const noPolisi = formData.noPolisi.trim().toUpperCase();

    if (editingCar) {
      // --- LOGIKA HISTORY EDIT ---
      const changes: string[] = [];

      if (editingCar.merk !== merk) changes.push(`Merk: "${editingCar.merk}" -> "${merk}"`);

      if (editingCar.type !== type) changes.push(`Type: "${editingCar.type}" -> "${type}"`);
      if ((editingCar.noPolisi || "") !== noPolisi) changes.push(`No Polisi: "${editingCar.noPolisi || "-"}" -> "${noPolisi || "-"}"`);

      const newHistory = changes.length > 0
        ? [`[${new Date().toLocaleString()}] Diubah: ${changes.join(", ")}`, ...editingCar.history]
        : editingCar.history;

      // Field lain (pcd, cb, et, size ban/velg) tidak disentuh.
      setCars(cars.map((c) => c.id === editingCar.id ? { ...c, merk, type, noPolisi, history: newHistory } : c));
    } else {
      // --- TAMBAH BARU ---
      const newCar: CarData = {
        id: Date.now().toString(),
        merk,
        type,
        noPolisi,
        pcd: "",
        cb: "",
        et: "",
        sizeBan: "",
        sizeVelg: "",
        createdAt: new Date().toLocaleString(),
        history: ["Dibuat pada " + new Date().toLocaleString()]
      };

      setCars([...cars, newCar]);
    }

    setIsModalOpen(false);
    discardDraft();
  };

  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();

  const filteredCars = cars.filter(
    (c) => {
      const q = search.toLowerCase();
      const matchSearch = c.merk.toLowerCase().includes(q) || c.type.toLowerCase().includes(q) || joinCarText(c.merk, c.type).toLowerCase().includes(q) || (c.noPolisi || "").toLowerCase().includes(q);
      // library cars saat ini master/global; filter cabang dipertahankan untuk UX tapi tidak menyembunyikan data global.
      const matchBranch = branch === "All" || branch !== "All";
      return matchSearch && matchBranch;
    },
  );

  // Pagination tabel: halaman otomatis menyesuaikan bila data berkurang (mis. setelah hapus).
  const { page: currentPage, rows: pagedCars } = paginateRows(filteredCars, page, PAGE_SIZE);

  return (
    <AppShell>
      <div className="w-full space-y-6">

        {/* HEADER */}
        <div>
          <h1 className="text-2xl font-bold text-foreground">Management Library Cars</h1>
          <p className="text-sm text-muted-foreground mt-1">Daftar mobil customer. Data masuk otomatis dari Sellout (merek dan no polisi).</p>
        </div>

        {/* ACTION BAR */}
        <div className="glow-surface flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/95 p-4 shadow-[0_8px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex shrink-0 flex-wrap gap-2">
            {can("library", "input") && (
              <button onClick={handleAddClick} className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 transition-colors shadow-sm">
                <Plus className="size-4" /> Create
              </button>
            )}
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-1 sm:flex-row sm:items-center">
            <div className="flex w-full items-center gap-2 text-sm sm:w-auto">
              <span className="text-muted-foreground">Cari:</span>
              <input type="text" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="field-input w-full sm:w-64" placeholder="Merek / no polisi..." />
            </div>
            <span className="text-xs text-muted-foreground sm:ml-2">Total: {filteredCars.length} data</span>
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

        {/* TABEL CAR */}
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-border/60 bg-muted/25">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Merek</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">No Polisi</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Created At</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pagedCars.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-muted/25">
                    <td className="px-5 py-4 font-medium text-foreground align-top">{joinCarText(c.merk, c.type) || "-"}</td>
                    <td className="px-5 py-4 font-mono text-muted-foreground align-top">{c.noPolisi || "-"}</td>
                    <td className="px-5 py-4 text-muted-foreground align-top">{c.createdAt || "-"}</td>
                    <td className="px-5 py-4 align-top">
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
                  <tr><td colSpan={4} className="px-5 py-12 text-center text-muted-foreground">Belum ada data mobil. Data masuk otomatis dari Sellout, atau klik &ldquo;Create&rdquo;.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredCars.length} onPageChange={setPage} />
        </div>
      </div>

      {/* MODAL CREATE / EDIT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsModalOpen(false); })}>
          <div className="w-full max-w-lg rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] max-h-[90vh] overflow-y-auto liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">{editingCar ? "Edit Library Car" : "Tambah Data Mobil"}</h2>
              <button onClick={() => { discardDraft(); setIsModalOpen(false); }} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              <div className="space-y-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Merek / Jenis Mobil</label>
                  <CarCombobox
                    required
                    value={formData.car}
                    onChange={(car) => setFormData((current) => ({ ...current, car }))}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all"
                    placeholder="Ketik untuk mencari, mis. Toyota Avanza"
                  />
                  <p className="mt-1 text-[11px] text-muted-foreground">Pilih dari katalog global atau ketik manual.</p>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">No Polisi</label>
                  <input type="text" value={formData.noPolisi} onChange={(e) => setFormData((current) => ({ ...current, noPolisi: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono uppercase text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="BK 1234 AB" />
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