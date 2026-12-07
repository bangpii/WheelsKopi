"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  KeyRound,
  Mail,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  ApiError,
  fetchJson,
  isApiMode,
  saveDailyOpsUnlockToken,
} from "@/lib/api";

interface OtpGateProps {
  onUnlock: () => void;
  onCancel: () => void;
}

/** Tantangan OTP simulasi (hanya dipakai saat mode static / tanpa backend). */
interface OtpChallenge {
  code: string;
  expiresAt: number;
  attempts: number;
}

interface OtpRequestResult {
  sent?: boolean;
  email?: string;
  expiresIn?: number;
  attempts?: number;
}

interface OtpVerifyResult {
  unlockToken?: string;
  expiresIn?: number;
}

type SendState = "sending" | "sent" | "failed";

const OTP_LENGTH = 6;

const OTP_TTL_MS = 5 * 60 * 1000;

const MAX_ATTEMPTS = 3;

/** Backend menolak permintaan kode baru dalam 60 detik terakhir. */
const RESEND_COOLDOWN_MS = 60 * 1000;

const API_MODE = isApiMode();

function createChallenge(): OtpChallenge {
  return {
    code: String(Math.floor(100000 + Math.random() * 900000)),
    expiresAt: Date.now() + OTP_TTL_MS,
    attempts: 0,
  };
}

function formatRemaining(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;

  return "Tidak dapat menghubungi server. Coba lagi.";
}

export function OtpGate({ onUnlock, onCancel }: OtpGateProps) {
  const titleId = useId();
  const descriptionId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const requestedRef = useRef(false);
  const hasCodeRef = useRef(false);

  // Mode static: kode dibuat di browser (simulasi).
  const [challenge, setChallenge] = useState(createChallenge);

  // Mode API: kode dikirim backend lewat email (SMTP).
  const [sendState, setSendState] = useState<SendState>(
    API_MODE ? "sending" : "sent",
  );
  const [maskedEmail, setMaskedEmail] = useState("");
  const [apiExpiresAt, setApiExpiresAt] = useState(0);
  const [apiAttempts, setApiAttempts] = useState(0);
  const [apiMaxAttempts, setApiMaxAttempts] = useState(MAX_ATTEMPTS);
  const [resendAt, setResendAt] = useState(0);
  const [verifying, setVerifying] = useState(false);

  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const expiresAt = API_MODE ? apiExpiresAt : challenge.expiresAt;
  const attempts = API_MODE ? apiAttempts : challenge.attempts;
  const maxAttempts = API_MODE ? apiMaxAttempts : MAX_ATTEMPTS;
  const hasCode = API_MODE ? apiExpiresAt > 0 : true;
  const sending = sendState === "sending";

  const remainingMs = hasCode ? Math.max(0, expiresAt - now) : 0;
  const expired = hasCode && remainingMs <= 0;
  const lockedOut = attempts >= maxAttempts;
  const resendWaitMs = Math.max(0, resendAt - now);
  const canResend = !sending && !verifying && resendWaitMs <= 0;

  const canSubmit =
    hasCode &&
    input.length === OTP_LENGTH &&
    !expired &&
    !lockedOut &&
    !sending &&
    !verifying;

  /** Minta backend membuat kode baru dan mengirimkannya ke email Administrator. */
  const requestCode = useCallback(async () => {
    try {
      const result = await fetchJson<OtpRequestResult>(
        "/api/v1/daily-ops/unlock/request",
        { method: "POST", body: JSON.stringify({}) },
      );

      const startedAt = Date.now();
      const ttlSeconds = result?.expiresIn ?? OTP_TTL_MS / 1000;

      hasCodeRef.current = true;
      setMaskedEmail(result?.email ?? "");
      setApiExpiresAt(startedAt + ttlSeconds * 1000);
      setApiMaxAttempts(result?.attempts ?? MAX_ATTEMPTS);
      setApiAttempts(0);
      setResendAt(startedAt + RESEND_COOLDOWN_MS);
      setNow(startedAt);
      setInput("");
      setError("");
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.code === "otp_cooldown") {
        // Kode sebelumnya masih berlaku; user tetap boleh memasukkannya.
        setResendAt(Date.now() + RESEND_COOLDOWN_MS);

        if (!hasCodeRef.current) {
          hasCodeRef.current = true;
          setApiExpiresAt(Date.now() + OTP_TTL_MS);
          setMaskedEmail("email Administrator");
        }
      }

      setError(errorMessage(requestError));
    } finally {
      setSendState(hasCodeRef.current ? "sent" : "failed");
    }
  }, []);

  // Kirim kode otomatis saat gerbang dibuka (sekali; aman dari StrictMode).
  useEffect(() => {
    if (!API_MODE || requestedRef.current) return;

    requestedRef.current = true;
    void requestCode();
  }, [requestCode]);

  useEffect(() => {
    inputRef.current?.focus();

    const timer = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  const handleResend = () => {
    if (!canResend) return;

    setInput("");
    setError("");

    if (API_MODE) {
      setSendState("sending");
      void requestCode();

      return;
    }

    setChallenge(createChallenge());
    setNow(Date.now());
    inputRef.current?.focus();
  };

  const verifyWithBackend = async () => {
    if (expired) {
      setError("Kode sudah kedaluwarsa. Kirim ulang kode.");

      return;
    }

    if (input.length !== OTP_LENGTH) {
      setError("Masukkan 6 digit kode.");

      return;
    }

    setVerifying(true);
    setError("");

    try {
      const result = await fetchJson<OtpVerifyResult>(
        "/api/v1/daily-ops/unlock/verify",
        { method: "POST", body: JSON.stringify({ code: input }) },
      );

      if (!result?.unlockToken) {
        setError("Server tidak mengembalikan token akses. Coba lagi.");

        return;
      }

      saveDailyOpsUnlockToken(result.unlockToken);
      onUnlock();
    } catch (verifyError) {
      const code = verifyError instanceof ApiError ? verifyError.code : "";

      if (code === "otp_invalid") {
        const used = apiAttempts + 1;
        const left = apiMaxAttempts - used;

        setApiAttempts(used);
        setError(
          left > 0
            ? `Kode salah. Sisa ${left} percobaan.`
            : "Percobaan habis. Kirim ulang kode untuk melanjutkan.",
        );
      } else if (code === "otp_attempts") {
        setApiAttempts(apiMaxAttempts);
        setError(errorMessage(verifyError));
      } else if (code === "otp_expired") {
        setApiExpiresAt(Date.now());
        setError(errorMessage(verifyError));
      } else {
        setError(errorMessage(verifyError));
      }

      setInput("");
      inputRef.current?.focus();
    } finally {
      setVerifying(false);
    }
  };

  const verifySimulation = () => {
    if (expired) {
      setError("Kode sudah kedaluwarsa. Buat kode demo baru.");

      return;
    }

    if (input.length !== OTP_LENGTH) {
      setError("Masukkan 6 digit kode.");

      return;
    }

    if (input === challenge.code) {
      onUnlock();

      return;
    }

    const nextAttempts = challenge.attempts + 1;

    setChallenge((current) => ({ ...current, attempts: nextAttempts }));
    setInput("");
    setError(
      nextAttempts >= MAX_ATTEMPTS
        ? "Percobaan habis. Buat kode demo baru untuk melanjutkan."
        : `Kode salah. Sisa ${MAX_ATTEMPTS - nextAttempts} percobaan.`,
    );
    inputRef.current?.focus();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (API_MODE) {
      void verifyWithBackend();

      return;
    }

    verifySimulation();
  };

  const sendStatusLabel = sending
    ? "Mengirim kode..."
    : sendState === "sent"
      ? "Kode dikirim ke email"
      : "Kode belum terkirim";

  const resendLabel = API_MODE
    ? resendWaitMs > 0
      ? `Kirim ulang (${Math.ceil(resendWaitMs / 1000)}d)`
      : "Kirim ulang"
    : "Kode baru";

  return createPortal(
    <div className="modal-backdrop fixed inset-0 z-[130] flex items-center justify-center p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Tutup gerbang OTP"
        onClick={onCancel}
        className="absolute inset-0 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="liquid-glass rise-in relative w-full max-w-md rounded-3xl p-6 sm:p-7"
      >
        <button
          type="button"
          onClick={onCancel}
          aria-label="Tutup gerbang OTP"
          className="absolute top-4 right-4 flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="size-4" />
        </button>

        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <ShieldCheck className="size-6" />
        </span>
        <p className="font-mono mt-5 text-[11px] tracking-[0.24em] text-primary uppercase">
          Akses operasional
        </p>
        <h2
          id={titleId}
          className="font-display mt-1.5 text-xl font-semibold tracking-tight"
        >
          Verifikasi OTP
        </h2>
        <p
          id={descriptionId}
          className="mt-2 text-sm leading-6 text-muted-foreground"
        >
          {API_MODE
            ? "Masukkan kode 6 digit yang dikirim ke email untuk membuka papan On Going Daily Ops."
            : "Masukkan kode 6 digit untuk membuka papan On Going Daily Ops."}
        </p>

        {API_MODE ? (
          <div className="mt-5 rounded-2xl border border-primary/20 bg-primary-soft px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-primary">
                <Mail className="size-4" />
                {sendStatusLabel}
              </div>
              {hasCode && (
                <span
                  className={`font-mono text-xs tabular-nums ${expired ? "text-danger" : "text-primary"}`}
                >
                  {formatRemaining(remainingMs)}
                </span>
              )}
            </div>
            {maskedEmail && (
              <p className="font-mono mt-2 text-sm font-semibold break-all text-primary">
                {maskedEmail}
              </p>
            )}
            <p className="mt-1 text-[11px] leading-5 text-primary/80">
              Periksa kotak masuk atau folder Spam. Kode hanya berlaku sebentar.
            </p>
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-primary/20 bg-primary-soft px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-primary">
                <KeyRound className="size-4" />
                Kode demo simulasi
              </div>
              <span
                className={`font-mono text-xs tabular-nums ${expired ? "text-danger" : "text-primary"}`}
              >
                {formatRemaining(remainingMs)}
              </span>
            </div>
            <p className="font-mono mt-2 text-2xl font-semibold tracking-[0.32em] text-primary">
              {challenge.code}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-primary/80">
              Tidak ada backend. Kode ini hanya untuk mencoba alur verifikasi.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5">
          <label
            htmlFor="daily-ops-otp"
            className="text-xs font-semibold tracking-wide text-foreground"
          >
            Kode OTP
          </label>
          <input
            ref={inputRef}
            id="daily-ops-otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={OTP_LENGTH}
            value={input}
            onChange={(event) => {
              setInput(event.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH));
              setError("");
            }}
            placeholder="000000"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "daily-ops-otp-error" : undefined}
            className="font-mono mt-2 h-12 w-full rounded-xl border border-border bg-background px-4 text-center text-lg tracking-[0.32em] text-foreground outline-none transition-colors placeholder:text-muted-foreground/50 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/40"
          />

          <div className="mt-3 flex items-center justify-between gap-3">
            <div
              className="flex items-center gap-1.5"
              aria-label={`Sisa ${Math.max(0, maxAttempts - attempts)} percobaan`}
            >
              {Array.from({ length: maxAttempts }).map((_, index) => (
                <span
                  key={index}
                  className={`size-1.5 rounded-full ${index < attempts ? "bg-danger" : "bg-border"}`}
                />
              ))}
              <span className="ml-1.5 text-[11px] text-muted-foreground">
                {Math.max(0, maxAttempts - attempts)} percobaan
              </span>
            </div>
            <button
              type="button"
              onClick={handleResend}
              disabled={!canResend}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" />
              {resendLabel}
            </button>
          </div>

          {error && (
            <p
              id="daily-ops-otp-error"
              role="alert"
              className="mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:bg-primary/80 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {verifying ? "Memverifikasi..." : "Masuk ke papan ops"}
            <ArrowRight className="size-4" />
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}