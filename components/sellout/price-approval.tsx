"use client";

import { useState } from "react";
import { postPriceApproval } from "@/lib/api";

const inputClass = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";

export function usePriceApproval() {
  const [ask, setAsk] = useState<{
    body: Record<string, unknown>;
    names: string[];
    done: (ok: boolean) => void;
  } | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  /** true = boleh disimpan. */
  const ensureApproved = async (body: Record<string, unknown>) => {
    const names = await postPriceApproval(body);
    if (names.length === 0) return true;
    return new Promise<boolean>((done) => setAsk({ body, names, done }));
  };

  const finish = (ok: boolean) => {
    ask?.done(ok);
    setAsk(null);
    setUsername("");
    setPassword("");
    setError("");
  };

  const submit = async () => {
    if (!ask) return;
    if (!username.trim() || !password) return setError("Isi username dan password.");
    try {
      await postPriceApproval({ ...ask.body, username, password });
      finish(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Persetujuan gagal.");
    }
  };

  const dialog = ask && (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-card p-5">
        <h2 className="font-semibold">Persetujuan Kepala Toko</h2>
        <p className="text-sm text-muted-foreground">Harga di bawah modal toko: {ask.names.join(", ")}</p>
        <input className={inputClass} placeholder="Username Kepala Toko" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
        <input className={inputClass} type="password" placeholder="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 text-sm">
          <button type="button" className="rounded-xl border border-border px-4 py-2" onClick={() => finish(false)}>Batal</button>
          <button type="button" className="rounded-xl bg-primary px-4 py-2 text-primary-foreground" onClick={submit}>Setujui</button>
        </div>
      </div>
    </div>
  );

  return { ensureApproved, dialog };
}
