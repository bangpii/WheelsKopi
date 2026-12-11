import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PelangganHeader } from "@/pelanggan/pelanggan-header";

export const metadata: Metadata = {
  title: "WheelsKopi | Ban, Velg & Perlengkapan Kendaraan",
  description:
    "Informasi dan pembelian ban, velg, suspensi, serta perlengkapan kendaraan di WheelsKopi.",
};

export default function PelangganLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PelangganHeader />
      {children}
    </>
  );
}
