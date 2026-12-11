"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  CheckCircle2,
  Check,
  Copy,
  Info,
  Loader2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { closeOnBackdrop } from "@/lib/modal";

/* ------------------------------------------------------------------ */
/*  Progress pembuatan cabang (menggantikan overlay "build database") */
/* ------------------------------------------------------------------ */

const BUILD_STEPS = [
  {
    title: "Menyimpan data store",
    hint: "Mencatat identitas dan alamat cabang.",
  },
  {
    title: "Membangun database cabang",
    hint: "Membuat database khusus dan menjalankan migrasi.",
  },
  {
    title: "Membuat website cabang",
    hint: "Menyiapkan alamat, nama, logo, dan tema website.",
  },
  {
    title: "Menyiapkan akun owner",
    hint: "Membuat akun masuk untuk pemilik cabang.",
  },
] as const;

/** Jeda (ms) sebelum tampilan pindah ke langkah berikutnya. */
const STEP_DELAYS_MS = [1200, 4500, 3500];

interface StoreBuildProgressProps {
  storeName: string;
}

/**
 * Dialog di tengah layar selama store baru dibuat. Langkah hanya penanda
 * visual; proses sebenarnya satu permintaan ke backend dan dialog ini
 * ditutup oleh halaman begitu permintaan selesai.
 */
export function StoreBuildProgress({ storeName }: StoreBuildProgressProps) {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    if (activeStep >= BUILD_STEPS.length - 1) return;

    const timer = window.setTimeout(
      () => setActiveStep((current) => current + 1),
      STEP_DELAYS_MS[activeStep] ?? 3000,
    );

    return () => window.clearTimeout(timer);
  }, [activeStep]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      aria-label="Sedang membuat cabang baru"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 modal-backdrop"
    >
      <div className="liquid-glass w-full max-w-md animate-[rise-in_0.3s_ease-out] rounded-2xl p-6">
        <div className="flex flex-col items-center text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <Loader2 className="size-7 animate-spin" />
          </span>
          <h3 className="font-display mt-4 text-lg font-semibold text-foreground">
            Sedang menyiapkan cabang baru
          </h3>
          {storeName && (
            <p className="mt-1 max-w-full truncate text-sm font-medium text-primary">
              {storeName}
            </p>
          )}
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Proses ini bisa memakan waktu beberapa saat. Mohon jangan menutup
            halaman ini.
          </p>
        </div>

        <ol className="mt-6 space-y-2">
          {BUILD_STEPS.map((step, index) => {
            const isDone = index < activeStep;
            const isActive = index === activeStep;

            return (
              <li
                key={step.title}
                className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                  isActive
                    ? "border-primary/40 bg-primary-soft/60"
                    : "border-border bg-background/50"
                }`}
              >
                <span
                  className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${
                    isDone
                      ? "bg-success text-white"
                      : isActive
                        ? "text-primary"
                        : "border border-border text-transparent"
                  }`}
                >
                  {isDone ? (
                    <Check className="size-3" />
                  ) : isActive ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <span className="size-1.5 rounded-full bg-muted-foreground/40" />
                  )}
                </span>
                <div className="min-w-0">
                  <p
                    className={`text-sm font-medium ${
                      isDone || isActive
                        ? "text-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {step.title}
                  </p>
                  {isActive && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {step.hint}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Hasil pembuatan cabang (menggantikan alert)                       */
/* ------------------------------------------------------------------ */

export interface StoreOwnerCredentials {
  roleName: string;
  username: string;
  email: string;
  password: string;
}

export interface StoreCreationResult {
  storeName: string;
  /** Peringatan (database gagal, akun owner gagal, dll.). */
  warnings: string[];
  owner?: StoreOwnerCredentials;
  /** Alamat login website cabang; kosong bila belum diketahui. */
  loginUrl: string;
}

interface CopyButtonProps {
  value: string;
  label: string;
}

function CopyButton({ value, label }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;

    const timer = window.setTimeout(() => setCopied(false), 1500);

    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = () => {
    void navigator.clipboard
      .writeText(value)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Salin ${label}`}
      title={`Salin ${label}`}
      className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      {copied ? (
        <Check className="size-3.5 text-success" />
      ) : (
        <Copy className="size-3.5" />
      )}
    </button>
  );
}

interface CredentialRowProps {
  label: string;
  value: string;
  mono?: boolean;
}

function CredentialRow({ label, value, mono }: CredentialRowProps) {
  return (
    <div className="flex items-center gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <p
          className={`mt-0.5 break-all text-sm font-medium text-foreground ${
            mono ? "font-mono" : ""
          }`}
        >
          {value}
        </p>
      </div>
      <CopyButton value={value} label={label} />
    </div>
  );
}

interface StoreCreationResultDialogProps {
  result: StoreCreationResult;
  onClose: () => void;
}

export function StoreCreationResultDialog({
  result,
  onClose,
}: StoreCreationResultDialogProps) {
  const { owner, warnings, loginUrl, storeName } = result;
  const hasWarning = warnings.length > 0;

  const allCredentials = owner
    ? [
        `Cabang: ${storeName}`,
        `Role: ${owner.roleName}`,
        `Username: ${owner.username}`,
        `Email: ${owner.email}`,
        `Password: ${owner.password}`,
        loginUrl ? `Login di: ${loginUrl}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Hasil pembuatan store"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 modal-backdrop"
      onMouseDown={closeOnBackdrop(onClose)}
    >
      <div className="liquid-glass max-h-[90vh] w-full max-w-md animate-[rise-in_0.3s_ease-out] overflow-y-auto rounded-2xl p-6">
        <div className="flex flex-col items-center text-center">
          <span
            className={`flex size-14 items-center justify-center rounded-2xl ${
              hasWarning
                ? "bg-warning/15 text-warning"
                : "bg-success-soft text-success"
            }`}
          >
            {hasWarning ? (
              <TriangleAlert className="size-7" />
            ) : (
              <CheckCircle2 className="size-7" />
            )}
          </span>
          <h3 className="font-display mt-4 text-lg font-semibold text-foreground">
            Store berhasil dibuat
          </h3>
          <p className="mt-1 max-w-full truncate text-sm font-medium text-primary">
            {storeName}
          </p>
          {hasWarning && (
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Store tersimpan, namun ada hal yang perlu diperhatikan.
            </p>
          )}
        </div>

        {warnings.length > 0 && (
          <ul className="mt-5 space-y-2">
            {warnings.map((warning) => (
              <li
                key={warning}
                className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span className="break-words">{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {owner && (
          <div className="mt-5">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Akun owner cabang ({owner.roleName})
            </p>
            <div className="divide-y divide-border/70 rounded-xl border border-border bg-background/60">
              <CredentialRow label="Username" value={owner.username} mono />
              <CredentialRow label="Email" value={owner.email} />
              <CredentialRow label="Password" value={owner.password} mono />
              {loginUrl && <CredentialRow label="Login di" value={loginUrl} />}
            </div>
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-primary-soft px-3 py-2.5 text-xs leading-5 text-accent-foreground">
              <Info className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                Simpan kredensial ini. Password hanya ditampilkan sekali.
              </span>
            </div>
          </div>
        )}

        {!owner && !hasWarning && loginUrl && (
          <div className="mt-5 divide-y divide-border/70 rounded-xl border border-border bg-background/60">
            <CredentialRow label="Website cabang" value={loginUrl} />
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {owner && (
            <CopyAllButton value={allCredentials} />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}

function CopyAllButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;

    const timer = window.setTimeout(() => setCopied(false), 1500);

    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = () => {
    void navigator.clipboard
      .writeText(value)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
    >
      {copied ? (
        <Check className="size-4 text-success" />
      ) : (
        <Copy className="size-4" />
      )}
      {copied ? "Tersalin" : "Salin semua"}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Pemberitahuan umum (menggantikan alert untuk error / validasi)    */
/* ------------------------------------------------------------------ */

export type StoreNoticeTone = "error" | "warning" | "info";

export interface StoreNotice {
  tone: StoreNoticeTone;
  title: string;
  message: string;
}

interface StoreNoticeDialogProps {
  notice: StoreNotice;
  onClose: () => void;
}

const NOTICE_STYLE: Record<
  StoreNoticeTone,
  { box: string; icon: ReactNode }
> = {
  error: {
    box: "bg-danger-soft text-danger",
    icon: <XCircle className="size-7" />,
  },
  warning: {
    box: "bg-warning/15 text-warning",
    icon: <TriangleAlert className="size-7" />,
  },
  info: {
    box: "bg-primary-soft text-primary",
    icon: <Info className="size-7" />,
  },
};

export function StoreNoticeDialog({ notice, onClose }: StoreNoticeDialogProps) {
  const style = NOTICE_STYLE[notice.tone];

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={notice.title}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 modal-backdrop"
      onMouseDown={closeOnBackdrop(onClose)}
    >
      <div className="liquid-glass w-full max-w-sm animate-[rise-in_0.3s_ease-out] rounded-2xl p-6 text-center">
        <span
          className={`mx-auto flex size-14 items-center justify-center rounded-2xl ${style.box}`}
        >
          {style.icon}
        </span>
        <h3 className="font-display mt-4 text-lg font-semibold text-foreground">
          {notice.title}
        </h3>
        <p className="mt-2 break-words text-sm leading-6 text-muted-foreground">
          {notice.message}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
        >
          Mengerti
        </button>
      </div>
    </div>
  );
}
