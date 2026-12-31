"use client";

import Image from "next/image";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldAlert,
  Phone,
  TriangleAlert,
  User,
} from "lucide-react";
import {
  authenticate,
  landingPathForRole,
  roleCanUseTenant,
  saveSession,
} from "../lib/auth";
import {
  ApiError,
  getSetupStatus,
  isApiMode,
  postLogin,
  postLoginOtp,
  postResendLoginOtp,
  postRegisterAdmin,
  saveAuthTokens,
} from "@/lib/api";
import type { AuthResult as ApiAuthResult } from "@/lib/api";
import { LOGOUT_MESSAGES, readLogoutMessage, startIdleSession } from "@/lib/session-idle";
import type { UserRecord } from "@/lib/master-data";
import { useTenant } from "@/lib/use-tenant";
import { usernameFromEmail } from "@/lib/username";
import { buildTenantPalette } from "@/lib/tenant-theme";

interface LoginModalProps {
  users: UserRecord[];
  forceShow?: boolean;
}

const fieldClass =
  "w-full rounded-xl border border-border/70 bg-background/60 py-3 pr-4 pl-10 text-sm text-foreground outline-none backdrop-blur-sm transition-colors placeholder:text-muted-foreground/70 focus:border-primary/60 focus:ring-2 focus:ring-ring/40";

const labelClass =
  "mb-1.5 block text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase";

function subscribeStorage(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);

  return () => window.removeEventListener("storage", onChange);
}

export function LoginModal({ users }: LoginModalProps) {
  const router = useRouter();
  const tenant = useTenant();
  const titleId = useId();
  const nameId = useId();
  const emailId = useId();
  const usernameId = useId();
  const phoneId = useId();
  const passwordId = useId();
  const errorId = useId();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingSetup, setCheckingSetup] = useState(isApiMode());
  // Terisi = form berubah menjadi form OTP (Administrator/Owner).
  const [otpFor, setOtpFor] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpInfo, setOtpInfo] = useState("");
  const [blockedFor, setBlockedFor] = useState(0);
  const otpId = useId();
  const [errorCode, setErrorCode] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);

  const logoutMessage = useSyncExternalStore(subscribeStorage, readLogoutMessage, () => "");
  const browseBubble = (text: string) => ({
    title: "Aktivitas mencurigakan",
    text,
    Icon: ShieldAlert,
    tone: "border-primary/60 text-primary",
  });

  const bubble =
    error && errorCode === "browse_locked"
      ? browseBubble(error)
      : !error && !otpFor && logoutMessage === LOGOUT_MESSAGES.browse
        ? browseBubble(logoutMessage)
        : blockedFor > 0
      ? {
          title: "Tunggu sebentar",
          text: `Terlalu banyak percobaan. Coba lagi dalam ${blockedFor} detik.`,
          Icon: Clock,
          tone: "border-warning/50 text-warning",
        }
      : error && errorCode === "account_locked"
        ? { title: "Akun terblokir", text: error, Icon: Lock, tone: "border-primary/50 text-primary" }
        : error && errorCode === "invalid_password"
          ? { title: "Password salah", text: error, Icon: TriangleAlert, tone: "border-warning/50 text-warning" }
          : otpFor && error && errorCode
            ? { title: "OTP belum cocok", text: error, Icon: TriangleAlert, tone: "border-primary/50 text-primary" }
            : otpFor
              ? { title: "Verifikasi keamanan", text: otpInfo, Icon: Mail, tone: "border-primary/50 text-primary" }
              : error && errorCode
                ? { title: "Login ditolak", text: error, Icon: TriangleAlert, tone: "border-primary/50 text-primary" }
                : null;

  const shake = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cardRef.current?.animate(
      [0, -12, 11, -9, 7, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 450, easing: "ease-in-out" },
    );
  };

  useEffect(() => {
    if (blockedFor <= 0) return;
    const timer = setTimeout(() => {
      setBlockedFor(blockedFor - 1);
      if (blockedFor === 1) setError("");
    }, 1000);
    return () => clearTimeout(timer);
  }, [blockedFor]);

  const apiMode = isApiMode();
  const isSetup = apiMode && needsSetup;
  const checking = apiMode && checkingSetup;

  const themeStyle = useMemo<CSSProperties | undefined>(() => {
    if (tenant.kind !== "cabang" || !tenant.themeColor) return undefined;
    const palette = buildTenantPalette(tenant.themeColor).light;
    return {
      "--primary": palette.primary,
      "--primary-foreground": palette.primaryForeground,
      "--primary-soft": palette.primarySoft,
      "--ring": palette.ring,
    } as CSSProperties;
  }, [tenant.kind, tenant.themeColor]);

  useEffect(() => {
    if (!isApiMode()) return;

    let active = true;

    getSetupStatus()
      .then((status) => {
        if (!active) return;
        setNeedsSetup(status.needsSetup);
      })
      .catch(() => {
        if (active) setNeedsSetup(false);
      })
      .finally(() => {
        if (active) setCheckingSetup(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const applyAuthResult = (result: ApiAuthResult) => {
    saveAuthTokens(result.accessToken, result.refreshToken);
    startIdleSession(result.idleTimeout);
    saveSession({
      name: result.user.name,
      email: result.user.email,
      role: result.user.role,
      photo: result.user.photo ?? "",
    });
    router.replace(landingPathForRole(result.user.role));
  };

  const showLoginError = (err: unknown, identifier: string) => {
    if (!(err instanceof ApiError) || err.code !== "otp_required") shake();
    setErrorCode(err instanceof ApiError ? err.code : "");
    if (!(err instanceof ApiError)) {
      setError("Gagal terhubung ke server backend.");
      return;
    }
    if (err.code === "otp_required") {
      setOtpFor(identifier);
      setOtpInfo(`${err.message}${err.field ? ` (${err.field})` : ""}`);
      setPassword("");
      setError("");
      return;
    }
    if (err.code === "otp_not_required") setOtpFor("");
    // Untuk login_blocked, server mengirim sisa detik di "field".
    if (err.code === "login_blocked") setBlockedFor(Number(err.field) || 60);
    setError(err.message);
  };

  const handleOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorCode("");
    if (!otpCode.trim()) {
      setError("Kode OTP wajib diisi.");
      shake();
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      applyAuthResult(await postLoginOtp(otpFor, otpCode.trim(), tenant.id));
    } catch (err) {
      showLoginError(err, otpFor);
    } finally {
      setSubmitting(false);
    }
  };

  const resendOtp = async () => {
    setSubmitting(true);
    setError("");
    try {
      await postResendLoginOtp(otpFor);
    } catch (err) {
      showLoginError(err, otpFor);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorCode("");

    if (!apiMode) {
      const result = authenticate(email, password, users, tenant);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setError("");
      saveSession(result.session);
      router.replace(landingPathForRole(result.session.role));
      return;
    }

    const inputEmail = email.trim().toLowerCase();
    if (!inputEmail || !password) {
      setError("Email/username dan password wajib diisi.");
      shake();
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const result = await postLogin(inputEmail, password, tenant.id);
      if (!roleCanUseTenant(result.user.role, tenant)) {
        setError(tenant.kind === "pusat" ? "Anda bukan Administrator." : "Anda bukan karyawan cabang ini.");
        return;
      }
      if (result.user.status !== "Aktif") {
        setError("Akun ini tidak aktif. Hubungi Administrator.");
        return;
      }
      // Pastikan sesi cabang menempel ke cabang yang benar.
      if (tenant.kind === "cabang" && result.user.role !== "Administrator" && result.user.role !== "Owner") {
        // server sudah memvalidasi; simpan konteks branch store lokal bila tersedia via store data nanti.
      }
      applyAuthResult(result);
    } catch (err) {
      showLoginError(err, inputEmail);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();

    if (!cleanName || !cleanEmail || !cleanUsername || !password) {
      setError("Nama, email, username, dan password wajib diisi.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const result = await postRegisterAdmin({
        name: cleanName,
        email: cleanEmail,
        username: cleanUsername,
        phone: phone.trim(),
        password,
      });
      applyAuthResult(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Gagal terhubung ke server backend.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={themeStyle} className="modal-backdrop fixed inset-0 z-[100] overflow-y-auto">
      <div className="flex min-h-full items-center justify-center overflow-x-clip p-4">
        <div ref={cardRef} className="relative w-full max-w-md">
          {bubble && (
            <div
              id={errorId}
              role="alert"
              className="relative mb-4 lg:absolute lg:top-1/2 lg:left-full lg:mb-0 lg:ml-5 lg:w-64 lg:-translate-y-1/2"
            >
              <div className={`rise-in relative rounded-2xl border bg-card p-4 shadow-2xl ${bubble.tone}`}>
                {/* Ekor bubble: ke bawah di HP, ke kiri (arah login) di desktop. */}
                <span
                  aria-hidden
                  className="absolute -bottom-[7px] left-1/2 size-3 -translate-x-1/2 rotate-45 border-r border-b border-inherit bg-card lg:top-1/2 lg:bottom-auto lg:-left-[7px] lg:translate-x-0 lg:-translate-y-1/2 lg:border-r-0 lg:border-l"
                />
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <bubble.Icon className="size-4 shrink-0" />
                  {bubble.title}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-foreground">{bubble.text}</p>
              </div>
            </div>
          )}
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="liquid-glass rise-in w-full rounded-3xl p-6 sm:p-9"
        >
          <div className="flex flex-col items-center text-center">
            <span className="relative flex size-16 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
              <Image
                src={tenant.logo || "/logo.png"}
                alt={`Logo ${tenant.name}`}
                fill
                sizes="64px"
                className="object-contain p-2"
                priority
              />
            </span>
            <p className="mt-5 font-mono text-[11px] tracking-[0.28em] text-primary uppercase">
              {tenant.name}
            </p>
            <h1
              id={titleId}
              className="font-display mt-2 text-2xl font-semibold tracking-tight sm:text-[28px]"
            >
              {isSetup ? "Daftar Administrator" : "Selamat datang kembali"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {isSetup
                ? `Buat akun Administrator pertama untuk mengatur ${tenant.name}.`
                : tenant.kind === "pusat"
                  ? "Masuk menggunakan akun Administrator/Owner."
                  : `Masuk menggunakan akun karyawan ${tenant.name}.`}
            </p>
          </div>

          {logoutMessage && logoutMessage !== LOGOUT_MESSAGES.browse && !isSetup && (
            <p
              role="status"
              className="mt-5 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-center text-sm font-medium text-warning"
            >
              {logoutMessage}
            </p>
          )}

          {checking ? (
            <p className="mt-7 text-center text-sm text-muted-foreground">
              Memeriksa status Administrator...
            </p>
          ) : otpFor ? (
            <form onSubmit={handleOtp} noValidate className="mt-7 space-y-4">
              <p className="text-center text-sm text-muted-foreground">
                Masukkan kode verifikasi yang dikirim ke email Anda.
              </p>
              <div>
                <label htmlFor={otpId} className={labelClass}>
                  Kode OTP
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-foreground/70" />
                  <input
                    id={otpId}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={8}
                    value={otpCode}
                    onChange={(event) => {
                      setOtpCode(event.target.value.replace(/\D/g, ""));
                      setError("");
                    }}
                    placeholder="Masukkan kode OTP"
                    className={`${fieldClass} font-mono tracking-[0.3em]`}
                  />
                </div>
              </div>

              {error && !errorCode && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3.5 py-2.5 text-sm text-primary">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-[0_16px_32px_-16px_var(--primary)] transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus:ring-ring focus-visible:outline-none active:translate-y-0 disabled:opacity-60"
              >
                <LogIn className="size-4" />
                {submitting ? "Memproses..." : "Verifikasi OTP"}
              </button>
              <div className="flex justify-between text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setOtpFor("");
                    setOtpCode("");
                    setError("");
                  }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Kembali
                </button>
                <button type="button" onClick={resendOtp} disabled={submitting} className="text-primary disabled:opacity-60">
                  Kirim ulang OTP
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={isSetup ? handleRegister : handleSubmit}
              noValidate
              className="mt-7 space-y-4"
            >
              {isSetup && (
                <div>
                  <label htmlFor={nameId} className={labelClass}>
                    Nama Lengkap
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-foreground/70" />
                    <input
                      id={nameId}
                      type="text"
                      name="name"
                      autoComplete="name"
                      autoFocus
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        setError("");
                      }}
                      placeholder="Nama Administrator"
                      className={fieldClass}
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor={emailId} className={labelClass}>
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-foreground/70" />
                  <input
                    id={emailId}
                    type="email"
                    name="email"
                    autoComplete="email"
                    autoFocus={!isSetup}
                    value={email}
                    onChange={(event) => {
                      const nextEmail = event.target.value;

                      // Saat daftar, username mengikuti email selama belum diubah manual.
                      if (isSetup && (!username || username === usernameFromEmail(email))) {
                        setUsername(usernameFromEmail(nextEmail));
                      }

                      setEmail(nextEmail);
                      setBlockedFor(0);
                      setError("");
                    }}
                    placeholder="nama@wheelskopi.com"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    className={fieldClass}
                  />
                </div>
              </div>

              {isSetup && (
                <>
                  <div>
                    <label htmlFor={usernameId} className={labelClass}>
                      Username
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-foreground/70" />
                      <input
                        id={usernameId}
                        type="text"
                        name="username"
                        autoComplete="username"
                        value={username}
                        onChange={(event) => {
                          setUsername(event.target.value);
                          setError("");
                        }}
                        placeholder="username"
                        className={fieldClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor={phoneId} className={labelClass}>
                      No. Telepon
                    </label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-foreground/70" />
                      <input
                        id={phoneId}
                        type="tel"
                        name="phone"
                        autoComplete="tel"
                        value={phone}
                        onChange={(event) => {
                          setPhone(event.target.value);
                          setError("");
                        }}
                        placeholder="Opsional"
                        className={fieldClass}
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label htmlFor={passwordId} className={labelClass}>
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-foreground/70" />
                  <input
                    id={passwordId}
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete={isSetup ? "new-password" : "current-password"}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError("");
                    }}
                    placeholder={isSetup ? "Minimal 8 karakter" : "Masukkan password"}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    className={`${fieldClass} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? "Sembunyikan password" : "Tampilkan password"
                    }
                    aria-pressed={showPassword}
                    className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus:ring-ring focus-visible:outline-none"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {error && !bubble && (
                <div
                  id={errorId}
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3.5 py-2.5 text-sm text-primary"
                >
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || blockedFor > 0}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-[0_16px_32px_-16px_var(--primary)] transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus:ring-ring focus-visible:outline-none active:translate-y-0 disabled:opacity-60"
              >
                {isSetup ? <User className="size-4" /> : <LogIn className="size-4" />}
                {blockedFor > 0
                  ? `Coba lagi dalam ${blockedFor} detik`
                  : submitting
                  ? "Memproses..."
                  : isSetup
                    ? "Daftar Administrator"
                    : "Login"}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-xs text-muted-foreground">
            © 2026 {tenant.name} ·{" "}
            {isSetup
              ? "Pendaftaran Administrator hanya dilakukan sekali"
              : "Khusus pengguna terdaftar"}
          </p>
        </div>
        </div>
      </div>
    </div>
  );
}
