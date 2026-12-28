"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Filter } from "lucide-react";
import { rupiah } from "@/lib/dashboard-data";
import { useClientReady } from "@/lib/context/data-context";
import { useDashboardData } from "@/lib/dashboard-scope";
import { useCanSeeHargaAsli } from "@/lib/use-division";
import { filterTransactions } from "@/lib/dashboard-filter";

interface StockTableProps {
  startDate?: string;
  endDate?: string;
  branch?: string;
}

const filters = ["Semua", "Ban", "Velg", "Aksesori"];

const HEAD = "sticky top-0 z-10 whitespace-nowrap border-b border-border bg-muted px-3 py-2.5 text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export function StockTable({ startDate, endDate, branch }: StockTableProps) {
  const { products, transactions } = useDashboardData();
  const hydrated = useClientReady();
  const showHargaAsli = useCanSeeHargaAsli();
  const [activeFilter, setActiveFilter] = useState("Semua");

  const sourceProducts = hydrated ? products : [];
  const sourceTransactions = hydrated ? transactions : [];

  const filteredProducts = sourceProducts.filter((p) =>
    branch === "All" || p.stockOwner === branch,
  );

  const filteredTransactions = filterTransactions(
    sourceTransactions,
    startDate,
    endDate,
  );
  const soldByProduct = new Map<string, number>();

  for (const trx of filteredTransactions) {
    for (const line of trx.lines ?? []) {
      soldByProduct.set(
        line.productId,
        (soldByProduct.get(line.productId) ?? 0) + line.qty,
      );
    }
  }

  const rows = filteredProducts
    .map((product) => {
      const isBan = product.kategoriUtama === "Ban";
      const category = isBan
        ? "Ban"
        : product.subKategori === "Velg"
          ? "Velg"
          : "Aksesori";
      // Sama dengan kolom Spesifikasi di menu Distribusi.
      const spec = isBan
        ? [
            product.ukuranTapak && product.ukuranTinggi
              ? `${product.ukuranTapak}/${product.ukuranTinggi}`
              : product.ukuranTapak || product.ukuranTinggi,
            product.ring,
          ].filter(Boolean).join(" ")
        : product.subKategori === "Velg"
          ? [product.typeVelg, product.ring, product.wide, product.hole, product.et ? `ET ${product.et}` : "", product.colour, product.nobes].filter(Boolean).join(" • ")
          : product.keterangan || product.ukuran;

      return {
        id: product.id,
        name: product.namaBarang,
        brand:
          product.merekBan || product.merekProduk || product.subKategori || "-",
        image: product.gambar,
        subCategory: product.subKategori,
        owner: product.asalCabang || product.stockOwner || "Semua Cabang",
        supplier: product.supplier || "-",
        spec: spec || "-",
        category,
        capitalPrice: product.standarPrice || product.hargaModalAsli || 0,
        storePrice: product.hargaModalToko || 0,
        stock: product.stok || 0,
        sold: soldByProduct.get(product.id) ?? 0,
        href: `/distribusi?tab=${isBan ? "ban" : product.kategoriUtama === "Sorted" ? "sorted" : "others"}`,
      };
    })
    .filter((row) => activeFilter === "Semua" || row.category === activeFilter);

  return (
    <section
      data-aos="fade-up"
      className="glow-surface surface overflow-hidden p-0 lg:col-span-8"
      aria-label="Daftar stok ban"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">
            Manajemen Stok
          </h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Stok saat ini dari Distribusi
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-2 rounded-xl border border-border bg-muted/60 p-1 text-xs font-medium sm:flex">
            {filters.map((filter) => (
              <button
                type="button"
                key={filter}
                onClick={() => setActiveFilter(filter)}
                className={`rounded-lg px-3 py-1.5 transition-colors ${
                  activeFilter === filter
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground"
                }`}
              >
                {filter}
              </button>
            ))}
          </div>
          <Link
            href="/stock-list"
            className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-medium transition-colors hover:bg-muted/60"
          >
            <Filter className="size-4" />
            Stock List
          </Link>
          <Link
            href="/distribusi"
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5"
          >
            Tambah Item
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </div>

      {/* Scroll internal: sekitar 7 baris terlihat, header tetap menempel. */}
      <div className="mt-5 max-h-[32rem] overflow-auto">
        <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className={`${HEAD} pl-5 text-left sm:pl-6`}>Nama Barang</th>
              <th className={`${HEAD} text-left`}>Pemilik Barang</th>
              <th className={`${HEAD} text-left`}>Supplier</th>
              <th className={`${HEAD} text-left`}>Spesifikasi</th>
              <th className={`${HEAD} text-right`}>Stok</th>
              <th className={`${HEAD} text-center`}>Status</th>
              {showHargaAsli && <th className={`${HEAD} text-right`}>Harga Asli</th>}
              <th className={`${HEAD} text-right`}>Tagihan Toko</th>
              <th className={`${HEAD} pr-5 text-right sm:pr-6`}>Terjual Hari Ini</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={showHargaAsli ? 9 : 8} className="px-6 py-12 text-center text-sm text-muted-foreground">
                  Belum ada produk pada filter ini.
                </td>
              </tr>
            ) : (
              rows.map((item) => {
                const out = item.stock < 2;
                const low = item.stock <= 5;
                const tone = out ? "bg-danger-soft text-danger" : low ? "bg-warning-soft text-warning" : "bg-success-soft text-success";
                const cell = "border-b border-border/70 px-3 py-3 text-xs";

                return (
                  <tr key={item.id} className="group transition-colors hover:bg-muted/40">
                    <td className={`${cell} pl-5 sm:pl-6`}>
                      <Link href={item.href} className="flex min-w-56 items-center gap-3">
                        {item.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.image} alt={item.name} loading="lazy" className="size-10 shrink-0 rounded-xl border border-border object-cover" />
                        ) : (
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 font-display text-[10px] font-semibold text-primary">
                            {item.brand.slice(0, 3).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="max-w-56 truncate text-sm font-medium group-hover:text-primary">{item.name}</p>
                          <p className="truncate text-[11px] text-muted-foreground">{item.subCategory}</p>
                        </div>
                      </Link>
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>{item.owner}</td>
                    <td className={`${cell} whitespace-nowrap`}>{item.supplier}</td>
                    <td className={`${cell} whitespace-nowrap`}>{item.spec}</td>
                    <td className={`${cell} text-right font-mono tabular-nums`}>{item.stock}</td>
                    <td className={`${cell} text-center`}>
                      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-semibold ${tone}`}>
                        {out && <AlertTriangle className="size-3.5" />}
                        {out ? "Wajib Pesan" : low ? "Menipis" : "Tersedia"}
                      </span>
                    </td>
                    {showHargaAsli && <td className={`${cell} whitespace-nowrap text-right font-mono tabular-nums`}>{money(item.capitalPrice)}</td>}
                    <td className={`${cell} whitespace-nowrap text-right font-mono tabular-nums`}>{money(item.storePrice)}</td>
                    <td className={`${cell} pr-5 text-right font-mono tabular-nums sm:pr-6`}>{item.sold}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const money = (value: number) => (value > 0 ? rupiah.format(value) : "-");
