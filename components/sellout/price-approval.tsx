"use client";

import { useState } from "react";
import { postPriceApproval } from "@/lib/api";
import { SupervisorDialog } from "@/components/supervisor-dialog";

export function usePriceApproval() {
  const [ask, setAsk] = useState<{
    body: Record<string, unknown>;
    names: string[];
    done: (ok: boolean) => void;
  } | null>(null);

  /** true = boleh dipakai. */
  const ensureApproved = async (body: Record<string, unknown>) => {
    const names = await postPriceApproval(body);
    if (names.length === 0) return true;
    return new Promise<boolean>((done) => setAsk({ body, names, done }));
  };

  const finish = (ok: boolean) => {
    ask?.done(ok);
    setAsk(null);
  };

  const dialog = ask && (
    <SupervisorDialog
      division="Penjualan"
      message={`Harga di bawah modal toko: ${ask.names.join(", ")}`}
      onSubmit={async (username, password) => {
        await postPriceApproval({ ...ask.body, username, password });
        finish(true);
      }}
      onCancel={() => finish(false)}
    />
  );

  return { ensureApproved, dialog };
}
