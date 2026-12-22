import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { MekanikHeader } from "@/mekanik/mekanik-header";
import { MekanikWhatsApp } from "@/mekanik/mekanik-whatsapp";

export const metadata: Metadata = {
  title: "Mekanik | Stok & Harga",
  description: "Stok dan harga jual Product Store cabang untuk mekanik.",
};

// Turunan warna dari --primary, jadi otomatis mengikuti warna tema cabang.
const brandColors = {
  "--brand-deep": "color-mix(in srgb, var(--primary) 12%, #050507)",
  "--brand-bright": "color-mix(in srgb, var(--primary) 60%, #ffffff)",
} as CSSProperties;

export default function MekanikLayout({ children }: { children: ReactNode }) {
  return (
    <div style={brandColors}>
      <MekanikHeader />
      {children}
      <MekanikWhatsApp />
    </div>
  );
}
