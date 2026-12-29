"use client";

import { useSelloutLock } from "@/lib/use-sellout-lock";
import { displayRole } from "@/lib/auth";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  Database,
  LayoutDashboard,
  Lock,
  LifeBuoy,
  Radio,
  ReceiptText,
  TrendingUp,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCan, useIsAdministrator } from "@/lib/permissions";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/lib/use-current-user";
import { useTenant } from "@/lib/use-tenant";

// Nomor WhatsApp support (format internasional tanpa "+" dan tanpa 0 di depan).
const SUPPORT_WHATSAPP_NUMBER = "6281536313056";

interface NavSubItem {
  administratorOnly?: boolean;
  label: string;
  href?: string;
  moduleId?: string;
}

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  target?: string;
  href?: string;
  moduleId?: string;
  adminOnly?: boolean;
  subItems?: NavSubItem[];
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    target: "overview",
    moduleId: "dashboard",
  },
  {
    id: "distribusi",
    label: "Menu Distribusi",
    icon: Boxes,
    href: "/distribusi",
    moduleId: "distribusi",
  },
  {
    id: "profit",
    label: "Analytics & Profit",
    icon: TrendingUp,
    href: "/profit",
    moduleId: "profit",
  },
  {
    id: "master-management",
    label: "Master Management",
    icon: Database,
    subItems: [
      { label: "Product Store", href: "/products", moduleId: "product" },
      { label: "Supplier", href: "/suppliers", moduleId: "supplier" },
      { label: "Store", href: "/stores", moduleId: "store" },
      { label: "User", href: "/users", moduleId: "user" },
      { label: "Payment", href: "/payments", moduleId: "payment" },
      { label: "Service", href: "/services", moduleId: "service" },
      { label: "Library Cars", href: "/library-cars", moduleId: "library" },
      { label: "Community", href: "/communities", moduleId: "community" },
      { label: "Customer", href: "/customers", moduleId: "customer" },
      { label: "Voucher & Discount", href: "/discounts", moduleId: "discount" },
      { label: "Stock Owner & Rekening", href: "/master-data/pos-toko", administratorOnly: true },
      { label: "Kunci Jaringan Toko", href: "/master-data/kunci-toko", administratorOnly: true },
    ],
  },
  {
    id: "transaction",
    label: "Transaction",
    icon: ReceiptText,
    subItems: [
      { label: "Purchase Orders", href: "/purchase-orders", moduleId: "purchase-order" },
      { label: "Receipt PO", href: "/transaction/receipt", moduleId: "receipt" },
      { label: "Sellout", href: "/transaction/sellout", moduleId: "sellout" },
      { label: "Invoice", href: "/transaction/invoice", moduleId: "invoice" },
      { label: "Movement", href: "/transaction/movement", moduleId: "movement" },
      { label: "Sellout Tukar Tambah", href: "/transaction/tukar-tambah", moduleId: "trade-sellout" },
      { label: "Trade Sellout", href: "/transaction/trade-sellout", moduleId: "trade-sellout" },
      { label: "Daily Spend", href: "/transaction/daily-spend", moduleId: "daily-spend" },
      { label: "Finance Store", href: "/finance-store", moduleId: "finance-store" },
      { label: "Gaji Karyawan", href: "/payroll", moduleId: "gaji" },
      { label: "Sales Orders", href: "/transaction/sales-orders", moduleId: "sales-order" },
      { label: "Sellout Global", href: "/transaction/sellout-global", moduleId: "sellout-global" },
      {
        label: "Daily Spend Global",
        href: "/transaction/daily-spend-global",
        moduleId: "daily-spend-global",
      },
    ],
  },
  {
    id: "report",
    label: "Report",
    icon: BarChart3,
    subItems: [
      { label: "Report Sellout", href: "/report/sellout", moduleId: "report" },
      { label: "Report Profit", href: "/report/profit", moduleId: "report" },
      { label: "Report Sellout Tukar Tambah", href: "/report/trade-sellout", moduleId: "trade-sellout" },
    ],
  },
  {
    id: "daily-ops",
    label: "On Going Daily Ops",
    icon: Radio,
    href: "/daily-ops",
    moduleId: "daily-ops",
  },
  {
    id: "utility",
    label: "Utility",
    icon: Wrench,
    href: "/settings/utility",
    moduleId: "utility",
  },
];

interface SidebarProps {
  onNavigate?: () => void;
}

/** Id grup menu (yang punya submenu) yang berisi halaman aktif, jika ada. */
function findActiveGroupId(pathname: string): string | undefined {
  return NAV_ITEMS.find((item) =>
    item.subItems?.some((child) => child.href === pathname),
  )?.id;
}

export function Sidebar({ onNavigate }: SidebarProps) {
  const [active, setActive] = useState("overview");
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement>(null);
  const can = useCan();
  const selloutLocked = useSelloutLock() === true;
  const isAdministrator = useIsAdministrator();
  const currentUser = useCurrentUser();
  const tenant = useTenant();
  const supportUrl = `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(
    `Halo, saya butuh bantuan terkait aplikasi ${tenant.name}.`,
  )}`;
  const displayName = currentUser.name || "Pengguna";
  const roleName = displayRole(currentUser.role) || "—";

  // Sidebar dibuat ulang di setiap halaman (AppShell ada di tiap page), jadi
  // state awalnya harus langsung benar: buka grup yang berisi halaman aktif.
  // Master Management hanya terbuka default jika tidak ada grup aktif.
  const [expanded, setExpanded] = useState<string[]>(() => {
    const activeGroupId = findActiveGroupId(pathname);

    return [activeGroupId ?? "master-management"];
  });

  // Gulir daftar menu ke item aktif agar tidak kembali ke paling atas.
  useEffect(() => {
    const nav = navRef.current;
    const activeItem = nav?.querySelector<HTMLElement>('[aria-current="page"]');

    if (!nav || !activeItem) {
      return;
    }

    const navRect = nav.getBoundingClientRect();
    const itemRect = activeItem.getBoundingClientRect();

    nav.scrollTop +=
      itemRect.top - navRect.top - nav.clientHeight / 2 + itemRect.height / 2;
  }, [pathname]);

  useEffect(() => {
    const element = document.getElementById("overview");

    if (!element) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);

        if (visible) {
          setActive(visible.target.id);
        }
      },
      { rootMargin: "-18% 0px -68% 0px", threshold: 0 },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  const toggleExpand = (id: string) => {
    setExpanded((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleDashboard = () => {
    setActive("overview");

    if (pathname !== "/") {
      router.push("/");
      onNavigate?.();

      return;
    }

    document
      .getElementById("overview")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    onNavigate?.();
  };

  return (
    <aside className="flex h-full flex-col gap-6 overflow-hidden px-4 py-5">
      <div className="flex items-center gap-3 px-1">
        <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
          <Image
            src={tenant.logo || "/logo.png"}
            alt={`Logo ${tenant.name}`}
            fill
            sizes="44px"
            className="object-contain p-1.5"
            priority
          />
        </span>
        <div className="min-w-0">
          <p className="font-display truncate text-[17px] leading-tight font-semibold tracking-tight">
            {tenant.name}
          </p>
          <p className="truncate text-[11px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
            ERP Ban &amp; Velg
          </p>
        </div>
      </div>

      <nav
        ref={navRef}
        aria-label="Navigasi utama"
        className="no-scrollbar flex-1 overflow-y-auto"
      >
        <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Menu Utama
        </p>
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isDashboard = item.target === "overview";

            const subItems = item.subItems?.filter(
              (child) =>
                (!child.administratorOnly ||
                  currentUser.role.toLowerCase() === "administrator") &&
                (!child.moduleId || can(child.moduleId, "view")),
            );

            if (item.adminOnly && !isAdministrator) {
              return null;
            }

            if (!subItems && item.moduleId && !can(item.moduleId, "view")) {
              return null;
            }

            if (subItems && subItems.length === 0) {
              return null;
            }

            const isDashboardActive =
              isDashboard && pathname === "/" && active === "overview";

            const isActive =
              isDashboardActive ||
              (item.href !== undefined && pathname === item.href);

            const isExpanded =
              expanded.includes(item.id) ||
              subItems?.some((child) => child.href === pathname) === true;

            if (!subItems) {
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (isDashboard) {
                        handleDashboard();
                      } else if (item.href) {
                        router.push(item.href);
                        onNavigate?.();
                      }
                    }}
                    aria-current={isActive ? "page" : undefined}
                    className={`glow-surface group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      isActive
                        ? "bg-primary-soft text-accent-foreground shadow-[inset_0_0_0_1px_var(--primary-border)]"
                        : "text-muted-foreground hover:translate-x-0.5 hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <span
                      className={`absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-full bg-primary transition-all duration-300 ${
                        isActive
                          ? "scale-y-100 opacity-100"
                          : "scale-y-0 opacity-0"
                      }`}
                    />
                    <Icon
                      className={`size-[18px] shrink-0 transition-colors ${isActive ? "text-primary" : ""}`}
                    />
                    <span className="flex-1 text-left">{item.label}</span>
                  </button>
                </li>
              );
            }

            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => toggleExpand(item.id)}
                  aria-expanded={isExpanded}
                  className="glow-surface group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-all duration-200 hover:translate-x-0.5 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Icon className="size-[18px] shrink-0" />
                  <span className="flex-1 text-left">{item.label}</span>
                  {isExpanded ? (
                    <ChevronDown className="size-4 shrink-0 transition-transform duration-200" />
                  ) : (
                    <ChevronRight className="size-4 shrink-0 transition-transform duration-200" />
                  )}
                </button>
                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                    isExpanded
                      ? "grid-rows-[1fr] opacity-100"
                      : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <ul className="overflow-hidden">
                    <li className="pl-6">
                      <div className="mt-1 mb-1 space-y-1 border-l-2 border-border/70 pl-2">
                        {subItems.map((child) => {
                          const childActive =
                            child.href !== undefined && child.href === pathname;

                          const childLocked =
                            selloutLocked &&
                            (child.href === "/transaction/sellout" ||
                              child.href === "/transaction/movement");

                          return (
                            <button
                              disabled={childLocked}
                              title={childLocked ? "Terkunci: hanya bisa dari internet toko" : undefined}
                              key={child.label}
                              type="button"
                              onClick={() => {
                                if (!child.href) {
                                  return;
                                }

                                router.push(child.href);
                                onNavigate?.();
                              }}
                              aria-current={childActive ? "page" : undefined}
                              className={`glow-surface flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors ${
                                childActive
                                  ? "bg-primary-soft font-medium text-accent-foreground"
                                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                              } ${child.href ? "" : "cursor-default opacity-60"} disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                              <ChevronsRight
                                className={`size-3.5 shrink-0 ${childActive ? "text-primary" : ""}`}
                              />
                              {child.label}
                              {childLocked && <Lock className="ml-auto size-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </li>
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-4">
        <div className="absolute -top-8 -right-6 size-24 rounded-full bg-primary/15 blur-2xl" />
        <LifeBuoy className="size-5 text-primary" />
        <p className="mt-2.5 text-sm font-semibold">Butuh bantuan?</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Tim support siap membantu operasional toko Anda.
        </p>
        <a
          href={supportUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 block w-full rounded-xl bg-primary px-3 py-2 text-center text-xs font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5 active:translate-y-0"
        >
          Hubungi Support
        </a>
      </div>

      <button
        type="button"
        className="flex items-center gap-3 rounded-2xl border border-border bg-card p-2.5 text-left transition-colors hover:bg-muted/60"
      >
        <UserAvatar
          name={currentUser.name}
          photo={currentUser.photo}
          className="size-9 text-xs"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">
            {displayName}
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {roleName}
          </span>
        </span>
        <ChevronDown className="size-4 text-muted-foreground" />
      </button>
    </aside>
  );
}