import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PelangganCartProvider } from "@/pelanggan/cart-context";
import { PelangganCart } from "@/pelanggan/pelanggan-cart";
import { PelangganHeader } from "@/pelanggan/pelanggan-header";
import { PelangganWhatsApp } from "@/pelanggan/pelanggan-whatsapp";
import { DataProvider } from "@/lib/context/data-context";

export const metadata: Metadata = {
  title: "WheelsKopi | Ban, Velg & Perlengkapan Kendaraan",
  description:
    "Informasi dan pembelian ban, velg, suspensi, serta perlengkapan kendaraan di WheelsKopi.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function PelangganLayout({ children }: { children: ReactNode }) {
  return (
    <DataProvider>
      <PelangganCartProvider>
        <PelangganHeader />
        {children}
        <PelangganCart />
        <PelangganWhatsApp />
      </PelangganCartProvider>
    </DataProvider>
  );
}
