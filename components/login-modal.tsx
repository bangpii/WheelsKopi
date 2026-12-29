"use client";

import Image from "next/image";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import type { CSSProperties, FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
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
  postRegisterAdmin,
  saveAuthTokens,
} from "@/lib/api";
import type { AuthResult as ApiAuthResult } from "@/lib/api";
import { readLogoutMessage, startIdleSession } from "@/lib/session-idle";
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

  const apiMode = isApiMode();
  const logoutMessage = useSyncExternalStore(subscribeStorage, readLogoutMessage, () => "");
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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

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
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Gagal terhubung ke server backend.");
      }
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
      <div className="flex min-h-full items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="liquid-glass rise-in w-full max-w-md rounded-3xl p-6 sm:p-9"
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

          {logoutMessage && !isSetup && (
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

              {error && (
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
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-[0_16px_32px_-16px_var(--primary)] transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus:ring-ring focus-visible:outline-none active:translate-y-0 disabled:opacity-60"
              >
                {isSetup ? <User className="size-4" /> : <LogIn className="size-4" />}
                {submitting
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
  );
}
