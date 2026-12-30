"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Plus, Edit, Trash2, X, History, Upload, Building2, User, FileText, Download, ExternalLink, Contact } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { SupplierProfileModal } from "@/components/suppliers/supplier-profile-modal";
import { SupplierTermsFields } from "@/components/suppliers/terms-fields";
import type { SupplierTerms } from "@/lib/master-data";
import { rupiah } from "@/lib/dashboard-data";
import { billSummary, ordersOfSupplier, supplierKinds } from "@/lib/supplier-billing";
import { fetchJson, isApiMode } from "@/lib/api";
import { mapPurchaseOrderFromApi, mapSupplierFromApi } from "@/lib/api-sync";

const PAGE_SIZE = 8;

interface SupplierData {
  id: string;
  tipe: "Perorangan" | "Badan Usaha";
  name: string;
  contactPerson: string;
  email: string;
  primaryPhone: string;
  phone: string;
  fileDokumen: string; // Menyimpan nama file KTP/NPWP
  /** Isi file (data URL) agar bisa dipratinjau. Supplier lama hanya punya nama file. */
  fileDokumenData?: string;
  terms?: SupplierTerms;
  createdAt: string;
  history: string[];
}

interface SupplierFormData {
  tipe: "Perorangan" | "Badan Usaha";
  name: string;
  contactPerson: string;
  email: string;
  primaryPhone: string;
  phone: string;
  fileDokumen: string;
  fileDokumenData: string;
  terms: SupplierTerms;
}

const emptyForm: SupplierFormData = {
  tipe: "Perorangan",
  name: "",
  contactPerson: "",
  email: "",
  primaryPhone: "",
  phone: "",
  fileDokumen: "",
  fileDokumenData: "",
  terms: {}
};

const MAX_IMAGE_SIZE = 1400;

const MAX_PDF_BYTES = 1.5 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("File tidak dapat dibaca."));
    reader.readAsDataURL(file);
  });
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("File gambar tidak dapat dibaca."));
    };

    image.src = url;
  });
}

// Gambar dikecilkan & dikompres agar tidak memenuhi kuota localStorage (±5 MB per browser).
async function compressImage(file: File): Promise<string> {
  const image = await loadImage(file);
  const longest = Math.max(image.naturalWidth, image.naturalHeight);

  if (!longest) throw new Error("File gambar tidak valid.");

  const scale = Math.min(1, MAX_IMAGE_SIZE / longest);
  const canvas = document.createElement("canvas");

  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);

  const context = canvas.getContext("2d");

  if (!context) throw new Error("Browser tidak mendukung pemrosesan gambar.");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL("image/jpeg", 0.82);
}

async function readDocument(file: File): Promise<string> {
  if (file.type.startsWith("image/")) return compressImage(file);

  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error("Ukuran PDF maksimal 1,5 MB. Kompres PDF atau upload dalam bentuk gambar.");
    }

    return readFileAsDataUrl(file);
  }

  throw new Error("Format file harus gambar (JPG/PNG) atau PDF.");
}

function dataUrlToBlobUrl(dataUrl: string): string {
  const [header, body = ""] = dataUrl.split(",");
  const mime = header.match(/^data:(.*?);base64$/)?.[1] ?? "application/octet-stream";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

interface DetailFieldProps {
  label: string;
  className?: string;
  children: ReactNode;
}

function DetailField({ label, className, children }: DetailFieldProps) {
  return (
    <div className={`rounded-xl border border-border bg-background/50 px-3 py-2 ${className ?? ""}`.trim()}>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-1 break-words text-sm font-medium">{children}</div>
    </div>
  );
}

interface HistoryEntry {
  time: string;
  text: string;
}

// Riwayat disimpan sebagai "[waktu] keterangan"; pisahkan agar waktu bisa tampil terpisah.
function splitHistory(entry: string): HistoryEntry {
  const match = entry.match(/^\[(.+?)\]\s*(.*)$/);

  if (!match) return { time: "", text: entry };

  return { time: match[1], text: match[2] };
}

interface DocumentPreviewProps {
  name: string;
  data?: string;
  label: string;
}

function DocumentPreview({ name, data, label }: DocumentPreviewProps) {
  const isImage = Boolean(data?.startsWith("data:image/"));
  const blobUrl = useMemo(() => {
    if (!data) return "";
    try {
      return dataUrlToBlobUrl(data);
    } catch {
      return "";
    }
  }, [data]);

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  if (!name) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-background/50 px-4 py-8 text-center text-sm italic text-muted-foreground">
        Belum ada dokumen yang diupload.
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-background/50 px-4 py-8 text-center">
        <FileText className="size-8 text-muted-foreground" />
        <p className="break-all text-sm font-medium">{name}</p>
        <p className="max-w-sm text-xs leading-5 text-muted-foreground">
          Pratinjau tidak tersedia karena dokumen ini diupload sebelum fitur pratinjau ada (hanya nama file yang tersimpan). Edit supplier lalu upload ulang {label} untuk menampilkannya.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background/50">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="flex min-w-0 items-center gap-2 text-xs font-medium">
          <FileText className="size-4 shrink-0 text-primary" />
          <span className="truncate">{name}</span>
        </span>
        <div className="flex gap-2">
          {blobUrl && (
            <a href={blobUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted">
              <ExternalLink className="size-3.5" /> Buka
            </a>
          )}
          <a href={data} download={name} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted">
            <Download className="size-3.5" /> Unduh
          </a>
        </div>
      </div>

      {isImage ? (
        <div className="flex max-h-[55vh] justify-center overflow-auto bg-muted/30 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL dari upload user, tidak bisa lewat next/image */}
          <img src={data} alt={`${label} - ${name}`} className="h-auto max-w-full rounded-lg object-contain" />
        </div>
      ) : blobUrl ? (
        <iframe src={blobUrl} title={`${label} - ${name}`} className="h-[55vh] w-full bg-white" />
      ) : null}
    </div>
  );
}

export default function SuppliersPage() {
  const { suppliers, setSuppliers, purchaseOrders, stores } = useData();
  const [profileId, setProfileId] = useState("");
  const can = useCan();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierData | null>(null);

  const { form: formData, setForm: setFormData, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft(emptyForm);

  const [viewSupplier, setViewSupplier] = useState<SupplierData | null>(null);
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("All");

  const handleAddClick = () => {
    setEditingSupplier(null);
    startCreate(emptyForm);
    setIsModalOpen(true);
  };

  const handleEditClick = (supplier: SupplierData) => {
    setEditingSupplier(supplier);
    startEdit({
      tipe: supplier.tipe,
      name: supplier.name, 
      contactPerson: supplier.contactPerson, 
      email: supplier.email, 
      primaryPhone: supplier.primaryPhone, 
      phone: supplier.phone,
      fileDokumen: supplier.fileDokumen || "",
      fileDokumenData: supplier.fileDokumenData ?? "",
      terms: supplier.terms ?? {}
    });
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    const target = suppliers.find((s: SupplierData) => s.id === id);
    const linkedPO = purchaseOrders.filter((po) => po.supplierId === id || (target && po.supplier?.trim().toLowerCase() === target.name.trim().toLowerCase()));
    if (linkedPO.length > 0) {
      window.alert(`Tidak bisa hapus supplier "${target?.name ?? ""}" karena masih dipakai ${linkedPO.length} PO/tagihan. Selesaikan atau pindahkan PO dulu.`);
      return;
    }
    if (confirm("Apakah Anda yakin ingin menghapus supplier ini?")) {
      setSuppliers(suppliers.filter((s: SupplierData) => s.id !== id)); 
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    const supplierData: SupplierData = {
      id: editingSupplier ? editingSupplier.id : Date.now().toString(),
      tipe: formData.tipe,
      name: formData.name,
      contactPerson: formData.contactPerson,
      email: formData.email,
      primaryPhone: formData.primaryPhone,
      phone: formData.phone,
      fileDokumen: formData.fileDokumen,
      fileDokumenData: formData.fileDokumenData || undefined,
      terms: formData.terms,
      createdAt: editingSupplier ? editingSupplier.createdAt : new Date().toLocaleString(),
      history: editingSupplier ? editingSupplier.history : ["Dibuat pada " + new Date().toLocaleString()],
    };

    if (editingSupplier) {
      const changes: string[] = [];

      if (editingSupplier.name !== formData.name) changes.push(`Nama: "${editingSupplier.name}" -> "${formData.name}"`);

      if (editingSupplier.tipe !== formData.tipe) changes.push(`Tipe: "${editingSupplier.tipe}" -> "${formData.tipe}"`);

      if (editingSupplier.contactPerson !== formData.contactPerson) changes.push(`Contact Person: "${editingSupplier.contactPerson}" -> "${formData.contactPerson}"`);

      if (editingSupplier.email !== formData.email) changes.push(`Email: "${editingSupplier.email}" -> "${formData.email}"`);

      if (editingSupplier.primaryPhone !== formData.primaryPhone) changes.push(`Primary Phone: "${editingSupplier.primaryPhone}" -> "${formData.primaryPhone}"`);

      if (editingSupplier.phone !== formData.phone) changes.push(`Phone: "${editingSupplier.phone}" -> "${formData.phone}"`);

      if (editingSupplier.fileDokumen !== formData.fileDokumen || (editingSupplier.fileDokumenData ?? "") !== formData.fileDokumenData) changes.push(`Dokumen: Diperbarui`);

      if (JSON.stringify(editingSupplier.terms ?? {}) !== JSON.stringify(formData.terms ?? {})) changes.push(`Kategori/diskon/tenor: Diperbarui`);

      if (changes.length > 0) {
        supplierData.history = [`[${new Date().toLocaleString()}] Diubah: ${changes.join(", ")}`, ...supplierData.history];
      }

      setSuppliers(suppliers.map((s: SupplierData) => s.id === editingSupplier.id ? supplierData : s));
    } else {
      setSuppliers([...suppliers, supplierData]);
    }

    setIsModalOpen(false);
    discardDraft();
  };

  const profileSupplier: SupplierData | undefined = suppliers.find((s: SupplierData) => s.id === profileId);

  const saveTerms = (id: string, terms: SupplierTerms) => {
    const entry = `[${new Date().toLocaleString()}] Diubah: Kategori/diskon/tenor`;
    setSuppliers(suppliers.map((s: SupplierData) => (s.id === id ? { ...s, terms, history: [entry, ...(s.history ?? [])] } : s)));
  };

  const [page, setPage] = useState(1);
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();

  // Filter cabang membaca langsung database cabang tersebut (hanya lihat).
  const branchStoreId = branch === "All" || !isApiMode() ? "" : (stores.find((s) => s.storeName.trim() === branch)?.id ?? "");
  const [branchData, setBranchData] = useState<{ id: string; suppliers: SupplierData[]; orders: typeof purchaseOrders; error: string }>({ id: "", suppliers: [], orders: [], error: "" });

  useEffect(() => {
    if (!branchStoreId) return;
    let active = true;
    const get = (path: string) =>
      fetchJson<{ data?: Record<string, unknown>[] }>(path, { headers: { "X-Branch-Store": branchStoreId } });
    Promise.all([get("/api/v1/suppliers?limit=500"), get("/api/v1/transactions/purchase-orders?limit=500")])
      .then(([list, orders]) => {
        if (!active) return;
        setBranchData({ id: branchStoreId, suppliers: (list.data ?? []).map(mapSupplierFromApi), orders: (orders.data ?? []).map(mapPurchaseOrderFromApi), error: "" });
      })
      .catch((err) => {
        if (active) setBranchData({ id: branchStoreId, suppliers: [], orders: [], error: err instanceof Error ? err.message : "Gagal memuat data cabang." });
      });
    return () => { active = false; };
  }, [branchStoreId]);

  const viewingBranch = branchStoreId !== "";
  const branchReady = viewingBranch && branchData.id === branchStoreId;
  const listedSuppliers: SupplierData[] = !viewingBranch ? suppliers : branchReady ? branchData.suppliers : [];
  const listedOrders = !viewingBranch ? purchaseOrders : branchReady ? branchData.orders : [];

  const filteredSuppliers = listedSuppliers.filter(
    (s: SupplierData) => {
      const matchSearch = s.name.toLowerCase().includes(search.toLowerCase()) || s.contactPerson.toLowerCase().includes(search.toLowerCase());
      return matchSearch;
    },
  );
  const { page: currentPage, rows: pagedSuppliers } = paginateRows(filteredSuppliers, page, PAGE_SIZE);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        
        <div>
          <h1 className="text-2xl font-bold text-foreground">Management Supplier</h1>
          <p className="text-sm text-muted-foreground mt-1">Kelola data kontak, legalitas, dan informasi supplier Anda.</p>
        </div>

        <div className="glow-surface flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/95 p-4 shadow-[0_8px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="sm:shrink-0">
            {!viewingBranch && can("supplier", "input") && (
              <button onClick={handleAddClick} className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors">
                <Plus className="size-4" /> Create Supplier
              </button>
            )}
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-1 sm:flex-row sm:items-center">
            <div className="flex w-full items-center gap-2 text-sm sm:w-auto">
              <span className="text-muted-foreground">Cari:</span>
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} className="field-input w-full sm:w-64" placeholder="Cari nama atau kontak..." />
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

        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="border-b border-border/60 bg-muted/25">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Tipe</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Nama</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Contact Person</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Kategori</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Sisa Tagihan</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Kontak</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Dokumen</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pagedSuppliers.map((s: SupplierData) => (
                  <tr key={s.id} className="transition-colors hover:bg-muted/25">
                    <td className="px-4 py-4">
                       <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${s.tipe === "Badan Usaha" ? "bg-primary-soft text-primary" : "bg-green-100 text-green-700"}`}>
                         {s.tipe === "Badan Usaha" ? <Building2 className="size-3" /> : <User className="size-3" />}
                         {s.tipe}
                       </span>
                    </td>
                    <td className="px-4 py-4 font-medium text-foreground">{s.name}</td>
                    <td className="px-4 py-4 text-muted-foreground">{s.contactPerson}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1">
                        {supplierKinds(s).map((kind) => (
                          <span key={kind} className="whitespace-nowrap rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary">{kind}</span>
                        ))}
                        {supplierKinds(s).length === 0 && <span className="text-muted-foreground">-</span>}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      {(() => {
                        const bills = ordersOfSupplier(listedOrders, s).map((order) => billSummary(order));
                        const remaining = bills.reduce((total, bill) => total + bill.remaining, 0);
                        const isLate = bills.some((bill) => bill.status === "Telat Bayar");
                        return (
                          <>
                            <span className={`font-semibold tabular-nums ${isLate ? "text-danger" : ""}`}>{rupiah.format(remaining)}</span>
                            {isLate && <span className="ml-2 rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-semibold text-danger">Telat</span>}
                          </>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-4 text-muted-foreground">
                      <div>{s.primaryPhone}</div>
                      <div className="text-xs">{s.email}</div>
                      <div className="text-xs text-muted-foreground">{s.phone}</div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <button onClick={() => setViewSupplier(s)} className="text-xs text-primary underline hover:text-primary/80">Lihat File</button>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-center gap-2">
                        {!viewingBranch && <button onClick={() => setProfileId(s.id)} className="rounded-lg border border-border bg-card p-2 text-foreground transition-colors hover:bg-primary hover:text-primary-foreground" title="Profil supplier" aria-label={`Profil ${s.name}`}><Contact className="size-4" /></button>}
                        {!viewingBranch && can("supplier", "edit") && (
                          <button onClick={() => handleEditClick(s)} className="rounded-lg border border-primary/20 bg-primary-soft/60 p-2 text-primary transition-colors hover:bg-primary hover:text-primary-foreground" title="Edit"><Edit className="size-4" /></button>
                        )}
                        {!viewingBranch && can("supplier", "delete") && (
                          <button onClick={() => handleDelete(s.id)} className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-600 transition-colors hover:bg-red-600 hover:text-white dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-300" title="Hapus"><Trash2 className="size-4" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredSuppliers.length === 0 && (
                  <tr><td colSpan={8} className="px-5 py-12 text-center text-muted-foreground">{!viewingBranch ? <>Belum ada data supplier. Silakan klik &ldquo;Create Supplier&rdquo;.</> : !branchReady ? "Memuat data cabang..." : branchData.error || "Cabang ini belum punya data supplier."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredSuppliers.length} onPageChange={setPage} />
        </div>
      </div>

      {profileSupplier && (
        <SupplierProfileModal
          key={profileSupplier.id}
          supplier={profileSupplier}
          canEdit={can("supplier", "edit")}
          onSaveTerms={(terms) => saveTerms(profileSupplier.id, terms)}
          onClose={() => setProfileId("")}
        />
      )}

      {/* ================= MODAL CREATE / EDIT ================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsModalOpen(false); })}>
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-8 sm:py-5">
              <div>
                <h2 className="font-display text-xl font-semibold text-foreground">{editingSupplier ? "Edit Supplier" : "Tambah Supplier Baru"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">Isi identitas, lalu atur diskon dan tenor.</p>
              </div>
              <button onClick={() => { discardDraft(); setIsModalOpen(false); }} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>

            <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-5 py-6 sm:px-8">
              
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-foreground">Tipe Supplier</legend>
                <div className="grid grid-cols-2 gap-3">
                  {(["Perorangan", "Badan Usaha"] as const).map((tipe) => (
                    <label key={tipe} className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-ring ${formData.tipe === tipe ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>
                      <input type="radio" name="tipe" className="size-4 accent-primary" checked={formData.tipe === tipe} onChange={() => setFormData({ ...formData, tipe })} />
                      {tipe === "Perorangan" ? "Perorangan" : "Badan / Organisasi"}
                    </label>
                  ))}
                </div>
              </fieldset>

              <section className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
                <h3 className="font-display text-base font-semibold sm:col-span-2">Identitas &amp; kontak</h3>
              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Nama {formData.tipe === "Perorangan" ? "Lengkap" : "Perusahaan"}</label>
                <input required type="text" value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="field-input h-11 w-full" placeholder={formData.tipe === "Perorangan" ? "Nama sesuai KTP" : "PT. Maju Jaya"} />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Contact Person</label>
                <input required type="text" value={formData.contactPerson} onChange={(e) => setFormData({...formData, contactPerson: e.target.value})} className="field-input h-11 w-full" placeholder="Nama PIC..." />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Email</label>
                <input required type="email" value={formData.email} onChange={(e) => setFormData({...formData, email: e.target.value})} className="field-input h-11 w-full" placeholder="supplier@email.com" />
              </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">No. Telepon Utama</label>
                  <input required type="text" value={formData.primaryPhone} onChange={(e) => setFormData({...formData, primaryPhone: e.target.value})} className="field-input h-11 w-full" placeholder="0812..." />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">No. Telepon Alternatif</label>
                  <input type="text" value={formData.phone} onChange={(e) => setFormData({...formData, phone: e.target.value})} className="field-input h-11 w-full" placeholder="021..." />
                </div>
              </section>

              <div className="border-t border-border pt-6">
                <h3 className="font-display mb-1 text-base font-semibold">Kategori, diskon &amp; tenor</h3>
                <p className="mb-3 text-xs text-muted-foreground">Dipakai untuk mengisi Purchase Order secara otomatis.</p>
                <SupplierTermsFields value={formData.terms ?? {}} onChange={(terms) => setFormData((current) => ({ ...current, terms }))} />
              </div>

              {/* UPLOAD DOKUMEN (KTP / NPWP) */}
              <div className="border-t border-border pt-6">
                <label className="mb-2 block text-sm font-medium text-foreground">
                  Upload {formData.tipe === "Perorangan" ? "No. KTP" : "NPWP Perusahaan"} <span className="font-normal text-muted-foreground">(Opsional)</span>
                </label>
                <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-dashed border-border p-4">
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted transition-colors">
                    <Upload className="size-4" /> Pilih File
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={async (e) => {
                        const input = e.target;
                        const file = input.files?.[0];

                        if (!file) return;

                        try {
                          const data = await readDocument(file);

                          setFormData((current) => ({ ...current, fileDokumen: file.name, fileDokumenData: data }));
                        } catch (error) {
                          alert(error instanceof Error ? error.message : "Gagal membaca file.");
                        }

                        input.value = "";
                      }}
                    />
                  </label>
                  {formData.fileDokumen && (
                    <div className="flex min-w-0 items-center gap-3">
                      {formData.fileDokumenData.startsWith("data:image/") && (
                        // eslint-disable-next-line @next/next/no-img-element -- data URL dari upload user
                        <img src={formData.fileDokumenData} alt="Pratinjau dokumen" className="size-12 shrink-0 rounded-lg border border-border object-cover" />
                      )}
                      <span className="truncate text-sm text-green-600 dark:text-green-400 font-medium">
                        File terpilih: {formData.fileDokumen}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              
              </div>
              <div className="flex justify-end gap-3 border-t border-border px-5 py-4 sm:px-8">
                <button type="button" onClick={() => { discardDraft(); setIsModalOpen(false); }} className="rounded-lg px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors">Batal</button>
                <button type="submit" className="rounded-xl bg-primary px-7 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors shadow-sm">{editingSupplier ? "Simpan Perubahan" : "Simpan Supplier"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DETAIL SUPPLIER (dokumen & riwayat) */}
      {viewSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setViewSupplier(null))}>
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  {viewSupplier.tipe === "Badan Usaha" ? <Building2 className="size-5" /> : <User className="size-5" />}
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold">Detail Supplier</h2>
                  <p className="truncate text-xs text-muted-foreground">{viewSupplier.name} - {viewSupplier.tipe}</p>
                </div>
              </div>
              <button type="button" onClick={() => setViewSupplier(null)} className="text-muted-foreground transition-colors hover:text-danger" title="Tutup">
                <X className="size-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <DetailField label="Tipe">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${viewSupplier.tipe === "Badan Usaha" ? "bg-primary-soft text-primary" : "bg-success-soft text-success"}`}>
                  {viewSupplier.tipe === "Badan Usaha" ? <Building2 className="size-3" /> : <User className="size-3" />}
                  {viewSupplier.tipe}
                </span>
              </DetailField>
              <DetailField label="Nama">{viewSupplier.name}</DetailField>
              <DetailField label="Contact Person">{viewSupplier.contactPerson || "-"}</DetailField>
              <DetailField label="Email">{viewSupplier.email || "-"}</DetailField>
              <DetailField label="Telepon Utama"><span className="font-mono">{viewSupplier.primaryPhone || "-"}</span></DetailField>
              <DetailField label="Telepon Alternatif"><span className="font-mono">{viewSupplier.phone || "-"}</span></DetailField>
              <DetailField label="Terdaftar Pada">{viewSupplier.createdAt || "-"}</DetailField>
            </div>

            <p className="mt-5 mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Dokumen {viewSupplier.tipe === "Perorangan" ? "KTP" : "NPWP"}
            </p>
            <DocumentPreview
              name={viewSupplier.fileDokumen}
              data={viewSupplier.fileDokumenData}
              label={viewSupplier.tipe === "Perorangan" ? "KTP" : "NPWP"}
            />

            <p className="mt-5 mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <History className="size-3.5" /> Riwayat Perubahan
            </p>
            <ul className="max-h-48 divide-y divide-border/70 overflow-y-auto rounded-xl border border-border bg-background/50">
              {viewSupplier.history?.map((hist, index) => {
                const entry = splitHistory(hist);

                return (
                  <li key={index} className="flex items-start gap-3 px-3 py-2.5">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                    <div className="min-w-0">
                      {entry.time && <p className="font-mono text-[10px] text-muted-foreground">{entry.time}</p>}
                      <p className="break-words text-xs">{entry.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </AppShell>
  );
}