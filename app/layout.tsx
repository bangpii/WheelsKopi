import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist_Mono, Inter, Poppins } from "next/font/google";
import { AuthGate } from "../components/auth-gate";
import { TenantTheme } from "../components/tenant-theme";
import { ServerHealthWatcher } from "../components/server-health-watcher";
import { DataProvider } from "@/lib/context/data-context";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Nama toko dipasang di browser oleh TenantTheme.
  title: "ERP Dashboard",
  description:
    "Sistem ERP WheelsKopi untuk manajemen stok ban, penjualan, transaksi, pelanggan, dan supplier.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

const themeInitScript = `
  (function() {
    try {
      const key = 'wheelskopi-theme';
      const stored = localStorage.getItem(key);
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (stored === 'dark' || (!stored && prefersDark)) {
        document.documentElement.classList.add('dark');
      }
    } catch (e) {}
  })();
`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${poppins.variable} ${inter.variable} ${geistMono.variable} h-full antialiased`}
      style={{ textSizeAdjust: "100%" }}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full bg-background font-sans text-foreground">
        <DataProvider>
          <ServerHealthWatcher />
          <TenantTheme />
          <Suspense fallback={<div className="min-h-screen bg-background" />}>
            <AuthGate>{children}</AuthGate>
          </Suspense>
        </DataProvider>
      </body>
    </html>
  );
}