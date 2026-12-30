"use client";

import { useRef, useState } from "react";
import {
  Check,
  Edit3,
  Eraser,
  LockKeyhole,
  Save,
  ShieldCheck,
  TriangleAlert,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useData } from "@/lib/context/data-context";
import {
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  fetchJson,
  isApiMode,
} from "@/lib/api";
import { TablePagination, paginateRows } from "@/components/table-pagination";
import { closeOnBackdrop } from "@/lib/modal";
import { useClientMounted } from "@/lib/use-client-mounted";
import { hasFullAccessRole, isOwnerRole, OWNER_ROLE, SESSION_KEY } from "@/lib/auth";
import {
  MODULE_GROUPS,
  useIsAdministrator,
  type PermissionAction,
} from "@/lib/permissions";
import {
  CATEGORY_CUSTOM_KEY,
  FINANCE_FIELDS,
  LIMIT_CATEGORIES,
  LIMIT_MODULES,
  categoryKey,
  defaultCategoryKeys,
  financeHideKey,
  seesAllSpend,
  SPEND_ALL_KEY,
  SPEND_OWN_KEY,
  isCategoryKey,
  isFinanceHideKey,
  type LimitCategory,
  type LimitModule,
} from "@/lib/role-limits";
import {
  rolePermissions as defaultRolePermissions,
  roles as defaultRoleNames,
  type RolePermission,
} from "@/lib/master-data";

function actionLabel(action: PermissionAction) {
  const labels: Record<PermissionAction, string> = {
    view: "View",
    input: "Input",
    edit: "Edit",
    delete: "Delete",
  };

  return labels[action];
}

const PAGE_SIZE = 8;

export default function UtilityPage() {
  const { roles, rolePermissions, setRolePermissions } = useData();
  const storedIsAdministrator = useIsAdministrator();
  const clientMounted = useClientMounted();
  const isAdministrator = clientMounted ? storedIsAdministrator : true;
  const apiMode = isApiMode();
  const activeRoles = apiMode
    ? roles
    : clientMounted
      ? roles
      : defaultRoleNames;

  const activeRolePermissions = apiMode
    ? rolePermissions
    : clientMounted
      ? rolePermissions
      : defaultRolePermissions;

  const [editingRole, setEditingRole] = useState<RolePermission | null>(null);
  const [selectedTab, setSelectedTab] = useState(0);
  const [page, setPage] = useState(1);
  const roleDraft = useRef<RolePermission | null>(null);
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Satu sumber role dengan "Kelola Role" di Management User: data dari
  // backend (mode API) atau koleksi lokal (mode static), bukan gabungan
  // daftar default.
  // Owner cabang selalu akses penuh di tokonya, jadi tidak perlu diatur di sini.
  const allRoles = activeRoles.filter((role) => role === OWNER_ROLE || !isOwnerRole(role));
  const { page: currentPage, rows: pagedRoles, start: pageStart } = paginateRows(allRoles, page, PAGE_SIZE);

  const getRolePermissions = (roleName: string) =>
    activeRolePermissions.find((entry) => entry.roleName === roleName) ?? {
      roleName,
      permissions: [],
    };

  const openEditor = (roleName: string) => {
    if (!isAdministrator || hasFullAccessRole(roleName)) return;

    if (roleDraft.current?.roleName === roleName) {
      setEditingRole(roleDraft.current);
      roleDraft.current = null;
    } else {
      setEditingRole({
        roleName,
        permissions: [...getRolePermissions(roleName).permissions],
      });
    }

    setSelectedTab(0);
  };

  const softCloseEditor = () => {
    roleDraft.current = editingRole;
    setEditingRole(null);
  };

  const hardCloseEditor = () => {
    roleDraft.current = null;
    setEditingRole(null);
  };

  const toggleAction = (moduleId: string, action: PermissionAction) => {
    if (!editingRole) return;

    const permission = `${moduleId}_${action}`;

    const permissions = editingRole.permissions.includes(permission)
      ? editingRole.permissions.filter((entry) => entry !== permission)
      : [...editingRole.permissions, permission];

    setEditingRole({ ...editingRole, permissions });
  };

  const toggleModule = (moduleId: string, actions: PermissionAction[]) => {
    if (!editingRole) return;

    const modulePermissions = actions.map((action) => `${moduleId}_${action}`);

    const allChecked = modulePermissions.every((permission) =>
      editingRole.permissions.includes(permission),
    );

    const permissions = allChecked
      ? editingRole.permissions.filter(
          (entry) => !entry.startsWith(`${moduleId}_`),
        )
      : [...new Set([...editingRole.permissions, ...modulePermissions])];

    setEditingRole({ ...editingRole, permissions });
  };

  // Kategori yang tercentang: hasil atur sendiri, atau aturan bawaan bila belum diatur.
  const categoryKeys = () => {
    if (!editingRole) return [];
    return editingRole.permissions.includes(CATEGORY_CUSTOM_KEY)
      ? editingRole.permissions.filter(isCategoryKey)
      : [CATEGORY_CUSTOM_KEY, ...defaultCategoryKeys(getRolePermissions(editingRole.roleName).division)];
  };

  const toggleCategory = (module: LimitModule, category: LimitCategory) => {
    if (!editingRole) return;

    const key = categoryKey(module, category);
    const current = categoryKeys();
    const next = current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key];

    setEditingRole({
      ...editingRole,
      permissions: [...editingRole.permissions.filter((entry) => !isCategoryKey(entry)), ...next],
    });
  };

  const resetCategories = () => {
    if (!editingRole) return;

    setEditingRole({ ...editingRole, permissions: editingRole.permissions.filter((entry) => !isCategoryKey(entry)) });
  };

  const toggleFinanceField = (key: string) => {
    if (!editingRole) return;

    const permissions = editingRole.permissions.includes(key)
      ? editingRole.permissions.filter((entry) => entry !== key)
      : [...editingRole.permissions, key];

    setEditingRole({ ...editingRole, permissions });
  };

  const spendAll = () =>
    !!editingRole && seesAllSpend(editingRole.permissions, getRolePermissions(editingRole.roleName).division);

  const toggleSpendScope = () => {
    if (!editingRole) return;

    const rest = editingRole.permissions.filter((entry) => entry !== SPEND_ALL_KEY && entry !== SPEND_OWN_KEY);
    setEditingRole({ ...editingRole, permissions: [...rest, spendAll() ? SPEND_OWN_KEY : SPEND_ALL_KEY] });
  };

  // Spend dan Purchase sekarang satu centang (PO masuk ke Spend).
  const toggleFinanceSpend = () => {
    if (!editingRole) return;

    const keys = [financeHideKey("spend"), financeHideKey("purchase")];
    const hidden = keys.some((key) => editingRole.permissions.includes(key));
    const rest = editingRole.permissions.filter((entry) => !keys.includes(entry));
    setEditingRole({ ...editingRole, permissions: hidden ? rest : [...rest, keys[0]] });
  };

  const toggleTab = () => {
    if (!editingRole) return;

    const modules = MODULE_GROUPS[selectedTab].modules;

    const tabPermissions = modules.flatMap((module) =>
      module.actions.map((action) => `${module.id}_${action}`),
    );

    const allChecked = tabPermissions.every((permission) =>
      editingRole.permissions.includes(permission),
    );

    const permissions = allChecked
      ? editingRole.permissions.filter(
          (entry) =>
            !modules.some((module) => entry.startsWith(`${module.id}_`)),
        )
      : [...new Set([...editingRole.permissions, ...tabPermissions])];

    setEditingRole({ ...editingRole, permissions });
  };

  const handleResetData = async () => {
    if (!isAdministrator || resetConfirm !== "HAPUS DATA" || resetting) return;
    if (!confirm("Yakin hapus seluruh data kecuali user Administrator dan store WheelsKopi? Tindakan ini tidak bisa dibatalkan.")) return;
    setResetting(true);
    setResetMessage(null);
    try {
      const result = await fetchJson<{ ok: boolean; droppedDatabases?: string[] }>("/api/v1/admin/reset-data", {
        method: "POST",
        body: JSON.stringify({ confirm: resetConfirm }),
      });
      setResetConfirm("");
      const dropped = result.droppedDatabases?.join(", ") || "tidak ada";
      alert(`Data berhasil direset. Sisa: user Administrator dan store WheelsKopi.\nDatabase cabang yang dihapus: ${dropped}`);
      // Buang cache lama (termasuk cabang yang sedang dibuka), login tetap.
      const keep = [ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, SESSION_KEY];
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("wheelskopi_") && !keep.includes(key)) localStorage.removeItem(key);
      }
      window.location.reload();
    } catch (err) {
      setResetMessage({ tone: "error", text: err instanceof Error ? err.message : "Gagal reset data." });
    } finally {
      setResetting(false);
    }
  };

  const savePermissions = () => {
    if (!editingRole || !isAdministrator || hasFullAccessRole(editingRole.roleName)) {
      return;
    }

    const exists = rolePermissions.some(
      (entry) => entry.roleName === editingRole.roleName,
    );

    if (exists) {
      setRolePermissions(
        rolePermissions.map((entry) =>
          entry.roleName === editingRole.roleName ? { ...entry, ...editingRole } : entry,
        ),
      );
    } else {
      setRolePermissions([...rolePermissions, editingRole]);
    }

    roleDraft.current = null;
    setEditingRole(null);
  };

  const selectedGroup = MODULE_GROUPS[selectedTab];

  const selectedTabPermissions = selectedGroup.modules.flatMap((module) =>
    module.actions.map((action) => `${module.id}_${action}`),
  );

  const selectedTabAllChecked =
    selectedTabPermissions.length > 0 &&
    selectedTabPermissions.every((permission) =>
      editingRole?.permissions.includes(permission),
    );

  return (
    <AppShell>
      <div className="w-full space-y-4">
        <section className="liquid-glass w-full rounded-2xl p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Wrench className="size-5" />
              </span>
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight">
                  Utility
                </h1>
                <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                  Atur izin setiap role. Semua pengguna dengan role yang sama
                  otomatis mengikuti izin ini. Hanya Administrator/Owner yang
                  dapat mengubah pengaturan.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-primary">
                <LockKeyhole className="size-3.5" />
                Administrator / Owner
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-muted-foreground">
                <Users className="size-3.5" />
                {allRoles.length} role
              </span>
            </div>
          </div>
        </section>

        {isAdministrator && (
          <section className="liquid-glass w-full rounded-2xl border border-red-200/70 p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
                  <Eraser className="size-5" />
                </span>
                <div>
                  <h2 className="font-semibold text-foreground">Reset Data (Pusat)</h2>
                  <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                    Hapus seluruh data kecuali user role <span className="font-semibold text-foreground">Administrator</span> dan store <span className="font-semibold text-foreground">WheelsKopi</span>. Semua database cabang dan data transaksi/master lain akan dihapus permanen.
                  </p>
                  <div className="mt-2 flex items-start gap-2 text-xs text-red-700">
                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                    <span>Tindakan ini tidak bisa dibatalkan. Ketik <span className="font-semibold">HAPUS DATA</span> untuk konfirmasi.</span>
                  </div>
                  {resetMessage && (
                    <p className={"mt-3 text-sm " + (resetMessage.tone === "success" ? "text-green-700" : "text-red-700")}>
                      {resetMessage.text}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex w-full max-w-sm flex-col gap-2">
                <input
                  type="text"
                  value={resetConfirm}
                  onChange={(e) => setResetConfirm(e.target.value)}
                  placeholder='Ketik "HAPUS DATA"'
                  className="w-full rounded-lg border border-red-200 bg-background px-3 py-2 text-sm outline-none transition-all focus:border-red-400 focus:ring-1 focus:ring-red-300"
                />
                <button
                  type="button"
                  onClick={() => void handleResetData()}
                  disabled={resetConfirm !== "HAPUS DATA" || resetting}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Eraser className="size-4" />
                  {resetting ? "Menghapus..." : "Hapus Semua Data (Kecuali Admin & WheelsKopi)"}
                </button>
              </div>
            </div>
          </section>
        )}

        <section className="surface w-full overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="w-16 px-5 py-4 text-center font-semibold">No</th>
                  <th className="px-5 py-4 font-semibold">Level / Role</th>
                  <th className="px-5 py-4 font-semibold">Total Izin</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="w-28 px-5 py-4 text-center font-semibold">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagedRoles.map((roleName, index) => {
                  const permissions = getRolePermissions(roleName);
                  const isFullAccess = hasFullAccessRole(roleName);

                  return (
                    <tr
                      key={roleName}
                      className="transition-colors hover:bg-muted/30"
                    >
                      <td className="px-5 py-4 text-center text-muted-foreground">
                        {pageStart + index + 1}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 font-display text-xs font-semibold text-primary">
                            {roleName.slice(0, 2).toUpperCase()}
                          </span>
                          <div>
                            <p className="font-semibold text-foreground">
                              {roleName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {isFullAccess
                                ? "Akses penuh ke seluruh aplikasi"
                                : "Izin mengikuti pengaturan Utility"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-muted-foreground">
                        {isFullAccess
                          ? "Semua akses"
                          : `${permissions.permissions.filter((key) => !isCategoryKey(key) && !isFinanceHideKey(key)).length} akses`}
                      </td>
                      <td className="px-5 py-4">
                        {isFullAccess ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-600">
                            <ShieldCheck className="size-3.5" />
                            Full access
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                            <Check className="size-3.5" />
                            Aktif
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-center">
                        <button
                          type="button"
                          onClick={() => openEditor(roleName)}
                          disabled={!isAdministrator || isFullAccess}
                          className="inline-flex items-center gap-2 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Edit3 className="size-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination page={currentPage} pageSize={PAGE_SIZE} total={allRoles.length} onPageChange={setPage} />
        </section>
      </div>

      {editingRole && (
        <div
          onMouseDown={(event) => closeOnBackdrop(softCloseEditor)(event)}
          className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
        >
          <div className="liquid-glass flex max-h-[96vh] w-full max-w-[1400px] flex-col rounded-2xl p-4 animate-[rise-in_0.3s_ease-out] sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <ShieldCheck className="size-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    Level
                  </p>
                  <h2 className="font-display text-xl font-semibold tracking-tight">
                    {editingRole.roleName}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={hardCloseEditor}
                className="rounded-xl p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Tutup"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="no-scrollbar flex flex-1 gap-1 overflow-x-auto border-b border-border">
                {MODULE_GROUPS.map((group, index) => (
                  <button
                    key={group.groupName}
                    type="button"
                    onClick={() => setSelectedTab(index)}
                    className={`shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                      selectedTab === index
                        ? "border-primary text-primary"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {group.groupName}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={toggleTab}
                className="hidden shrink-0 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
              >
                {selectedTabAllChecked ? "Kosongkan tab" : "Pilih semua tab"}
              </button>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {selectedGroup.modules.map((module) => {
                  const modulePermissions = module.actions.map(
                    (action) => `${module.id}_${action}`,
                  );

                  const allChecked = modulePermissions.every((permission) =>
                    editingRole.permissions.includes(permission),
                  );

                  return (
                    <div
                      key={module.id}
                      className="rounded-xl border border-border bg-muted/10 p-4"
                    >
                      <label className="flex cursor-pointer items-center gap-2 font-semibold text-foreground">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          onChange={() => toggleModule(module.id, module.actions)}
                          className="size-4 rounded border-border text-primary focus:ring-primary"
                        />
                        {module.label}
                      </label>

                      <div className="mt-3 space-y-2 border-l-2 border-border/60 pl-4">
                        {module.actions.map((action) => (
                          <label
                            key={action}
                            className="group flex cursor-pointer items-center gap-2"
                          >
                            <input
                              type="checkbox"
                              checked={editingRole.permissions.includes(
                                `${module.id}_${action}`,
                              )}
                              onChange={() => toggleAction(module.id, action)}
                              className="size-3.5 rounded border-border text-primary focus:ring-primary"
                            />
                            <span className="text-xs text-muted-foreground capitalize transition-colors group-hover:text-foreground">
                              {actionLabel(action)}
                            </span>
                          </label>
                        ))}
                      </div>

                      {(LIMIT_MODULES as readonly string[]).includes(module.id) && (
                        <fieldset className="mt-3 border-t border-border/60 pt-3">
                          <legend className="sr-only">Kategori yang boleh dikelola di {module.label}</legend>
                          <p className="text-xs font-semibold text-foreground">Kategori yang boleh dikelola</p>
                          <div className="mt-2 flex flex-wrap gap-3">
                            {LIMIT_CATEGORIES.map((category) => (
                              <label key={category} className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                                <input
                                  type="checkbox"
                                  checked={categoryKeys().includes(categoryKey(module.id as LimitModule, category))}
                                  onChange={() => toggleCategory(module.id as LimitModule, category)}
                                  className="size-3.5 rounded border-border text-primary focus:ring-primary"
                                />
                                {category}
                              </label>
                            ))}
                          </div>
                          {editingRole.permissions.includes(CATEGORY_CUSTOM_KEY) ? (
                            <button type="button" onClick={resetCategories} className="mt-2 text-[11px] font-semibold text-primary underline">
                              Kembalikan ke aturan bawaan
                            </button>
                          ) : (
                            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                              Belum diatur: aturan bawaan (hanya Koko Wheels &amp; Golden Rims). Setelah diubah, berlaku di semua cabang.
                            </p>
                          )}
                        </fieldset>
                      )}

                      {(module.id === "report" || module.id === "profit") && (
                        <p className="mt-3 border-t border-border/60 pt-3 text-[11px] leading-4 text-muted-foreground">
                          View membuka halaman {module.id === "report" ? "Report Sellout & Report Profit" : "Analytics & Profit"}. Input, Edit, Delete mengatur Modal disetor di {module.id === "report" ? "Report Profit" : "Analytics & Profit"} (tambah, ubah, hapus). Angka laporan dihitung dari transaksi, jadi tidak bisa diubah dari sini.
                        </p>
                      )}

                      {module.id === "daily-spend" && (
                        <fieldset className="mt-3 border-t border-border/60 pt-3">
                          <legend className="sr-only">Daily Spend yang terlihat</legend>
                          <label className="flex cursor-pointer items-start gap-1.5 text-xs font-semibold text-foreground">
                            <input type="checkbox" checked={spendAll()} onChange={toggleSpendScope} className="mt-0.5 size-3.5 rounded border-border text-primary focus:ring-primary" />
                            Lihat total &amp; input Backoffice
                          </label>
                          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                            Tidak dicentang (bawaan Penjualan): hanya melihat input penjual di tokonya, tanpa total. Di Finance Store, Spend dan Remainder juga disembunyikan.
                          </p>
                        </fieldset>
                      )}

                      {module.id === "finance-store" && (
                        <fieldset className="mt-3 border-t border-border/60 pt-3">
                          <legend className="sr-only">Angka Finance Store yang terlihat</legend>
                          <p className="text-xs font-semibold text-foreground">Angka yang terlihat</p>
                          <div className="mt-2 flex flex-wrap gap-3">
                            {FINANCE_FIELDS.map(([field, label]) => (
                              <label key={field} className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                                <input
                                  type="checkbox"
                                  checked={!editingRole.permissions.includes(financeHideKey(field)) && !(field === "spend" && editingRole.permissions.includes(financeHideKey("purchase")))}
                                  onChange={() => field === "spend" ? toggleFinanceSpend() : toggleFinanceField(financeHideKey(field))}
                                  className="size-3.5 rounded border-border text-primary focus:ring-primary"
                                />
                                {label}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={hardCloseEditor}
                className="rounded-xl px-5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={savePermissions}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
              >
                <Save className="size-4" />
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
