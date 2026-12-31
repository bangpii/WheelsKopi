"use client";

import { useEffect } from "react";
import { fetchJson, getAccessToken, isApiMode } from "@/lib/api";

const PATH_KEY = "wheelskopi_browse_path";
const OPEN_LABEL = /(tambah|edit|ubah|buat|create|input baru)/i;
const OPEN_ICON = ".lucide-pencil, .lucide-square-pen, .lucide-pen, .lucide-plus";
const CLOSE_LABEL = /(batal|tutup|close|cancel)/i;
const FORM_AREA = "form, [role='dialog'], .modal-backdrop";

/** Form tambah/edit yang sedang terbuka dan belum diisi. */
let emptyForm = "";

function report(kind: "nav" | "form_empty", label: string): void {
  // Gagal melapor tidak boleh mengganggu pekerjaan.
  fetchJson("/api/v1/auth/browse", { method: "POST", body: JSON.stringify({ kind, label }) }).catch(() => {});
}

function closeForm(): void {
  if (emptyForm) report("form_empty", emptyForm);
  emptyForm = "";
}

/** Kirim jejak menu dan form kosong; server yang menilai polanya. */
export function useBrowseGuard(pathname: string): void {
  useEffect(() => {
    if (!isApiMode() || !getAccessToken()) return;

    if (window.sessionStorage.getItem(PATH_KEY) !== pathname) {
      window.sessionStorage.setItem(PATH_KEY, pathname);
      closeForm();
      if (pathname !== "/" && !pathname.startsWith("/login")) report("nav", pathname);
    }

    const onClick = (event: MouseEvent) => {
      const element = event.target instanceof Element ? event.target : null;
      if (!element) return;
      const button = element.closest("button");
      const label = button
        ? `${button.textContent ?? ""} ${button.title} ${button.getAttribute("aria-label") ?? ""}`
        : "";

      if (element.classList.contains("modal-backdrop") || (button && (CLOSE_LABEL.test(label) || button.querySelector(".lucide-x")))) {
        closeForm();
        return;
      }
      if (!button || button.closest(FORM_AREA)) return;
      if (OPEN_LABEL.test(label) || button.querySelector(OPEN_ICON)) emptyForm = pathname;
    };
    // Sekali ada isian di dalam form, form itu dianggap dikerjakan.
    const onInput = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(FORM_AREA)) emptyForm = "";
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeForm();
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [pathname]);
}
