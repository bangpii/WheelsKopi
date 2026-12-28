"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Building2, ChevronDown } from "lucide-react";
import {
  fetchJson,
  getActiveBranchStoreId,
  setActiveBranchStoreId,
} from "@/lib/api";
import { fetchBranchOptions, type BranchOption } from "@/lib/api-sync";
import { useIsAdministrator } from "@/lib/permissions";

interface BranchContextSwitchProps {
  isPusat: boolean;
}

function subscribeBranchStore(onChange: () => void) {
  window.addEventListener("storage", onChange);

  return () => window.removeEventListener("storage", onChange);
}

export function BranchContextSwitch({ isPusat }: BranchContextSwitchProps) {
  const isAdministrator = useIsAdministrator();
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const active = useSyncExternalStore(
    subscribeBranchStore,
    getActiveBranchStoreId,
    () => "",
  );

  useEffect(() => {
    if (!isAdministrator || !isPusat) return;

    let cancelled = false;

    void fetchBranchOptions().then((rows) => {
      if (!cancelled) setBranches(rows);
    });

    // Cabang yang sedang dibuka sudah dihapus (mis. reset data): kembali ke pusat.
    // Gagal memuat daftar tidak mengubah apa pun.
    void fetchJson<{ branches?: { store_id?: string }[] }>("/api/v1/branches", { method: "GET" })
      .then((res) => {
        const current = getActiveBranchStoreId();
        if (cancelled || !current || !res.branches) return;
        if (res.branches.some((row) => row.store_id === current)) return;
        setActiveBranchStoreId("");
        window.location.reload();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isAdministrator, isPusat]);

  if (!isAdministrator || !isPusat) return null;

  const handleChange = (value: string) => {
    if (value === active) return;

    setActiveBranchStoreId(value);
    window.location.reload();
  };

  return (
    <div
      title={
        active
          ? "Sedang membuka database cabang"
          : "Menggunakan database pusat"
      }
      className={`relative hidden items-center gap-1.5 rounded-xl border bg-card py-2 pr-8 pl-2.5 text-xs transition-colors sm:flex ${
        active ? "border-primary/60 ring-1 ring-primary/30" : "border-border"
      }`}
    >
      <Building2 className="size-4 shrink-0 text-muted-foreground" />
      <select
        value={active}
        onChange={(event) => handleChange(event.target.value)}
        aria-label="Pilih konteks cabang"
        className="max-w-[9rem] cursor-pointer appearance-none bg-transparent pr-1 font-medium text-foreground outline-none"
      >
        <option value="">Pusat</option>
        {branches.map((branch) => (
          <option
            key={branch.storeId}
            value={branch.storeId}
            disabled={branch.status !== "active"}
          >
            {branch.storeName || branch.storeCode || branch.databaseName}
            {branch.status !== "active" ? " (belum siap)" : ""}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-muted-foreground" />
    </div>
  );
}
