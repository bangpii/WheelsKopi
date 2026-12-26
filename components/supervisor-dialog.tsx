"use client";

import { useState } from "react";

const inputClass = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";

export function SupervisorDialog({
  division,
  message,
  onSubmit,
  onCancel,
}: {
  division: "Penjualan" | "Backoffice";
  message: string;
  /** Melempar Error bila ditolak server. */
  onSubmit: (username: string, password: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) return setError("Isi username dan password.");
    setBusy(true);
    try {
      await onSubmit(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Persetujuan gagal.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-card p-5">
        <h2 className="font-semibold">Persetujuan Supervisor {division}</h2>
        <p className="text-sm text-muted-foreground">{message}</p>
        <input className={inputClass} placeholder={`Username Supervisor ${division}`} autoComplete="off" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        <input className={inputClass} type="password" placeholder="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 text-sm">
          <button type="button" className="rounded-xl border border-border px-4 py-2" onClick={onCancel}>Batal</button>
          <button type="submit" disabled={busy} className="rounded-xl bg-primary px-4 py-2 text-primary-foreground disabled:opacity-60">Setujui</button>
        </div>
      </form>
    </div>
  );
}
