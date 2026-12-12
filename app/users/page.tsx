"use client";

import { useRef, useState } from "react";
import {
  Plus,
  Edit,
  Trash2,
  X,
  ShieldAlert,
  Settings,
  Upload,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { GlowCard } from "@/components/glow-card";
import { useData } from "@/lib/context/data-context";
import { useCan, useIsAdministrator } from "@/lib/permissions";
import { ADMIN_ROLE, OWNER_ROLE, hasFullAccessRole } from "@/lib/auth";
import { isBackdropClick } from "@/lib/modal";
import { isApiMode, uploadMedia } from "@/lib/api";
import { slugifyTenantId, tenantFromStore } from "@/lib/tenant";
import { useTenant } from "@/lib/use-tenant";
import { useBranchOptions } from "@/lib/use-branch-options";
import type { UserRecord as User } from "@/lib/master-data";

interface UserFormData {
  name: string;
  email: string;
  username: string;
  password: string;
  role: string;
  phone: string;
  store: string;
  fotoKtp: string;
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

async function compressImageToDataUrl(file: File) {
  try {
    const bitmap = await createImageBitmap(file);
    let maxSide = 1200;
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
    throw new Error("Ukuran foto KTP terlalu besar. Gunakan foto di bawah 1 MB.");
  }

  return raw;
}

export default function UsersPage() {
  const { roles, setRoles, users, setUsers, stores, storeNames } = useData();
  const can = useCan();
  const isAdministrator = useIsAdministrator();
  const tenant = useTenant();
  const [search, setSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState("All");
  const branchOptions = useBranchOptions();

  const tenantStoreName = stores.find(
    (store) =>
      slugifyTenantId(store.tenantId?.trim() || store.storeName) === tenant.id,
  )?.storeName;

  const defaultStore = tenantStoreName ?? storeNames[0] ?? "";

  const pusatStoreName =
    stores.find((store) => tenantFromStore(store).kind === "pusat")?.storeName ??
    "Wheels Pusat";

  const assignableStoreNames =
    tenant.kind === "pusat" || !tenantStoreName
      ? storeNames
      : [tenantStoreName];

  const branchFilterOptions =
    tenant.kind === "pusat" || !tenantStoreName
      ? branchOptions
      : [tenantStoreName];

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [formData, setFormData] = useState<UserFormData>({
    name: "",
    email: "",
    username: "",
    password: "",
    role: "",
    phone: "",
    store: defaultStore,
    fotoKtp: "",
    status: "Aktif",
    gajiPokok: "0",
    periodeGaji: "Bulanan",
    hariGajian: "25",
  });

  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");

  const keepDraft = useRef(false);
  const keepRoleDraft = useRef(false);

  const defaultRole =
    roles.find((role) => role !== ADMIN_ROLE && role !== OWNER_ROLE) ?? "";

  const roleOptions = roles.filter((role) => {
    if (role === formData.role) return true;

    return role !== ADMIN_ROLE && role !== OWNER_ROLE
      ? true
      : isAdministrator;
  });

  const storeOptions =
    formData.store && !assignableStoreNames.includes(formData.store)
      ? [formData.store, ...assignableStoreNames]
      : assignableStoreNames;

  const resetUserForm = () => {
    setKtpFile(null);
    setFormData({
      name: "",
      email: "",
      username: "",
      password: "",
      role: defaultRole,
      phone: "",
      store: defaultStore,
      fotoKtp: "",
      status: "Aktif",
      gajiPokok: "0",
      periodeGaji: "Bulanan",
      hariGajian: "25",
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
    setKtpFile(null);
    setFormData({
      name: user.name,
      email: user.email,
      username: user.username,
      password: "",
      role: user.role,
      phone: user.phone,
      store: user.store ?? defaultStore,
      fotoKtp: user.fotoKtp,
      status: user.status,
      gajiPokok: String(user.gajiPokok ?? 0),
      periodeGaji: user.periodeGaji ?? "Bulanan",
      hariGajian: user.hariGajian ?? "25",
    });
    setIsModalOpen(true);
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

    let fotoKtp = formData.fotoKtp;

    if (ktpFile) {
      setIsSaving(true);

      try {
        if (isApiMode()) {
          try {
            fotoKtp = await uploadMedia(ktpFile);
          } catch (err) {
            console.warn(
              "Upload Cloudinary gagal, memakai data URL sementara.",
              err,
            );
            fotoKtp = await compressImageToDataUrl(ktpFile);
          }
        } else {
          fotoKtp = await compressImageToDataUrl(ktpFile);
        }
      } catch (err) {
        alert(
          err instanceof Error
            ? `Gagal upload foto KTP: ${err.message}`
            : "Gagal upload foto KTP.",
        );
        setIsSaving(false);

        return;
      } finally {
        setIsSaving(false);
      }
    } else if (!isStoredKtpUrl(fotoKtp)) {
      fotoKtp = "";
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
        role,
        store: hasFullAccessRole(role) ? pusatStoreName : formData.store,
        ...salary,
      };

      setUsers([...users, newUser]);
    }

    keepDraft.current = false;
    setKtpFile(null);
    setIsModalOpen(false);
  };

  const handleAddRole = (e: React.FormEvent) => {
    e.preventDefault();

    if (newRoleName.trim() !== "" && !roles.includes(newRoleName.trim())) {
      setRoles([...roles, newRoleName.trim()]);
      keepRoleDraft.current = false;
      setNewRoleName("");
    }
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

  const visibleUsers =
    tenant.kind === "pusat" || !tenantStoreName
      ? users
      : users.filter((user) => user.store === tenantStoreName);

  const filteredUsers = visibleUsers.filter((u) => {
    const keyword = search.toLowerCase();
    const matchStore = storeFilter === "All" || u.store === storeFilter;

    const matchSearch =
      u.name.toLowerCase().includes(keyword) ||
      u.email.toLowerCase().includes(keyword);

    return matchStore && matchSearch;
  });

  const getRoleBadge = (role: string) => {
    switch (role) {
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

        <GlowCard className="flex flex-col gap-3 bg-card p-4 rounded-xl border border-border shadow-sm sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex shrink-0 gap-2">
            {can("user", "input") && (
              <button
                onClick={handleAddClick}
                className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                <Plus className="size-4" /> Create User
              </button>
            )}
            {isAdministrator && (
              <button
                onClick={openRoleModal}
                className="flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                <Settings className="size-4" /> Kelola Role
              </button>
            )}
          </div>

          <div className="flex w-full flex-col gap-2 text-sm sm:w-auto sm:flex-1 sm:flex-row sm:items-center">
            <span className="text-muted-foreground">Cari:</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="field-input w-full sm:w-64"
              placeholder="Cari nama atau email..."
            />
            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="field-select w-full sm:ml-auto sm:w-56"
              aria-label="Filter cabang"
            >
              <option value="All">Semua Cabang</option>
              {branchFilterOptions.map((store) => (
                <option key={store} value={store}>
                  {store}
                </option>
              ))}
            </select>
          </div>
          </GlowCard>

        <GlowCard className="surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Nama / Username</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Role Permission</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Kontak</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Store</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Gaji</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">
                    Foto KTP
                  </th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">
                    Status
                  </th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground text-center">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredUsers.map((user) => (
                  <tr
                    key={user.id}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    <td className="px-5 py-4">
                      <div className="font-medium text-foreground">
                        {user.name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        @{user.username}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${getRoleBadge(user.role)}`}
                      >
                        {user.role}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-muted-foreground text-xs">
                      <div>{user.email}</div>
                      <div>{user.phone}</div>
                    </td>
                    <td className="px-5 py-4 text-xs text-muted-foreground">
                      <span className="inline-flex rounded-full border border-border bg-muted/50 px-2.5 py-1 font-medium text-foreground">
                        {user.store}
                      </span>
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
                      {user.fotoKtp && isStoredKtpUrl(user.fotoKtp) ? (
                        <div className="h-10 w-16 rounded bg-muted overflow-hidden border border-border mx-auto">
                          <img
                            src={user.fotoKtp}
                            alt="KTP"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {user.fotoKtp ? "KTP perlu upload ulang" : "-"}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-center">
                      <button
                        onClick={() => handleToggleStatus(user.id)}
                        disabled={
                          !can("user", "edit") || hasFullAccessRole(user.role)
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${user.status === "Aktif" ? "bg-success text-[#04150f] hover:bg-success/90" : "bg-red-600 text-white hover:bg-red-700"}`}
                      >
                        {user.status === "Aktif" ? (
                          <CheckCircle2 className="size-3" />
                        ) : (
                          <XCircle className="size-3" />
                        )}
                        {user.status}
                      </button>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex justify-center gap-2">
                        {can("user", "edit") && (
                          <button
                            onClick={() => handleEditClick(user)}
                            className="rounded-lg bg-primary p-2 text-primary-foreground hover:bg-primary/90 transition-colors"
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
                                : undefined
                            }
                            className="rounded-lg bg-red-600 p-2 text-white hover:bg-red-700 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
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
          <div className="w-full max-w-xl rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] max-h-[90vh] overflow-y-auto liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">
                {editingUser ? "Edit Data User" : "Daftarkan User Baru"}
              </h2>
              <button
                onClick={() => {
                  keepDraft.current = false;
                  resetUserForm();
                  setIsModalOpen(false);
                }}
                className="text-muted-foreground hover:text-red-500 transition-colors"
              >
                <X className="size-6" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Nama Lengkap
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder="Nama..."
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    E-mail
                  </label>
                  <input
                    required
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder="Email..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    No. Telepon
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder="0812..."
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Role Permission
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) => {
                      const nextRole = e.target.value;

                      setFormData({
                        ...formData,
                        role: nextRole,
                        store: hasFullAccessRole(nextRole)
                          ? pusatStoreName
                          : formData.store,
                      });
                    }}
                    disabled={Boolean(editingUser && hasFullAccessRole(editingUser.role))}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {roleOptions.map((r: string) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-foreground">
                  Cabang / Store Penempatan
                </label>
                <select
                  value={formData.store}
                  onChange={(e) =>
                    setFormData({ ...formData, store: e.target.value })
                  }
                  disabled={hasFullAccessRole(formData.role)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {storeOptions.map((store) => (
                    <option key={store} value={store}>
                      {store}
                    </option>
                  ))}
                </select>
                {hasFullAccessRole(formData.role) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Administrator/Owner otomatis ditempatkan di Wheels Pusat.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Username (Untuk Login)
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder="Username..."
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Password
                  </label>
                  <input
                    required={!editingUser}
                    type="password"
                    value={formData.password}
                    onChange={(e) =>
                      setFormData({ ...formData, password: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder={
                      editingUser
                        ? "Kosongkan jika tidak diubah"
                        : "Password..."
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-border pt-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Gaji Pokok
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formData.gajiPokok}
                    onChange={(e) =>
                      setFormData({ ...formData, gajiPokok: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Periode Gaji
                  </label>
                  <select
                    value={formData.periodeGaji}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        periodeGaji:
                          e.target.value === "Mingguan"
                            ? "Mingguan"
                            : "Bulanan",
                      })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                  >
                    <option value="Bulanan">Bulanan</option>
                    <option value="Mingguan">Mingguan</option>
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Hari / Tanggal Gajian
                  </label>
                  <input
                    type="text"
                    value={formData.hariGajian}
                    onChange={(e) =>
                      setFormData({ ...formData, hariGajian: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                    placeholder="25 atau Jumat"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-border pt-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Upload Foto KTP (Opsional)
                  </label>
                  <div className="flex items-center gap-4">
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted transition-colors">
                      <Upload className="size-4" /> Pilih Foto
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];

                          if (file) {
                            setKtpFile(file);
                            setFormData({
                              ...formData,
                              fotoKtp: URL.createObjectURL(file),
                            });
                          }
                        }}
                      />
                    </label>
                    {(ktpFile || isStoredKtpUrl(formData.fotoKtp)) && (
                      <div className="h-10 w-16 rounded border border-border overflow-hidden">
                        <img
                          src={formData.fotoKtp}
                          alt="Preview KTP"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Status Akses
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status:
                          e.target.value === "Aktif" ? "Aktif" : "Nonaktif",
                      })
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary outline-none"
                  >
                    <option value="Aktif">Aktif (Bisa Login)</option>
                    <option value="Nonaktif">Nonaktif (Diblokir)</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl bg-primary-soft p-4 text-sm text-accent-foreground border border-primary/20">
                <div className="flex items-center gap-2 font-semibold mb-1">
                  <ShieldAlert className="size-4" /> Catatan
                </div>
                <p className="text-xs opacity-80">
                  Pastikan KTP diunggah dengan jelas dan password dicatat. Jika
                  status Nonaktif, user tidak akan bisa login ke sistem.
                </p>
              </div>

              <div className="mt-6 flex justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    keepDraft.current = false;
                    resetUserForm();
                    setIsModalOpen(false);
                  }}
                  className="rounded-lg px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-sm disabled:opacity-60"
                >
                  {isSaving ? "Mengunggah..." : "Simpan Data"}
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
          <div className="w-full max-w-md rounded-2xl p-6 animate-[rise-in_0.3s_ease-out] liquid-glass">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-foreground">
                Kelola Pilihan Role
              </h2>
              <button
                onClick={() => {
                  keepRoleDraft.current = false;
                  setNewRoleName("");
                  setIsRoleModalOpen(false);
                }}
                className="text-muted-foreground hover:text-red-500 transition-colors"
              >
                <X className="size-6" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {roles.map((role: string) => (
                  <div
                    key={role}
                    className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3"
                  >
                    <span className="text-sm font-medium text-foreground">
                      {role}
                    </span>
                    <button
                      onClick={() => handleDeleteRole(role)}
                      className="text-muted-foreground hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddRole}
                className="mt-6 flex gap-2 border-t border-border pt-6"
              >
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="Nama role baru..."
                  className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Tambah
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
