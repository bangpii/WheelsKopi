"use client";

import { useEffect, useState } from "react";

const BOXICONS_LINK_ID = "boxicons-css";
const BOXICONS_HREF = "https://unpkg.com/boxicons@2.1.4/css/boxicons.min.css";

/** Muat stylesheet Boxicons sekali saja (dipakai hanya untuk ikon cadangan). */
function ensureBoxicons(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(BOXICONS_LINK_ID)) return;

  const link = document.createElement("link");

  link.id = BOXICONS_LINK_ID;
  link.rel = "stylesheet";
  link.href = BOXICONS_HREF;
  document.head.appendChild(link);
}

/** Huruf depan nama, mis. "Baihaqie Arrafi" -> "B". Kosong bila nama kosong. */
export function firstLetterOf(name: string | undefined): string {
  const letter = Array.from((name ?? "").trim())[0] ?? "";

  return letter.toUpperCase();
}

interface UserAvatarProps {
  name?: string;
  /** URL/data URL foto profil. Kosong = tampilkan huruf depan nama. */
  photo?: string;
  /** Ukuran & teks, mis. "size-9 text-xs". */
  className?: string;
}

/**
 * Avatar user untuk semua navigasi:
 * 1. foto profil bila ada,
 * 2. huruf depan nama bila tidak ada foto,
 * 3. ikon Boxicons bila nama juga kosong.
 */
export function UserAvatar({ name, photo, className = "size-9 text-xs" }: UserAvatarProps) {
  // Simpan URL yang gagal dimuat (bukan true/false). Bila foto diganti, URL-nya
  // berbeda sehingga status gagal hilang sendiri tanpa setState di dalam effect.
  const [failedPhoto, setFailedPhoto] = useState("");
  const letter = firstLetterOf(name);
  const showPhoto = Boolean(photo) && photo !== failedPhoto;
  const showIcon = !showPhoto && !letter;

  useEffect(() => {
    if (showIcon) ensureBoxicons();
  }, [showIcon]);

  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary/10 font-display font-semibold text-primary ${className}`}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt={name || "Foto profil"}
          className="size-full object-cover"
          onError={() => setFailedPhoto(photo ?? "")}
        />
      ) : showIcon ? (
        <i className="bx bxs-user text-[1.4em] leading-none" aria-hidden="true" />
      ) : (
        letter
      )}
    </span>
  );
}