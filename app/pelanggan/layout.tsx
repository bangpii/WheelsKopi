import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PelangganCartProvider } from "@/pelanggan/cart-context";
import { PelangganCart } from "@/pelanggan/pelanggan-cart";
import { PelangganHeader } from "@/pelanggan/pelanggan-header";
import { PelangganWhatsApp } from "@/pelanggan/pelanggan-whatsapp";

export const metadata: Metadata = {
  title: "WheelsKopi | Ban, Velg & Perlengkapan Kendaraan",
  description:
    "Informasi dan pembelian ban, velg, suspensi, serta perlengkapan kendaraan di WheelsKopi.",
};

export default function PelangganLayout({ children }: { children: ReactNode }) {
  return (
    <PelangganCartProvider>
      <PelangganHeader />
      {children}
      <PelangganCart />
      <PelangganWhatsApp />
    </PelangganCartProvider>
  );
}
