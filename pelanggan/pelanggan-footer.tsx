import Link from "next/link";
import {
  Camera,
  Clock,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Play,
  Users,
} from "lucide-react";
import { STOREFRONT_WHATSAPP } from "./data";

const shopLinks = [
  { label: "Semua Produk", href: "#produk" },
  { label: "Ban Mobil", href: "#produk" },
  { label: "Velg Racing", href: "#produk" },
  { label: "Suspensi", href: "#produk" },
  { label: "Perlengkapan", href: "#produk" },
  { label: "Promo Bulan Ini", href: "#produk" },
];

const helpLinks = [
  { label: "Cara Membeli", href: "#produk" },
  { label: "Pengiriman", href: "#produk" },
  { label: "Garansi Produk", href: "#kontak" },
  { label: "Pemasangan", href: "#kontak" },
  { label: "Hubungi Kami", href: "#kontak" },
];

export function PelangganFooter() {
  return (
    <footer id="kontak" className="border-t border-border bg-card">
      <div className="mx-auto grid w-full max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.4fr_0.7fr_0.7fr_1fr] lg:px-8">
        <div>
          <Link href="/pelanggan" className="inline-flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary font-display text-lg font-bold text-primary-foreground">
              W
            </span>
            <span className="font-display text-lg font-semibold tracking-tight">
              Wheels<span className="text-primary">Kopi</span>
            </span>
          </Link>
          <p className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground">
            Toko ban, velg, suspensi, dan perlengkapan kendaraan. Kami membantu Anda memilih
            produk yang tepat, memasangnya dengan benar, dan berkendara dengan lebih aman.
          </p>
          <div className="mt-5 flex items-center gap-2">
            {[
              { label: "Instagram", icon: Camera },
              { label: "Facebook", icon: Users },
              { label: "YouTube", icon: Play },
            ].map(({ label, icon: Icon }) => (
              <a
                key={label}
                href="#kontak"
                aria-label={label}
                className="flex size-9 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:border-primary-border hover:text-primary"
              >
                <Icon className="size-4" />
              </a>
            ))}
          </div>
        </div>

        <div>
          <p className="font-display text-sm font-semibold">Belanja</p>
          <ul className="mt-4 space-y-2.5">
            {shopLinks.map((link) => (
              <li key={link.label}>
                <a
                  href={link.href}
                  className="text-sm text-muted-foreground transition-colors hover:text-primary"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="font-display text-sm font-semibold">Bantuan</p>
          <ul className="mt-4 space-y-2.5">
            {helpLinks.map((link) => (
              <li key={link.label}>
                <a
                  href={link.href}
                  className="text-sm text-muted-foreground transition-colors hover:text-primary"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="font-display text-sm font-semibold">Hubungi Kami</p>
          <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
            <li className="flex gap-2.5">
              <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>Jl. Kopo No. 128, Bandung, Jawa Barat</span>
            </li>
            <li className="flex gap-2.5">
              <Phone className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>0812-3456-7890</span>
            </li>
            <li className="flex gap-2.5">
              <Mail className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>halo@wheelskopi.id</span>
            </li>
            <li className="flex gap-2.5">
              <Clock className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>Senin - Sabtu, 08.00 - 18.00</span>
            </li>
          </ul>
          <a
            href={STOREFRONT_WHATSAPP}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 font-display text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
          >
            <MessageCircle className="size-4" />
            Chat WhatsApp
          </a>
        </div>
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p className="text-xs text-muted-foreground">
            &copy; 2026 WheelsKopi. Semua harga dalam Rupiah.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {["BCA", "Mandiri", "QRIS", "Tunai"].map((method) => (
              <span
                key={method}
                className="rounded-md border border-border bg-background px-2 py-1 text-[10px] font-semibold tracking-wide text-muted-foreground"
              >
                {method}
              </span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
