"use client";

import { useEffect, useRef, useState } from "react";
import {
  Plus,
  Edit,
  Trash2,
  X,
  Settings,
  Upload,
  CheckCircle2,
  XCircle,
  Eye,
  Lock,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { GlowCard } from "@/components/glow-card";
import { useData } from "@/lib/context/data-context";
import { useCan, useIsAdministrator } from "@/lib/permissions";
import { UserAvatar } from "@/components/user-avatar";
import { ADMIN_ROLE, OWNER_ROLE, hasFullAccessRole, isOwnerRole, ownerRoleFor } from "@/lib/auth";
import { isBackdropClick } from "@/lib/modal";
import { ApiError, getLockedUserIds, isApiMode, revealUserPassword, unlockUser, uploadMedia } from "@/lib/api";
import { slugifyTenantId, tenantFromStore } from "@/lib/tenant";
import { useTenant } from "@/lib/use-tenant";
import { useBranchOptions, useShowBranchFilter } from "@/lib/use-branch-options";
import { DIVISION_LABEL, toRoleDivision, type RoleDivision, type UserRecord as User } from "@/lib/master-data";
import { useClientMounted } from "@/lib/use-client-mounted";
import { usernameFromEmail } from "@/lib/username";
import { TablePagination, paginateRows } from "@/components/table-pagination";

interface UserFormData {
  name: string;
  email: string;
  username: string;
  password: string;
  role: string;
  phone: string;
  store: string;
  fotoKtp: string;
  fotoProfile: string;
  status: "Aktif" | "Nonaktif";
  gajiPokok: string;
  periodeGaji: "Mingguan" | "Bulanan";
  hariGajian: string;
}

function isStoredKtpUrl(value: string) {
  return (
    value.startsWith("https://") ||
    value.startsWith("http://") ||
    value.startsWith("data:image/")
  );
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function compressImageToDataUrl(file: File, startMaxSide = 1200, label = "KTP") {
  try {
    const bitmap = await createImageBitmap(file);
    let maxSide = startMaxSide;
    let quality = 0.75;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");

      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));

      const context = canvas.getContext("2d");

      if (!context) break;

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL("image/jpeg", quality);

      if (dataUrl.length <= 900_000) {
        bitmap.close();

        return dataUrl;
      }

      maxSide = Math.round(maxSide * 0.8);
      quality = Math.max(0.4, quality - 0.1);
    }

    bitmap.close();
  } catch {
    // Biarkan jatuh ke FileReader di bawah.
  }

  const raw = await fileToDataUrl(file);

  if (raw.length > 1_000_000) {
    throw new Error(`Ukuran foto ${label} terlalu besar. Gunakan foto di bawah 1 MB.`);
  }

  return raw;
}

const PAGE_SIZE = 8;

export default function UsersPage() {
  const { roles, setRoles, rolePermissions, setRolePermissions, users, setUsers, stores, storeNames } =
    useData();
  const mounted = useClientMounted();
  const can = useCan();
  const isAdministrator = useIsAdministrator();
  const tenant = useTenant();
  const [search, setSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState("All");
  const [page, setPage] = useState(1);
  const branchOptions = useBranchOptions();
  const showBranchFilter = useShowBranchFilter();

  const tenantStoreName = stores.find(
    (store) =>
      slugifyTenantId(store.tenantId?.trim() || store.storeName) === tenant.id,
  )?.storeName;

  const defaultStore = tenantStoreName ?? storeNames[0] ?? "";

  const pusatStoreName =
    stores.find((store) => tenantFromStore(store).kind === "pusat")?.storeName ??
    "WheelsKopi";

  const assignableStoreNames =
    tenant.kind === "pusat" || !tenantStoreName
      ? storeNames
      : [tenantStoreName];

  const branchFilterOptions =
    tenant.kind === "pusat" || !tenantStoreName
      ? branchOptions
      : [tenantStoreName];

  // Akun yang diblokir sistem. Server menolak daftar ini untuk selain Administrator/Owner.
  const [lockedIds, setLockedIds] = useState<string[]>([]);
  useEffect(() => {
    if (!isApiMode()) return;
    let active = true;
    const load = () => {
      getLockedUserIds()
        .then((ids) => {
          if (active) setLockedIds(ids);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const handleUnlock = async (user: User) => {
    try {
      await unlockUser(String(user.id));
      setLockedIds((ids) => ids.filter((id) => id !== String(user.id)));
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Gagal membuka blokir akun.");
    }
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [profileFile, setProfileFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pwModalUser, setPwModalUser] = useState<User | null>(null);
  const [adminPw, setAdminPw] = useState("");
  const [revealedPassword, setRevealedPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [isRevealing, setIsRevealing] = useState(false);

  const [formData, setFormData] = useState<UserFormData>({
    name: "",
    email: "",
    username: "",
    password: "",
    role: "",
    phone: "",
    store: defaultStore,
    fotoKtp: "",
    fotoProfile: "",
    status: "Aktif",
    gajiPokok: "0",
    periodeGaji: "Bulanan",
    hariGajian: "25",
  });

  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDivision, setNewRoleDivision] = useState<RoleDivision>("penjualan");

  const keepDraft = useRef(false);
  const keepRoleDraft = useRef(false);

  const defaultRole =
    roles.find((role) => role !== ADMIN_ROLE && role !== OWNER_ROLE) ?? "";

  // Semua role Owner digabung menjadi satu pilihan "Owner" mengikuti toko.
  const roleOptions = [
    ...roles.filter((role) => !isOwnerRole(role) && (role === formData.role || role !== ADMIN_ROLE || isAdministrator)),
    ...(isOwnerRole(formData.role)
      ? [formData.role]
      : isAdministrator
        ? [ownerRoleFor(formData.store || pusatStoreName, pusatStoreName)]
        : []),
  ];

  // Hanya Administrator dan Owner pusat yang penempatannya dikunci di pusat.
  const lockedToPusat = (role: string) => hasFullAccessRole(role);

  const storeOptions =
    formData.store && !assignableStoreNames.includes(formData.store)
      ? [formData.store, ...assignableStoreNames]
      : assignableStoreNames;

  const resetUserForm = () => {
    setProfileFile(null);
    setFormData({
      name: "",
      email: "",
      username: "",
      password: "",
      role: defaultRole,
      phone: "",
      store: defaultStore,
      fotoKtp: "",
    fotoProfile: "",
      status: "Aktif",
      gajiPokok: "0",
      periodeGaji: "Bulanan",
      hariGajian: "25",
    });
  };

  // User baru: username mengikuti email selama belum diubah manual.
  const handleEmailChange = (email: string) => {
    const taken = users.map((user) => user.username);

    setFormData((current) => {
      const follows =
        !editingUser &&
        (current.username === "" ||
          current.username === usernameFromEmail(current.email, taken));

      return {
        ...current,
        email,
        username: follows ? usernameFromEmail(email, taken) : current.username,
      };
    });
  };

  const handleAddClick = () => {
    setEditingUser(null);

    if (!keepDraft.current) resetUserForm();

    keepDraft.current = false;
    setIsModalOpen(true);
  };

  const openRoleModal = () => {
    if (!keepRoleDraft.current) setNewRoleName("");

    keepRoleDraft.current = false;
    setIsRoleModalOpen(true);
  };

  const handleEditClick = (user: User) => {
    keepDraft.current = false;
    setEditingUser(user);
    setProfileFile(null);
    setFormData({
      name: user.name,
      email: user.email,
      username: user.username,
      password: "",
      role: user.role,
      phone: user.phone,
      store: user.store ?? defaultStore,
      fotoKtp: user.fotoKtp,
      fotoProfile: user.fotoProfile ?? "",
      status: user.status,
      gajiPokok: String(user.gajiPokok ?? 0),
      periodeGaji: user.periodeGaji ?? "Bulanan",
      hariGajian: user.hariGajian ?? "25",
    });
    setIsModalOpen(true);
  };

  const openRevealPassword = (user: User) => {
    setPwModalUser(user);
    setAdminPw("");
    setRevealedPassword("");
    setPwError("");
  };

  const handleRevealPassword = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!pwModalUser) return;

    setIsRevealing(true);
    setPwError("");

    try {
      const plain = await revealUserPassword(pwModalUser.id, adminPw);
      setRevealedPassword(plain);
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : "Gagal membuka password.");
      setRevealedPassword("");
    } finally {
      setIsRevealing(false);
    }
  };

  const handleDelete = (id: string) => {
    const target = users.find((user) => user.id === id);

    if (target && hasFullAccessRole(target.role)) {
      alert("Akun Administrator/Owner tidak bisa dihapus.");

      return;
    }

    if (confirm("Hapus user ini?")) setUsers(users.filter((u) => u.id !== id));
  };

  const handleToggleStatus = (id: string) => {
    const target = users.find((user) => user.id === id);

    if (target && hasFullAccessRole(target.role)) {
      alert("Status akun Administrator/Owner tidak bisa diubah.");

      return;
    }

    setUsers(
      users.map((u) => {
        if (u.id === id) {
          return { ...u, status: u.status === "Aktif" ? "Nonaktif" : "Aktif" };
        }

        return u;
      }),
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    // Foto KTP tidak lagi diinput di form; data KTP lama tetap dibawa apa adanya.
    const fotoKtp = formData.fotoKtp;

    let fotoProfile = formData.fotoProfile;

    if (profileFile) {
      setIsSaving(true);

      try {
        if (isApiMode()) {
          try {
            fotoProfile = await uploadMedia(profileFile);
          } catch (err) {
            console.warn("Upload foto profil gagal, memakai data URL sementara.", err);
            fotoProfile = await compressImageToDataUrl(profileFile, 480, "profil");
          }
        } else {
          fotoProfile = await compressImageToDataUrl(profileFile, 480, "profil");
        }
      } catch (err) {
        alert(
          err instanceof Error
            ? `Gagal upload foto profil: ${err.message}`
            : "Gagal upload foto profil.",
        );
        setIsSaving(false);

        return;
      } finally {
        setIsSaving(false);
      }
    } else if (!isStoredKtpUrl(fotoProfile)) {
      fotoProfile = "";
    }

    const salary = {
      gajiPokok: Number(formData.gajiPokok) || 0,
      periodeGaji: formData.periodeGaji,
      hariGajian: formData.hariGajian.trim() || "-",
    };

    const role =
      editingUser && hasFullAccessRole(editingUser.role)
        ? editingUser.role
        : hasFullAccessRole(formData.role) && !isAdministrator
          ? defaultRole
          : formData.role;

    if (editingUser) {
      const updatedUser: User = {
        ...editingUser,
        ...formData,
        fotoKtp,
        fotoProfile,
        role,
        store: hasFullAccessRole(role) ? pusatStoreName : formData.store,
        ...salary,
        password: formData.password || editingUser.password || "",
      };

      setUsers(users.map((u) => (u.id === editingUser.id ? updatedUser : u)));
    } else {
      const newUser: User = {
        id: `USR-${Date.now()}`,
        ...formData,
        fotoKtp,
        fotoProfile,
        role,
        store: hasFullAccessRole(role) ? pusatStoreName : formData.store,
        ...salary,
      };

      setUsers([...users, newUser]);
    }

    keepDraft.current = false;
    setProfileFile(null);
    setIsModalOpen(false);
  };

  const divisionOf = (role: string): RoleDivision =>
    rolePermissions.find((entry) => entry.roleName === role)?.division ?? "penjualan";

  // Contoh: "Admin (Penjualan)", "Supervisor Backoffice" -> "Supervisor (Backoffice)".
  const roleLabel = (role: string) => {
    if (isOwnerRole(role)) return OWNER_ROLE;
    if (!role || hasFullAccessRole(role)) return role;
    const label = DIVISION_LABEL[divisionOf(role)];
    const base = role.toLowerCase().endsWith(` ${label.toLowerCase()}`) ? role.slice(0, -label.length - 1) : role;

    return `${base} (${label})`;
  };

  const saveRoleDivision = (role: string, division: RoleDivision) => {
    setRolePermissions((current) =>
      current.some((entry) => entry.roleName === role)
        ? current.map((entry) => (entry.roleName === role ? { ...entry, division } : entry))
        : [...current, { roleName: role, permissions: [], division }],
    );
  };

  const handleAddRole = (e: React.FormEvent) => {
    e.preventDefault();

    let name = newRoleName.trim();
    if (!name) return;
    const taken = (value: string) => roles.some((role) => role.toLowerCase() === value.toLowerCase());
    const existing = roles.find((role) => role.toLowerCase() === name.toLowerCase());

    // Nama role harus unik. Nama yang sama di divisi lain diberi akhiran divisi.
    if (existing && !hasFullAccessRole(existing) && divisionOf(existing) !== newRoleDivision) {
      name = `${existing} ${DIVISION_LABEL[newRoleDivision]}`;
    }
    if (taken(name)) {
      alert(`Role "${name}" sudah ada.`);

      return;
    }

    saveRoleDivision(name, newRoleDivision);
    setRoles([...roles, name]);
    keepRoleDraft.current = false;
    setNewRoleName("");
  };

  const handleDeleteRole = (roleToDelete: string) => {
    if (hasFullAccessRole(roleToDelete)) {
      alert("Role Administrator/Owner tidak bisa dihapus.");

      return;
    }

    const isUsed = users.some((u) => u.role === roleToDelete);

    if (isUsed) {
      alert("Role ini tidak bisa dihapus karena masih digunakan oleh user!");

      return;
    }

    if (confirm(`Hapus role "${roleToDelete}"?`)) {
      setRoles(roles.filter((r: string) => r !== roleToDelete));
    }
  };

  // Pusat melihat semua cabang; website cabang hanya user tokonya sendiri.
  const visibleUsers =
    tenant.kind === "pusat" || !tenantStoreName ? users : users.filter((user) => user.store === tenantStoreName);

  const filteredUsers = visibleUsers.filter((u) => {
    const keyword = search.toLowerCase();
    const matchStore = storeFilter === "All" || u.store === storeFilter;

    const matchSearch =
      u.name.toLowerCase().includes(keyword) ||
      u.email.toLowerCase().includes(keyword);

    return matchStore && matchSearch;
  });

  const { page: currentPage, rows: pagedUsers } = paginateRows(filteredUsers, page, PAGE_SIZE);

  const getRoleBadge = (role: string) => {
    switch (isOwnerRole(role) ? OWNER_ROLE : role) {
      case "Administrator":
        return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border border-red-200 dark:border-red-800";
      case "Owner":
        return "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border border-slate-700 dark:border-slate-300";
      case "Kepala Toko":
        return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-200 dark:border-amber-800";
      case "Finance":
        return "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 border border-purple-200 dark:border-purple-800";
      case "Admin Kantor":
        return "bg-primary-soft text-primary border border-primary/20";
      case "Kasir Toko":
        return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border border-green-200 dark:border-green-800";
      default:
        return "bg-gray-100 text-gray-700 dark:bg-neutral-800 dark:text-gray-300 border border-gray-200 dark:border-neutral-700";
    }
  };

  // Data user ada di browser, tidak di server. Render pertama harus sama dengan
  // hasil server, jadi isi halaman baru ditampilkan setelah mounted.
  if (!mounted) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm text-muted-foreground">Memuat data user...</div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            Management User
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Kelola pengguna, hak akses, dan status aktivasi akun.
          </p>
        </div>

        <GlowCard className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card/95 p-4 shadow-[0_8px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex shrink-0 gap-2">
            {can("user", "input") && (
              <button
                onClick={handleAddClick}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_10px_24px_-14px_var(--primary)] transition-all hover:bg-primary/90"
              >
                <Plus className="size-4" /> Create User
              </button>
            )}
            {isAdministrator && (
              <button
                onClick={openRoleModal}
                className="inline-flex items-center gap-2 rounded-xl border border-border/70 bg-background/70 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/70"
              >
                <Settings className="size-4" /> Kelola Role
              </button>
            )}
          </div>

          <div className="flex w-full flex-col gap-3 text-sm sm:w-auto sm:flex-1 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 sm:flex-1">
              <span className="text-muted-foreground">Cari:</span>
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="field-input w-full sm:max-w-xs bg-background/70"
                placeholder="Cari nama atau email..."
              />
            </div>
            {showBranchFilter && (
              <select
                value={storeFilter}
                onChange={(e) => { setStoreFilter(e.target.value); setPage(1); }}
                className="field-select w-full bg-background/70 sm:ml-auto sm:w-56"
                aria-label="Filter cabang"
              >
                <option value="All">Semua Cabang</option>
                {branchFilterOptions.map((store) => (
                  <option key={store} value={store}>
                    {store}
                  </option>
                ))}
              </select>
            )}
          </div>
          </GlowCard>

        <GlowCard className="overflow-hidden rounded-2xl border border-border/60 bg-card/95 shadow-[0_10px_35px_-24px_rgba(0,0,0,0.4)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="border-b border-border/60 bg-muted/25">
                <tr>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Nama / Username</th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Role Permission</th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Kontak</th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Store</th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Password</th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Gaji</th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground text-center">
                    Status
                  </th>
                  <th className="whitespace-nowrap px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground text-center">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pagedUsers.map((user) => (
                  <tr
                    key={user.id}
                    className="transition-colors hover:bg-muted/25"
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          name={user.name}
                          photo={user.fotoProfile}
                          className="size-9 text-xs"
                        />
                        <div>
                          <div className="font-medium text-foreground">
                            {user.name}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            @{user.username}
                          </div>
                          {lockedIds.includes(String(user.id)) && (
                            <div className="mt-1 flex items-center gap-1.5">
                              <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                                Terblokir
                              </span>
                              <button
                                type="button"
                                onClick={() => handleUnlock(user)}
                                className="rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted"
                              >
                                Buka Blokir
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${getRoleBadge(user.role)}`}
                      >
                        {roleLabel(user.role)}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-muted-foreground text-xs">
                      <div>{user.email}</div>
                      <div>{user.phone}</div>
                    </td>
                    <td className="px-5 py-4 text-xs text-muted-foreground">
                      <span className="inline-flex rounded-full border border-border/60 bg-muted/35 px-2.5 py-1 font-medium text-foreground">
                        {user.store}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs">
                      {isAdministrator ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono tracking-widest text-muted-foreground select-none">••••••••</span>
                          <button
                            type="button"
                            onClick={() => openRevealPassword(user)}
                            className="rounded-lg border border-transparent p-1.5 text-muted-foreground transition-colors hover:border-border/60 hover:bg-muted/60 hover:text-foreground"
                            title="Lihat password"
                            aria-label="Lihat password"
                          >
                            <Eye className="size-4" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-muted-foreground/60">-</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs">
                      <div className="font-mono font-semibold text-foreground">
                        {new Intl.NumberFormat("id-ID", {
                          style: "currency",
                          currency: "IDR",
                          maximumFractionDigits: 0,
                        }).format(user.gajiPokok ?? 0)}
                      </div>
                      <div className="text-muted-foreground">
                        {user.periodeGaji ?? "Bulanan"} ·{" "}
                        {user.hariGajian ?? "-"}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-center">
                      {can("user", "edit") ? (
                        <button
                          onClick={() => handleToggleStatus(user.id)}
                          disabled={
                            hasFullAccessRole(user.role)
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${user.status === "Aktif" ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300" : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300"}`}
                        >
                          {user.status === "Aktif" ? (
                            <CheckCircle2 className="size-3" />
                          ) : (
                            <XCircle className="size-3" />
                          )}
                          {user.status}
                        </button>
                      ) : (
                        // Hanya lihat: status tampil sebagai label, bukan tombol.
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${user.status === "Aktif" ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300" : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300"}`}
                        >
                          {user.status === "Aktif" ? (
                            <CheckCircle2 className="size-3" />
                          ) : (
                            <XCircle className="size-3" />
                          )}
                          {user.status}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-center gap-2">
                        {can("user", "edit") && (
                          <button
                            onClick={() => handleEditClick(user)}
                            className="rounded-lg border border-primary/20 bg-primary-soft/60 p-2 text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                            title="Edit user"
                          >
                            <Edit className="size-4" />
                          </button>
                        )}
                        {can("user", "delete") && (
                          <button
                            onClick={() => handleDelete(user.id)}
                            disabled={hasFullAccessRole(user.role)}
                            title={
                              hasFullAccessRole(user.role)
                                ? "Akun Administrator/Owner tidak bisa dihapus"
                                : "Hapus user"
                            }
                            className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-600 transition-colors hover:bg-red-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-300"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-5 py-12 text-center text-muted-foreground"
                    >
                      Belum ada data user. Silakan klik &ldquo;Create
                      User&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={filteredUsers.length} onPageChange={setPage} />
        </GlowCard>
      </div>

      {/* MODAL 1: FORM USER */}
      {isModalOpen && (
        <div
          onMouseDown={(event) => {
            if (!isBackdropClick(event)) return;

            keepDraft.current = true;
            setIsModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
        >
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl animate-[rise-in_0.25s_ease-out] max-h-[92vh] flex flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-border bg-muted/30 px-6 py-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Management User</p>
                <h2 className="mt-1 text-xl font-bold text-foreground">
                  {editingUser ? "Edit Data User" : "Daftarkan User Baru"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">Lengkapi informasi akun, akses, dan data gaji dengan rapi.</p>
              </div>
              <button
                onClick={() => {
                  keepDraft.current = false;
                  resetUserForm();
                  setIsModalOpen(false);
                }}
                className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                aria-label="Tutup"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto">
              <div className="space-y-6 px-6 py-5">
                <section className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">1</span>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Informasi Pribadi</h3>
                      <p className="text-xs text-muted-foreground">Identitas dasar pengguna.</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Nama Lengkap <span className="text-primary">*</span></span>
                      <input required type="text" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="field-input w-full px-3 py-2.5" placeholder="Nama lengkap" />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">E-mail <span className="text-primary">*</span></span>
                      <input required type="email" value={formData.email} onChange={(e) => handleEmailChange(e.target.value)} className="field-input w-full px-3 py-2.5" placeholder="nama@email.com" />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">No. Telepon <span className="text-primary">*</span></span>
                      <input required type="text" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className="field-input w-full px-3 py-2.5" placeholder="08xxxxxxxxxx" />
                    </label>
                  </div>
                </section>

                <div className="h-px bg-border" />

                <section className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">2</span>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Akses & Penempatan</h3>
                      <p className="text-xs text-muted-foreground">Role, store, dan kredensial login.</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Role Permission <span className="text-primary">*</span></span>
                      <select
                        value={formData.role}
                        onChange={(e) => {
                          const nextRole = e.target.value;
                          setFormData({ ...formData, role: nextRole, store: nextRole === ADMIN_ROLE ? pusatStoreName : formData.store });
                        }}
                        disabled={Boolean(editingUser && hasFullAccessRole(editingUser.role))}
                        className="field-select w-full px-3 py-2.5 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {roleOptions.map((r: string) => (
                          <option key={r} value={r}>{roleLabel(r)}</option>
                        ))}
                      </select>
                    </label>
                    {tenant.kind === "pusat" && (
<label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Store</span>
                      <select
                        value={formData.role === ADMIN_ROLE ? pusatStoreName : formData.store}
                        onChange={(e) => {
                          const store = e.target.value;
                          setFormData({ ...formData, store, role: isOwnerRole(formData.role) ? ownerRoleFor(store, pusatStoreName) : formData.role });
                        }}
                        disabled={formData.role === ADMIN_ROLE || Boolean(editingUser && lockedToPusat(editingUser.role))}
                        className="field-select w-full px-3 py-2.5 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {storeOptions.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      {formData.role === ADMIN_ROLE && (
                        <p className="mt-1.5 text-[11px] text-muted-foreground">Administrator otomatis ditempatkan di WheelsKopi.</p>
                      )}
                    </label>
)}
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Username <span className="text-primary">*</span></span>
                      <input required type="text" value={formData.username} onChange={(e) => setFormData({ ...formData, username: e.target.value })} className="field-input w-full px-3 py-2.5" placeholder="username" />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Password {!editingUser && <span className="text-primary">*</span>}</span>
                      <input required={!editingUser} type="password" value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="field-input w-full px-3 py-2.5" placeholder={editingUser ? "Kosongkan jika tidak diubah" : "Minimal 8 karakter"} />
                    </label>
                  </div>
                </section>

                <div className="h-px bg-border" />

                <section className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">3</span>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Gaji & Dokumen</h3>
                      <p className="text-xs text-muted-foreground">Pengaturan gaji dan identitas dokumen.</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Gaji Pokok (Rp)</span>
                      <input type="number" min={0} value={formData.gajiPokok} onChange={(e) => setFormData({ ...formData, gajiPokok: e.target.value })} className="field-input w-full px-3 py-2.5" placeholder="0" />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">Periode Gajian</span>
                      <select
                        value={formData.periodeGaji}
                        onChange={(e) => {
                          const value = e.target.value;

                          if (value === "Mingguan" || value === "Bulanan") {
                            setFormData({ ...formData, periodeGaji: value });
                          }
                        }}
                        className="field-select w-full px-3 py-2.5"
                      >
                        <option value="Bulanan">Bulanan</option>
                        <option value="Mingguan">Mingguan</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-foreground">{formData.periodeGaji === "Mingguan" ? "Hari Gajian" : "Tanggal Gajian"}</span>
                      <input type="text" value={formData.hariGajian} onChange={(e) => setFormData({ ...formData, hariGajian: e.target.value })} className="field-input w-full px-3 py-2.5" placeholder={formData.periodeGaji === "Mingguan" ? "Contoh: Jumat" : "Contoh: 25"} />
                    </label>
                  </div>
                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-foreground">
                      Foto Profil <span className="font-normal text-muted-foreground">(opsional)</span>
                    </span>
                    <div className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-3.5">
                      <UserAvatar
                        name={formData.name}
                        photo={isStoredKtpUrl(formData.fotoProfile) ? formData.fotoProfile : ""}
                        className="size-12 text-base"
                      />
                      <label className="min-w-0 flex-1 cursor-pointer">
                        <span className="flex items-center gap-1.5 text-sm font-medium text-foreground"><Upload className="size-3.5" /> Upload foto profil</span>
                        <span className="block truncate text-xs text-muted-foreground">{profileFile?.name || (formData.fotoProfile && !isStoredKtpUrl(formData.fotoProfile) ? formData.fotoProfile : "Kosong = huruf depan nama")}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];

                            if (!file) return;

                            setProfileFile(file);
                            setFormData({ ...formData, fotoProfile: file.name });
                          }}
                        />
                      </label>
                      {(profileFile || formData.fotoProfile) && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileFile(null);
                            setFormData({ ...formData, fotoProfile: "" });
                          }}
                          className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-border bg-muted/20 px-6 py-4">
                <button
                  type="button"
                  onClick={() => {
                    keepDraft.current = false;
                    resetUserForm();
                    setIsModalOpen(false);
                  }}
                  className="rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  Batal
                </button>
                <button type="submit" disabled={isSaving} className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_10px_24px_-14px_var(--primary)] hover:bg-primary/90 disabled:opacity-60 transition-colors">
                  {isSaving ? "Mengupload..." : editingUser ? "Simpan Perubahan" : "Simpan User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: KELOLA ROLE */}
      {isRoleModalOpen && (
        <div
          onMouseDown={(event) => {
            if (!isBackdropClick(event)) return;

            keepRoleDraft.current = true;
            setIsRoleModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card shadow-2xl animate-[rise-in_0.25s_ease-out]">
            <div className="flex items-start justify-between gap-4 border-b border-border bg-muted/30 px-6 py-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Pengaturan</p>
                <h2 className="mt-1 text-lg font-bold text-foreground">Kelola Pilihan Role</h2>
                <p className="mt-1 text-sm text-muted-foreground">Tambah atau hapus role yang tersedia.</p>
              </div>
              <button
                onClick={() => {
                  keepRoleDraft.current = false;
                  setNewRoleName("");
                  setIsRoleModalOpen(false);
                }}
                className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                aria-label="Tutup"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {roles.filter((role) => role === OWNER_ROLE || !isOwnerRole(role)).map((role: string) => (
                  <div
                    key={role}
                    className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/20 px-3.5 py-3"
                  >
                    <span className="text-sm font-medium text-foreground">
                      {role}
                    </span>
                    <div className="ml-auto mr-2">
                      {!hasFullAccessRole(role) && !isOwnerRole(role) && (
                        <select
                          value={divisionOf(role)}
                          onChange={(e) =>
                            saveRoleDivision(role, toRoleDivision(e.target.value))
                          }
                          className="field-select w-36 px-2 py-1.5 text-xs"
                          aria-label={`Divisi role ${role}`}
                        >
                          <option value="penjualan">Penjualan</option>
                          <option value="backoffice">Backoffice</option>
                          <option value="mekanik">Mekanik</option>
                        </select>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteRole(role)}
                      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                      aria-label={`Hapus role ${role}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddRole}
                className="flex flex-wrap gap-2 border-t border-border/70 pt-5"
              >
                <select
                  value={newRoleDivision}
                  onChange={(e) => setNewRoleDivision(toRoleDivision(e.target.value))}
                  className="field-select w-full px-3 py-2.5"
                  aria-label="Divisi role baru"
                >
                  <option value="penjualan">Role untuk Penjualan</option>
                  <option value="backoffice">Role untuk Backoffice</option>
                  <option value="mekanik">Role untuk Mekanik</option>
                </select>
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="Nama role baru..."
                  className="field-input flex-1 px-3 py-2.5"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                >
                  Tambah
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
      {pwModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
          onClick={(e) => {
            if (isBackdropClick(e)) setPwModalUser(null);
          }}
        >
          <GlowCard className="w-full max-w-md overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border bg-muted/30 px-6 py-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Keamanan</p>
                <h2 className="mt-1 text-lg font-bold text-foreground flex items-center gap-2">
                  <Lock className="size-4 text-primary" /> Lihat Password User
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {pwModalUser.name} <span className="text-muted-foreground/70">(@{pwModalUser.username})</span>
                </p>
              </div>
              <button onClick={() => setPwModalUser(null)} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" aria-label="Tutup">
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleRevealPassword} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">
                  Password Administrator Anda
                </label>
                <input
                  type="password"
                  required
                  value={adminPw}
                  onChange={(e) => setAdminPw(e.target.value)}
                  className="field-input w-full px-3 py-2.5"
                  placeholder="Masukkan password Anda"
                  autoFocus
                />
                <p className="text-[11px] text-muted-foreground mt-2 leading-relaxed">
                  Password user didekripsi dengan AES dan hanya ditampilkan ke Administrator.
                </p>
              </div>
              {pwError && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600 dark:border-red-900/40 dark:bg-red-950/20">{pwError}</p>}
              {revealedPassword && (
                <div className="rounded-xl border border-primary/20 bg-primary-soft/40 px-4 py-3">
                  <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground mb-1.5">Password user</p>
                  <p className="font-mono text-sm font-semibold text-foreground break-all select-all">{revealedPassword}</p>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-border/60">
                <button type="button" onClick={() => setPwModalUser(null)} className="rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors">
                  Tutup
                </button>
                <button type="submit" disabled={isRevealing} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors">
                  {isRevealing ? "Memverifikasi..." : "Tampilkan Password"}
                </button>
              </div>
            </form>
          </GlowCard>
        </div>
      )}

    </AppShell>

  );
}