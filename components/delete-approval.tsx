"use client";

import { useState } from "react";
import { fetchJson, isApiMode } from "@/lib/api";
import { useDivision } from "@/lib/use-division";
import { SupervisorDialog } from "@/components/supervisor-dialog";

/** Divisi Backoffice menghapus data Distribusi/Produk lewat persetujuan Supervisor Backoffice. */
export function useDeleteApproval() {
  const division = useDivision();
  const [ask, setAsk] = useState<{ id: string; label: string; done: (ok: boolean) => void } | null>(null);

  /** Ganti window.confirm: true = lanjut hapus. */
  const confirmDelete = (targetId: string, label: string, question: string) => {
    if (!isApiMode() || division !== "backoffice") return Promise.resolve(window.confirm(question));
    return new Promise<boolean>((done) => setAsk({ id: targetId, label, done }));
  };

  const finish = (ok: boolean) => {
    ask?.done(ok);
    setAsk(null);
  };

  const dialog = ask && (
    <SupervisorDialog
      division="Backoffice"
      message={`Hapus "${ask.label}" perlu persetujuan.`}
      onSubmit={async (username, password) => {
        await fetchJson("/api/v1/approvals/product-delete", {
          method: "POST",
          body: JSON.stringify({ target_id: ask.id, username, password }),
        });
        finish(true);
      }}
      onCancel={() => finish(false)}
    />
  );

  return { confirmDelete, dialog };
}
