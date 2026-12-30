"use client";

import { useState } from "react";
import type { ChangeEvent, MouseEvent, ReactNode } from "react";
import Image from "next/image";
import { Plus, Edit, Trash2, Eye, X, History, Building2, Search, FileText, Loader2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { RegionFields } from "@/components/region-select";
import {
  TenantHandoffError,
  TenantUnavailableOverlay,
  useTenantHandoff,
} from "@/components/store/branch-switcher";
import { createStoreViaApi, deleteStoreViaApi } from "@/lib/api-sync";
import { isApiMode, ApiError } from "@/lib/api";
import { useData } from "@/lib/context/data-context";
import { useCan } from "@/lib/permissions";
import { useCurrentUser } from "@/lib/use-current-user";
import { usePosSettings } from "@/lib/pos";
import { DEFAULT_REKENING } from "@/lib/sales-account";
import { fetchJson } from "@/lib/api";
import { useAppStore } from "@/lib/store/app-store";
import { closeOnBackdrop } from "@/lib/modal";
import { useModalDraft } from "@/lib/use-modal-draft";
import { TablePagination, paginateRows } from "@/components/table-pagination";

const PAGE_SIZE = 8;
import {
  slugifyTenantId,
  loginPathFor,
  tenantIdFromUrlName,
  tenantFromStore,
  isGenericTenantHost,
  tenantOrigin,
} from "@/lib/tenant";
import {
  buildTenantPalette,
  DEFAULT_STORE_THEME,
  normalizeThemeColor,
} from "@/lib/tenant-theme";
import type { StoreRecord } from "@/lib/master-data";

type Store = StoreRecord;

const emptyForm = {
  alamatLengkap: "", storeName: "", province: "", kota: "", kecamatan: "", kelurahan: "",
  status: "ACTIVE", primaryPhone: "", secondaryPhone: "", letterFile: "", logoFile: "",
  themeColor: DEFAULT_STORE_THEME,
};

const EMPTY_POS = { brand: "", accountBan: "", accountVelg: "", accountNonVelg: "" };

const POS_FIELDS: [keyof typeof EMPTY_POS, string, string][] = [
  ["brand", "Nama Stock Owner", "BanPindo, Onliest"],
  ["accountBan", "Rekening Ban", DEFAULT_REKENING.ban],
  ["accountVelg", "Rekening Velg", DEFAULT_REKENING.velg],
  ["accountNonVelg", "Rekening Non Velg", DEFAULT_REKENING.nonvelg],
];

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

function statusBadgeClass(status: string): string {
  if (status === "ACTIVE") return "bg-success-soft text-success";

  if (status === "INACTIVE") return "bg-danger-soft text-danger";

  return "bg-warning-soft text-warning";
}

function isCentralStore(store: Store): boolean {
  const tenant = (store.tenantId ?? "").trim().toLowerCase();

  return tenant === "pusat" || (store.code ?? "").trim().toUpperCase() === "WK-PST-02";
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

function uniqueTenantId(stores: Store[], storeName: string): string {
  // Tanpa tanda hubung supaya alamatnya pendek: /kokowheels/login.
  const compact = slugifyTenantId(storeName).replace(/-/g, "");
  const base = tenantIdFromUrlName(compact);

  const taken = new Set(
    stores.map((store) =>
      slugifyTenantId(store.tenantId?.trim() || store.storeName),
    ),
  );

  // Nama milik pusat tidak boleh dipakai cabang.
  taken.add("pusat");

  let candidate = base;
  let index = 2;

  while (taken.has(candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }

  return candidate;
}

function readLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Logo tidak bisa dibaca."));
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const image = new window.Image();

      image.onerror = () => reject(new Error("File logo tidak valid."));
      image.onload = () => {
        const maxSize = 256;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");

        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));

        if (!context) {
          resolve(dataUrl);

          return;
        }

        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };

      image.src = dataUrl;
    };

    reader.readAsDataURL(file);
  });
}

export default function StoresPage() {
  const { stores, setStores } = useData();
  const can = useCan();
  const [search, setSearch] = useState("");

  // Stock Owner & Rekening per toko, khusus Administrator (sama seperti menu lama).
  const isAdmin = useCurrentUser().role.toLowerCase() === "administrator";
  const { settings: posSettings, reload: reloadPos } = usePosSettings();
  const posOf = (name: string) => posSettings[name.trim().toLowerCase()];
  const [pos, setPos] = useState(EMPTY_POS);
  // Nilai awal form; bila tidak berubah, pengaturan tidak ditulis ulang.
  const [posInitial, setPosInitial] = useState(EMPTY_POS);
  const [page, setPage] = useState(1);

  const {
    currentTenant,
    openingId,
    unavailable,
    error: tenantError,
    openTenant,
    setUnavailable,
  } = useTenantHandoff();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<Store | null>(null);

  const { form: formData, setForm: setFormData, startCreate, startEdit, preserveDraft, discardDraft } = useModalDraft(emptyForm);

  const [viewStore, setViewStore] = useState<Store | null>(null);
  const [buildingDatabase, setBuildingDatabase] = useState(false);

  const isEditingPusat = editingStore
    ? tenantFromStore(editingStore).kind === "pusat"
    : false;

  const themeColor =
    isEditingPusat
      ? DEFAULT_STORE_THEME
      : normalizeThemeColor(formData.themeColor) ?? DEFAULT_STORE_THEME;

  const themePreview = buildTenantPalette(themeColor);

  const handleAddClick = () => {
    setEditingStore(null);
    startCreate(emptyForm);
    setPos(EMPTY_POS);
    setPosInitial(EMPTY_POS);
    setIsModalOpen(true);
  };

  const handleEditClick = (store: Store) => {
    setEditingStore(store);
    const saved = posOf(store.storeName);
    const current = saved
      ? { brand: saved.brand, accountBan: saved.accountBan, accountVelg: saved.accountVelg, accountNonVelg: saved.accountNonVelg }
      : EMPTY_POS;
    setPos(current);
    setPosInitial(current);
    startEdit({
      alamatLengkap: store.alamatLengkap ?? store.warehouse ?? "",
      storeName: store.storeName,
      province: store.province,
      kota: store.kota ?? "",
      kecamatan: store.kecamatan ?? "",
      kelurahan: store.kelurahan ?? "",
      status: store.status,
      primaryPhone: store.primaryPhone,
      secondaryPhone: store.secondaryPhone,
      letterFile: store.letterFile,
      logoFile: store.logoFile ?? "",
      themeColor: store.themeColor ?? DEFAULT_STORE_THEME,
    });
    setIsModalOpen(true);
  };

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (store: Store) => {
    if (deletingId) return;

    if (isCentralStore(store)) {
      alert("Toko pusat tidak dapat dihapus.");
      return;
    }

    const confirmed = confirm(
      `Hapus toko "${store.storeName}"?\n\nDatabase cabang dan akses web-nya akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`,
    );

    if (!confirmed) return;

    setDeletingId(store.id);
    try {
      if (isApiMode()) {
        try {
          await deleteStoreViaApi(store.id);
        } catch (err) {
          // Sudah terhapus di server (mis. klik ganda / respons terlambat).
          const alreadyGone = err instanceof ApiError && err.status === 404;
          if (!alreadyGone) {
            alert(err instanceof Error ? err.message : "Gagal menghapus toko.");
            return;
          }
        }
        // Update lokal langsung (tanpa sync diff) agar tidak memicu DELETE kedua.
        // Sekalian buang user/role owner cabang dari state lokal agar halaman User langsung sinkron.
        const storeName = (store.storeName ?? "").trim().toLowerCase();
        const ownerRole = `owner ${storeName}`;
        useAppStore.setState((s) => ({
          stores: s.stores.filter((item) => item.id !== store.id),
          users: s.users.filter((u) => (u.store ?? "").trim().toLowerCase() !== storeName),
          roles: s.roles.filter((r) => r.trim().toLowerCase() !== ownerRole),
          rolePermissions: s.rolePermissions.filter((rp) => rp.roleName.trim().toLowerCase() !== ownerRole),
        }));
        // Refresh dari server untuk memastikan konsisten.
        void useAppStore.getState().refreshFromEvent("users.deleted");
        void useAppStore.getState().refreshFromEvent("roles.deleted");
        return;
      }

      setStores((prev) => prev.filter((s) => s.id !== store.id));
    } finally {
      setDeletingId(null);
    }
  };

  const savePos = async (store: string, renamed: boolean) => {
    if (!isAdmin || !isApiMode()) return;
    const changed = JSON.stringify(pos) !== JSON.stringify(posInitial);
    const filled = Object.values(pos).some((value) => value.trim());
    // Ganti nama toko: pengaturan ikut dipindah ke nama baru.
    if (!changed && !(renamed && filled)) return;
    try {
      await fetchJson("/api/v1/store-pos", { method: "PUT", body: JSON.stringify({ ...pos, store }) });
      await reloadPos();
    } catch (err) {
      alert(`Toko tersimpan, tetapi Stock Owner & Rekening gagal disimpan: ${err instanceof Error ? err.message : "coba lagi lewat Edit."}`);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const missingRegion = [
      ["Provinsi", formData.province],
      ["Kota / Kabupaten", formData.kota],
      ["Kecamatan", formData.kecamatan],
      ["Kelurahan", formData.kelurahan],
    ].find(([, value]) => !value);

    if (missingRegion) {
      alert(`Mohon pilih ${missingRegion[0]} terlebih dahulu.`);

      return;
    }

    if (editingStore) {
      const changes: string[] = [];

      const previousAddress = editingStore.alamatLengkap ?? editingStore.warehouse ?? "";

      if (previousAddress !== formData.alamatLengkap) changes.push(`Alamat Lengkap: "${previousAddress}" -> "${formData.alamatLengkap}"`);

      if (editingStore.storeName !== formData.storeName) changes.push(`Store Name: "${editingStore.storeName}" -> "${formData.storeName}"`);

      if (editingStore.province !== formData.province) changes.push(`Provinsi: "${editingStore.province}" -> "${formData.province}"`);

      if ((editingStore.kota ?? "") !== formData.kota) changes.push(`Kota/Kabupaten: "${editingStore.kota ?? ""}" -> "${formData.kota}"`);

      if ((editingStore.kecamatan ?? "") !== formData.kecamatan) changes.push(`Kecamatan: "${editingStore.kecamatan ?? ""}" -> "${formData.kecamatan}"`);

      if ((editingStore.kelurahan ?? "") !== formData.kelurahan) changes.push(`Kelurahan: "${editingStore.kelurahan ?? ""}" -> "${formData.kelurahan}"`);

      if (editingStore.status !== formData.status) changes.push(`Status: "${editingStore.status}" -> "${formData.status}"`);

      if (editingStore.primaryPhone !== formData.primaryPhone) changes.push(`Primary Phone: "${editingStore.primaryPhone}" -> "${formData.primaryPhone}"`);

      if (editingStore.secondaryPhone !== formData.secondaryPhone) changes.push(`Secondary Phone: "${editingStore.secondaryPhone}" -> "${formData.secondaryPhone}"`);

      if (editingStore.letterFile !== formData.letterFile) changes.push(`Surat Toko: "${editingStore.letterFile}" -> "${formData.letterFile}"`);

      if ((editingStore.logoFile ?? "") !== formData.logoFile) changes.push("Logo website diperbarui");

      const nextThemeColor = isEditingPusat
        ? undefined
        : normalizeThemeColor(formData.themeColor) ?? DEFAULT_STORE_THEME;

      if ((editingStore.themeColor ?? DEFAULT_STORE_THEME) !== nextThemeColor) {
        changes.push(`Warna tema: "${editingStore.themeColor ?? DEFAULT_STORE_THEME}" -> "${nextThemeColor ?? "Merah Pusat"}"`);
      }

      const newHistory = changes.length > 0 
        ? [`[${new Date().toLocaleString()}] Diubah: ${changes.join(", ")}`, ...editingStore.history]
        : editingStore.history;

      const updatedStore: Store = {
        id: editingStore.id,
        storeName: formData.storeName,
        province: formData.province,
        kota: formData.kota,
        kecamatan: formData.kecamatan,
        kelurahan: formData.kelurahan,
        alamatLengkap: formData.alamatLengkap,
        status: formData.status,
        primaryPhone: formData.primaryPhone,
        secondaryPhone: formData.secondaryPhone,
        letterFile: formData.letterFile,
        tenantId:
          editingStore.tenantId ?? slugifyTenantId(editingStore.storeName),
        websiteStatus: editingStore.websiteStatus ?? "live",
        logoFile: formData.logoFile || undefined,
        themeColor: nextThemeColor,
        createdAt: editingStore.createdAt,
        history: newHistory,
      };

      setStores(stores.map((s) => s.id === editingStore.id ? updatedStore : s));
      await savePos(formData.storeName, editingStore.storeName !== formData.storeName);

    } else {
      const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();

      // tenantId tampil di URL, jadi hanya nama cabang.
      const tenantId = uniqueTenantId(stores, formData.storeName);

      const newStore: Store = {
        id: Date.now().toString(),
        storeName: formData.storeName,
        province: formData.province,
        kota: formData.kota,
        kecamatan: formData.kecamatan,
        kelurahan: formData.kelurahan,
        alamatLengkap: formData.alamatLengkap,
        status: formData.status,
        primaryPhone: formData.primaryPhone,
        secondaryPhone: formData.secondaryPhone,
        letterFile: formData.letterFile,
        // Kode internal rapi (tanpa suffix acak).
        code: tenantId.toUpperCase(),
        tenantId,
        websiteStatus: "live",
        logoFile: formData.logoFile || undefined,
        themeColor: normalizeThemeColor(formData.themeColor) ?? DEFAULT_STORE_THEME,
        createdAt: new Date().toLocaleString(),
        history: [
          "Dibuat pada " + new Date().toLocaleString(),
          `URL login cabang: ${loginPathFor(tenantId)}`,
        ]
      };

      if (isApiMode()) {
        setBuildingDatabase(true);

        try {
          const result = await createStoreViaApi(newStore);

          useAppStore.setState((state) => ({
            stores: [
              ...state.stores.filter((item) => item.id !== result.store.id),
              result.store,
            ],
          }));
          // Realtime: tarik user/role owner yang baru dibuat backend tanpa refresh browser.
          void useAppStore.getState().refreshFromEvent("users.created");
          void useAppStore.getState().refreshFromEvent("roles.created");
          void useAppStore.getState().refreshFromEvent("stores.created");

          await savePos(result.store.storeName, false);

          const notices: string[] = [];

          if (result.branchError || result.branchStatus === "failed") {
            notices.push(
              "Database cabang gagal disiapkan: " +
                (result.branchError || "penyebab tidak diketahui"),
            );
          }

          if (result.ownerError) {
            notices.push("Akun owner cabang gagal dibuat: " + result.ownerError);
          }

          if (result.owner?.created) {
            const tenantSlug = result.store.tenantId ?? "";
            const loginUrl = tenantSlug
              ? `${window.location.origin}${loginPathFor(tenantSlug)}`
              : "";

            notices.push(
              `Akun owner cabang (${result.owner.roleName}):\n` +
                `Username: ${result.owner.username}\n` +
                `Email: ${result.owner.email}\n` +
                `Password: ${result.owner.password}\n` +
                (loginUrl ? `Login di: ${loginUrl}\n` : "") +
                "\nSimpan kredensial ini; password hanya ditampilkan sekali.",
            );
          }

          if (notices.length > 0) {
            alert("Store berhasil dibuat.\n\n" + notices.join("\n\n"));
          }
        } catch (error) {
          setBuildingDatabase(false);
          alert(
            error instanceof Error
              ? error.message
              : "Gagal membuat store. Silakan coba lagi.",
          );

          return;
        } finally {
          setBuildingDatabase(false);
        }
      } else {
        setStores([...stores, newStore]);
      }
    }

    setIsModalOpen(false);
    discardDraft();
  };

  const filteredStores = stores.filter((s) => {
    const keyword = search.toLowerCase();

    return [
      s.storeName,
      s.alamatLengkap ?? s.warehouse ?? "",
      s.province,
      s.kota ?? "",
      s.kecamatan ?? "",
      s.kelurahan ?? "",
      posOf(s.storeName)?.brand ?? "",
    ].some((value) => value.toLowerCase().includes(keyword));
  });

  const { page: currentPage, rows: pagedStores } = paginateRows(filteredStores, page, PAGE_SIZE);

  const handleStoreClick = (store: Store, event: MouseEvent<HTMLTableRowElement>) => {
    if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea")) {
      return;
    }

    const tenant = tenantFromStore(store);

    if (tenant.status !== "live") return;

    void openTenant(tenant);
  };

  return (
    // 2. BUNGKUS DENGAN APPSHELL
    <AppShell>
      <div className="w-full space-y-6">
        
        {/* HEADER */}
        <div>
          <h1 className="text-2xl font-bold text-foreground">Management Store</h1>
          <p className="text-sm text-muted-foreground mt-1">Kelola data toko, gudang, dan surat izin operasional.</p>
        </div>

        {tenantError && <TenantHandoffError message={tenantError} />}

        {/* ACTION BAR */}
        <div className="glow-surface flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="sm:shrink-0">
            {can("store", "input") ? (
              <button onClick={handleAddClick} className="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors">
                <Plus className="size-4" /> Create
              </button>
            ) : (
              <span />
            )}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari toko, alamat, atau wilayah..."
              className="field-input w-full pl-9"
            />
          </div>
          <p className="text-xs text-muted-foreground sm:ml-auto">Pusat memantau data cabang lewat sinkronisasi; URL login cabang: <span className="font-mono">/&lt;nama-cabang&gt;/login</span>.</p>
          </div>

        {/* TABEL */}
        <div className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Store</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Lokasi</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Status</th>
                  {isAdmin && <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Stock Owner &amp; Rekening</th>}
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Contact</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Surat Toko</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {pagedStores.map((s) => {
                  const tenant = tenantFromStore(s);
                  const isCurrent = tenant.id === currentTenant.id;
                  const isOpening = openingId === tenant.id;
                  const canOpen = tenant.status === "live" && !isCurrent;

                  return (
                  <tr
                    key={s.id}
                    onClick={(event) => handleStoreClick(s, event)}
                    className={`align-top transition-colors hover:bg-muted/30 ${canOpen ? "cursor-pointer" : ""}`}
                    aria-busy={isOpening || undefined}
                  >
                    <td className="max-w-[320px] px-5 py-4">
                      <div className="flex items-center gap-2">
                        <Image
                          src={s.logoFile || "/logo.png"}
                          alt={`Logo ${s.storeName}`}
                          width={32}
                          height={32}
                          unoptimized
                          className="size-8 shrink-0 rounded-lg border border-border bg-white/80 object-contain p-1"
                        />
                        <span
                          className="size-3 shrink-0 rounded-full border border-black/10"
                          style={{ backgroundColor: tenant.themeColor ?? DEFAULT_STORE_THEME }}
                          title={`Warna tema: ${tenant.themeColor ?? DEFAULT_STORE_THEME}`}
                        />
                        <span className="font-semibold text-foreground">{s.storeName}</span>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${isCentralStore(s) ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                          {isCentralStore(s) ? "Pusat" : "Cabang"}
                        </span>
                        {s.code && !isCentralStore(s) && <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{s.code}</span>}
                        {isOpening && <Loader2 className="size-3.5 animate-spin text-primary" />}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{s.alamatLengkap ?? s.warehouse ?? "-"}</p>
                      {isCurrent && <p className="mt-1 text-[10px] font-semibold text-success">Anda sudah berada di sini</p>}
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-sm text-foreground">{[s.kota, s.kecamatan].filter(Boolean).join(", ") || "-"}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{[s.kelurahan, s.province].filter(Boolean).join(", ") || "-"}</p>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusBadgeClass(s.status)}`}>
                        {s.status}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="whitespace-nowrap px-5 py-4 text-xs">
                        <p className="font-semibold text-foreground">{posOf(s.storeName)?.brand || <span className="font-normal text-muted-foreground">Belum diatur</span>}</p>
                        <p className="mt-1 text-muted-foreground">Ban: {posOf(s.storeName)?.accountBan || DEFAULT_REKENING.ban}</p>
                        <p className="text-muted-foreground">Velg: {posOf(s.storeName)?.accountVelg || DEFAULT_REKENING.velg}</p>
                        <p className="text-muted-foreground">Non Velg: {posOf(s.storeName)?.accountNonVelg || DEFAULT_REKENING.nonvelg}</p>
                      </td>
                    )}
                    <td className="px-5 py-4 text-xs">
                      <div className="font-mono text-foreground">{s.primaryPhone || "-"}</div>
                      {s.secondaryPhone && <div className="mt-1 font-mono text-muted-foreground">{s.secondaryPhone}</div>}
                    </td>
                    <td className="px-5 py-4 text-xs">
                      {s.letterFile ? (
                        <span className="inline-flex max-w-[160px] items-center gap-1.5 text-primary">
                          <FileText className="size-3.5 shrink-0" />
                          <span className="truncate">{s.letterFile}</span>
                        </span>
                      ) : (
                        <span className="italic text-muted-foreground">Tidak ada</span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-center gap-2">
                        {(() => {
                          const slug = s.tenantId || slugifyTenantId(s.storeName);
                          // Login cabang harus dibuka di alamat cabang itu sendiri,
                          // bukan di alamat website yang sedang dipakai.
                          const { protocol, hostname, port } = window.location;
                          const origin = isGenericTenantHost(hostname)
                            ? null
                            : tenantOrigin(tenant, protocol, hostname, port);
                          return <a href={`${origin ?? ""}${loginPathFor(slug)}`} onClick={(e)=>e.stopPropagation()} className="rounded-lg border border-border bg-background px-2 py-2 text-[10px] font-semibold text-foreground hover:bg-muted transition-colors" title="URL login cabang">{loginPathFor(slug)}</a>;
                        })()}
                        {can("store", "edit") && (
                          <button onClick={() => handleEditClick(s)} className="rounded-lg bg-primary p-2 text-primary-foreground hover:bg-primary/90 transition-colors" title="Edit"><Edit className="size-4" /></button>
                        )}
                        <button onClick={() => setViewStore(s)} className="rounded-lg bg-warning p-2 text-[#1f1402] hover:bg-warning/90 transition-colors" title="Lihat Detail"><Eye className="size-4" /></button>
                        {can("store", "delete") && (
                          isCentralStore(s) ? (
                            <span className="cursor-not-allowed rounded-lg bg-muted p-2 text-muted-foreground opacity-50" title="Toko pusat tidak dapat dihapus"><Trash2 className="size-4" /></span>
                          ) : (
                            <button onClick={() => void handleDelete(s)} disabled={deletingId === s.id} className="rounded-lg bg-red-600 p-2 text-white hover:bg-red-700 transition-colors disabled:cursor-not-allowed disabled:opacity-60" title="Hapus">{deletingId === s.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}</button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {filteredStores.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 7 : 6} className="px-5 py-12 text-center text-muted-foreground">
                      {search.trim() ? "Tidak ada toko yang cocok dengan pencarian." : <>Belum ada data toko. Silakan klik &ldquo;Create&rdquo;.</>}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredStores.length} onPageChange={setPage} />
        </div>
      </div>

      {/* MODAL CREATE / EDIT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => { preserveDraft(); setIsModalOpen(false); })}>
          <div className="w-full max-w-4xl rounded-2xl p-8 animate-[rise-in_0.3s_ease-out] max-h-[90vh] overflow-y-auto liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">{editingStore ? "Edit Store" : "Tambah Store Baru"}</h2>
              <button onClick={() => { discardDraft(); setIsModalOpen(false); }} className="text-muted-foreground hover:text-red-500 transition-colors"><X className="size-6" /></button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Alamat Lengkap</label>
                  <input required type="text" value={formData.alamatLengkap} onChange={(e) => setFormData({...formData, alamatLengkap: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="Cth: Jl. Contoh No. 12, Medan" />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Store Name</label>
                  <input required type="text" value={formData.storeName} onChange={(e) => setFormData({...formData, storeName: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="Cth: Koko Wheels" />
                </div>
              </div>

              <RegionFields
                value={formData}
                onChange={(patch) => setFormData((prev) => ({ ...prev, ...patch }))}
              />

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Status</label>
                  <select value={formData.status} onChange={(e) => setFormData({...formData, status: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all">
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Primary Phone</label>
                  <input required type="text" value={formData.primaryPhone} onChange={(e) => setFormData({...formData, primaryPhone: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="+62..." />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Secondary Phone</label>
                  <input type="text" value={formData.secondaryPhone} onChange={(e) => setFormData({...formData, secondaryPhone: e.target.value})} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all" placeholder="+62..." />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-background/60 p-4">
                <label className="mb-2 block text-sm font-medium text-foreground">Logo Toko / Website</label>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-white">
                    <Image
                      src={formData.logoFile || "/logo.png"}
                      alt="Preview logo toko"
                      width={64}
                      height={64}
                      unoptimized
                      className="h-full w-full object-contain p-1.5"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(event: ChangeEvent<HTMLInputElement>) => {
                        const file = event.target.files?.[0];

                        if (!file) return;

                        if (!file.type.startsWith("image/")) {
                          alert("Logo harus berupa file gambar.");
                          event.target.value = "";

                          return;
                        }

                        void readLogoFile(file)
                          .then((logo) =>
                            setFormData((previous) => ({ ...previous, logoFile: logo })),
                          )
                          .catch(() => alert("Logo gagal diproses."));
                      }}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground file:mr-4 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90 transition-all"
                    />
                    <p className="mt-2 text-xs text-muted-foreground">
                      Logo ini dipakai di website cabang, login, dan sidebar. Otomatis diperkecil agar ringan.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-background/60 p-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <label htmlFor="store-theme-color" className="mb-1 block text-sm font-medium text-foreground">Warna Tema Website</label>
                    <p className="text-xs leading-5 text-muted-foreground">
                      Pilih satu warna dasar. Sistem otomatis menurunkan warna pudar, border, ring, dan grafik untuk light dan dark.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label
                      className={`relative flex size-14 shrink-0 items-center justify-center rounded-full ring-4 ring-background transition-transform ${isEditingPusat ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:scale-105"}`}
                      style={{ backgroundColor: themePreview.light.primary }}
                      title={isEditingPusat ? "Wheels Pusat tetap merah" : "Pilih warna tema"}
                    >
                      <input
                        id="store-theme-color"
                        type="color"
                        value={themeColor}
                        disabled={isEditingPusat}
                        onChange={(event) =>
                          setFormData((previous) => ({ ...previous, themeColor: event.target.value }))
                        }
                        className="absolute inset-0 size-full cursor-pointer rounded-full opacity-0 disabled:cursor-not-allowed"
                      />
                      <span className="pointer-events-none absolute inset-2 rounded-full border border-white/70" />
                    </label>
                    <div>
                      <p className="font-mono text-sm font-semibold">{themeColor}</p>
                      <p className="text-xs text-muted-foreground">
                        {isEditingPusat ? "Merah bawaan Pusat" : "Klik lingkaran untuk pilih warna"}
                      </p>
                    </div>
                  </div>
                </div>

                {isEditingPusat ? (
                  <p className="mt-3 rounded-lg bg-primary-soft px-3 py-2 text-xs text-accent-foreground">
                    Wheels Pusat dipertahankan memakai tema merah. Warna kustom hanya untuk website cabang.
                  </p>
                ) : (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {[
                      ["Utama", themePreview.light.primary],
                      ["Pudar", themePreview.light.primarySoft],
                      ["Border", themePreview.light.primaryBorder],
                      ["Teks", themePreview.light.accentForeground],
                      ["Dark", themePreview.dark.primary],
                    ].map(([label, color]) => (
                      <span key={label} className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[11px] text-muted-foreground">
                        <span className="size-3.5 rounded-full border border-black/10" style={{ backgroundColor: color }} />
                        <span>{label}</span>
                        <span className="font-mono text-[10px] text-foreground">{color}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">Surat Toko (File PDF/Gambar)</label>
                <input type="file" onChange={(e) => {
                  const fileName = e.target.files?.[0]?.name || "";
                  setFormData({...formData, letterFile: fileName});
                }} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground file:mr-4 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90 transition-all" />
                <p className="text-xs text-muted-foreground mt-2">*Upload dokumen resmi toko (opsional).</p>
              </div>
              
              {isAdmin && (
                <div className="rounded-xl border border-border bg-background/60 p-4">
                  <p className="text-sm font-medium text-foreground">Stock Owner &amp; Rekening</p>
                  <p className="mt-1 mb-3 text-xs leading-5 text-muted-foreground">
                    Penjualan Ban, Velg, dan Non Velg masuk ke rekeningnya masing-masing; jasa dan barang Sorted tetap Sorted. Pilihan Stock Owner di PO dibuat otomatis dari nama ini.
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {POS_FIELDS.map(([key, label, placeholder]) => (
                      <label key={key} className="block space-y-1.5 text-sm">
                        <span className="font-medium">{label}</span>
                        <input maxLength={60} value={pos[key]} placeholder={placeholder} onChange={(e) => setPos({ ...pos, [key]: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground outline-none focus:border-primary" />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-8 flex justify-end gap-3">
                <button type="button" onClick={() => { discardDraft(); setIsModalOpen(false); }} className="rounded-lg px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors">Batal</button>
                <button type="submit" className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-sm">Simpan Store</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL VIEW & HISTORY */}
      {viewStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onMouseDown={closeOnBackdrop(() => setViewStore(null))}>
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Building2 className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold">Detail Store</h2>
                  <p className="truncate text-xs text-muted-foreground">
                    {viewStore.storeName}{viewStore.code ? ` - ${viewStore.code}` : ""}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setViewStore(null)} className="text-muted-foreground transition-colors hover:text-danger" title="Tutup">
                <X className="size-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <DetailField label="Store Name">{viewStore.storeName}</DetailField>
              <DetailField label="Status">
                <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusBadgeClass(viewStore.status)}`}>
                  {viewStore.status}
                </span>
              </DetailField>
              {isAdmin && <DetailField label="Stock Owner">{posOf(viewStore.storeName)?.brand || "Belum diatur"}</DetailField>}
              <DetailField label="Terdaftar Pada">{viewStore.createdAt || "-"}</DetailField>
              <DetailField label="Logo Website">
                <span className="flex items-center gap-2">
                  <Image
                    src={viewStore.logoFile || "/logo.png"}
                    alt={`Logo ${viewStore.storeName}`}
                    width={28}
                    height={28}
                    unoptimized
                    className="size-7 rounded-md border border-border bg-white object-contain p-0.5"
                  />
                  {viewStore.logoFile ? "Logo khusus" : "Logo default"}
                </span>
              </DetailField>
              <DetailField label="Warna Tema">
                <span className="flex items-center gap-2">
                  <span
                    className="size-4 rounded-full border border-black/10"
                    style={{
                      backgroundColor:
                        tenantFromStore(viewStore).themeColor ?? DEFAULT_STORE_THEME,
                    }}
                  />
                  <span className="font-mono text-xs">
                    {tenantFromStore(viewStore).themeColor ?? DEFAULT_STORE_THEME}
                  </span>
                  {tenantFromStore(viewStore).kind === "pusat" && (
                    <span className="font-normal text-muted-foreground">Pusat</span>
                  )}
                </span>
              </DetailField>
              <DetailField label="Website Cabang">
                {tenantFromStore(viewStore).status === "live" ? "Aktif" : "Belum aktif"}
              </DetailField>
              {tenantFromStore(viewStore).kind === "cabang" && (
                <DetailField label="Website Mekanik">
                  {tenantFromStore(viewStore).status === "live" ? "Aktif (/mekanik)" : "Belum aktif"}
                </DetailField>
              )}
              <DetailField label="Primary Phone">{viewStore.primaryPhone || "-"}</DetailField>
              <DetailField label="Secondary Phone">{viewStore.secondaryPhone || "-"}</DetailField>
              <DetailField label="Surat Toko">
                {viewStore.letterFile ? (
                  <span className="text-primary">{viewStore.letterFile}</span>
                ) : (
                  <span className="font-normal italic text-muted-foreground">Tidak ada</span>
                )}
              </DetailField>
              {viewStore.code && <DetailField label="Kode Store">{viewStore.code}</DetailField>}
              {viewStore.locationType && <DetailField label="Tipe Lokasi">{viewStore.locationType}</DetailField>}
            </div>

            <p className="mt-5 mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Alamat</p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <DetailField label="Alamat Lengkap" className="col-span-2 lg:col-span-4">
                <span className="whitespace-pre-wrap">{viewStore.alamatLengkap ?? viewStore.warehouse ?? "-"}</span>
              </DetailField>
              <DetailField label="Provinsi">{viewStore.province || "-"}</DetailField>
              <DetailField label="Kota / Kabupaten">{viewStore.kota || "-"}</DetailField>
              <DetailField label="Kecamatan">{viewStore.kecamatan || "-"}</DetailField>
              <DetailField label="Kelurahan">{viewStore.kelurahan || "-"}</DetailField>
            </div>

            <p className="mt-5 mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <History className="size-3.5" /> Riwayat Perubahan
            </p>
            <ul className="max-h-48 divide-y divide-border/70 overflow-y-auto rounded-xl border border-border bg-background/50">
              {viewStore.history.map((hist, index) => {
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

      {buildingDatabase && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-xl animate-[rise-in_0.25s_ease-out]">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Loader2 className="size-7 animate-spin" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Sedang build database…
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Sedang menyiapkan database khusus untuk cabang baru. Mohon tunggu,
              proses ini bisa memakan waktu beberapa saat.
            </p>
          </div>
        </div>
      )}

      {unavailable && (
        <TenantUnavailableOverlay tenant={unavailable} onClose={() => setUnavailable(null)} />
      )}
    </AppShell>
  );
}