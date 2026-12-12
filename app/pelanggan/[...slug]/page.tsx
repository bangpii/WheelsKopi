import Link from "next/link";
import { ArrowLeft, Construction } from "lucide-react";
import { PelangganFooter } from "@/pelanggan/pelanggan-footer";

export default function PelangganPlaceholderPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-24 text-center sm:px-6">
        <span className="flex size-16 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Construction className="size-8" />
        </span>
        <p className="mt-6 text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">
          Dalam pengembangan
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">
          Halaman segera hadir
        </h1>
        <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
          Halaman ini sedang kami siapkan. Sementara itu, Anda bisa melihat produk dan
          menyelesaikan pesanan dari halaman utama.
        </p>
        <Link
          href="/pelanggan#produk"
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
        >
          <ArrowLeft className="size-4" />
          Kembali belanja
        </Link>
      </section>

      <PelangganFooter />
    </main>
  );
}
