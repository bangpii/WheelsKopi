"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { MailCheck, X } from "lucide-react";
import { fetchJson } from "@/lib/api";

interface OtpDialogProps {
  purpose: "register_product" | "backoffice_sync";
  title: string;
  description: string;
  onClose: () => void;
  /** Lempar Error bila kode ditolak server. */
  onConfirm: (code: string) => Promise<void>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : "Terjadi kesalahan.");

export function OtpDialog({ purpose, title, description, onClose, onConfirm }: OtpDialogProps) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      const res = await fetchJson<{ email: string }>("/api/v1/action-otp/request", {
        method: "POST",
        body: JSON.stringify({ purpose }),
      });
      setEmail(res.email);
    });

  // Sinkron backoffice: OTP langsung dikirim begitu dialog terbuka.
  const sent = useRef(false);
  useEffect(() => {
    if (purpose !== "backoffice_sync" || sent.current) return;
    sent.current = true;
    void send();
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(() => onConfirm(code));
  };

  return (
    <div className="fixed inset-0 z-80 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="otp-title" className="surface w-full max-w-sm space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <MailCheck className="size-5" />
          </span>
          <button type="button" onClick={onClose} aria-label="Tutup" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
        <div>
          <h2 id="otp-title" className="font-display text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {email ? `Kode dikirim ke ${email}. Berlaku beberapa menit.` : description}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Kode OTP"
            aria-label="Kode OTP"
            className="w-full rounded-xl border border-border bg-background/70 px-3 py-3 text-center font-mono text-xl tracking-[0.4em] outline-none focus:border-primary/60"
          />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" disabled={busy || code.length < 4} className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            {busy ? "Memproses..." : "Verifikasi"}
          </button>
          <button type="button" onClick={() => void send()} disabled={busy} className="w-full rounded-xl border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted disabled:opacity-50">
            {email ? "Kirim ulang kode" : "Kirim kode ke email saya"}
          </button>
        </form>
      </div>
    </div>
  );
}
