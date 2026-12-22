"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import {
  ArrowRight,
  ChevronDown,
  CircleDot,
  Menu,
  LogOut,
  MessageCircle,
  Search,
  Package,
  X,
} from "lucide-react";
import { AosInit } from "@/components/aos-init";
import { ThemeToggle } from "@/components/theme-toggle";
import { LogoutConfirmModal } from "@/components/logout-confirm-modal";
import { clearSession } from "@/lib/auth";
import { loginPathFor } from "@/lib/tenant";
import { useTenant } from "@/lib/use-tenant";
import {
  MEKANIK_BASE,
  MEKANIK_NAV,
  MEKANIK_STOCK_HREF,
  MEKANIK_WHATSAPP_URL,
} from "./nav";

interface NavAnchorProps {
  href: string;
  external?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
  children: ReactNode;
}

/** Link internal (next/link) atau eksternal (tab baru) dengan satu API. */
function NavAnchor({ href, external, className, style, onClick, children }: NavAnchorProps) {
  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        style={style}
        onClick={onClick}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={className} style={style} onClick={onClick}>
      {children}
    </Link>
  );
}

function isActivePath(pathname: string, href: string): boolean {
  if (href === MEKANIK_BASE) {
    return pathname === MEKANIK_BASE;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

const CLOSE_DELAY_MS = 140;
/** Dropdown desktop menutup sendiri setelah sekian lama tanpa interaksi. */
const IDLE_CLOSE_MS = 1500;

export function MekanikHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const tenant = useTenant();
  const [brandFirst, ...brandRest] = tenant.name.split(" ");
  const [confirmLogout, setConfirmLogout] = useState(false);

  const logout = () => {
    clearSession();
    setConfirmLogout(false);
    router.replace(loginPathFor(tenant.id));
  };

  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [logoFailed, setLogoFailed] = useState(false);

  const headerRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const idleTimer = useRef<number | undefined>(undefined);

  const cancelClose = () => {
    if (closeTimer.current !== undefined) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = undefined;
    }
  };

  const cancelIdle = () => {
    if (idleTimer.current !== undefined) {
      window.clearTimeout(idleTimer.current);
      idleTimer.current = undefined;
    }
  };

  const scheduleIdleClose = () => {
    cancelIdle();
    idleTimer.current = window.setTimeout(() => setOpenMenu(null), IDLE_CLOSE_MS);
  };

  const scheduleClose = () => {
    cancelClose();
    cancelIdle();
    closeTimer.current = window.setTimeout(() => setOpenMenu(null), CLOSE_DELAY_MS);
  };

  const closeMenuNow = () => {
    cancelClose();
    cancelIdle();
    setOpenMenu(null);
  };

  const openDesktopMenu = (id: string) => {
    cancelClose();
    setOpenMenu(id);
    setSearchOpen(false);
    // Mulai hitung idle; gerakan pointer di header akan mereset.
    scheduleIdleClose();
  };

  useEffect(() => {
    return () => {
      cancelClose();
      cancelIdle();
    };
  }, []);

  // Bayangan header muncul saat halaman di-scroll (tanpa state agar tidak re-render).
  useEffect(() => {
    const header = headerRef.current;

    if (!header) {
      return;
    }

    const update = () => {
      header.dataset.scrolled = window.scrollY > 8 ? "true" : "false";
    };

    update();
    window.addEventListener("scroll", update, { passive: true });

    return () => window.removeEventListener("scroll", update);
  }, []);

  // Esc menutup semua panel, klik di luar header menutup dropdown,
  // scroll halaman dikunci saat menu mobile terbuka.
  useEffect(() => {
    if (!mobileOpen && !searchOpen && openMenu === null) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        setSearchOpen(false);
        setOpenMenu(null);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;

      if (
        openMenu !== null &&
        target instanceof Node &&
        headerRef.current &&
        !headerRef.current.contains(target)
      ) {
        setOpenMenu(null);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);

    if (mobileOpen) {
      document.body.style.overflow = "hidden";
    }

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      document.body.style.overflow = "";
    };
  }, [mobileOpen, searchOpen, openMenu]);

  const closeAll = () => {
    cancelClose();
    cancelIdle();
    setMobileOpen(false);
    setSearchOpen(false);
    setOpenMenu(null);
  };

  const toggleSearch = () => {
    const next = !searchOpen;

    setSearchOpen(next);
    setMobileOpen(false);
    setOpenMenu(null);

    if (next) {
      // Tunggu panel terbuka sebelum fokus ke input.
      window.setTimeout(() => searchInputRef.current?.focus(), 120);
    }
  };

  const toggleMobile = () => {
    setMobileOpen((open) => !open);
    setSearchOpen(false);
    setOpenMenu(null);
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const keyword = query.trim();

    if (!keyword) {
      return;
    }

    closeAll();
    router.push(`${MEKANIK_BASE}?q=${encodeURIComponent(keyword)}#produk`);
  };

  const iconButton =
    "relative flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-all duration-300 hover:-translate-y-0.5 hover:border-primary-border hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

  // Jarak pinggir sama dengan header dashboard.
  const gutter = "px-3 sm:px-4 lg:px-6 xl:px-7 2xl:px-8";

  const menuOpen = openMenu !== null;

  return (
    <>
      <AosInit />

      <header
        ref={headerRef}
        data-scrolled="false"
        data-menu={menuOpen}
        data-aos="fade-down"
        data-aos-duration="700"
        onMouseEnter={cancelClose}
        onMouseLeave={scheduleClose}
        onPointerMove={() => {
          if (openMenu !== null) scheduleIdleClose();
        }}
        className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-xl transition-[box-shadow,background-color,border-color] duration-300 data-[menu=true]:border-transparent data-[menu=true]:bg-background data-[scrolled=true]:shadow-[var(--shadow-soft)]"
      >
        <div className={`flex h-16 w-full items-center gap-2 sm:gap-3 lg:h-[72px] ${gutter}`}>
          {/* Brand */}
          <Link
            href={MEKANIK_BASE}
            onClick={closeAll}
            onMouseEnter={closeMenuNow}
            aria-label={`${tenant.name} - Beranda`}
            className="group flex min-w-0 shrink-0 items-center gap-2.5"
          >
            <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-black/5 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
              {logoFailed ? (
                <CircleDot className="size-6 text-primary" />
              ) : (
                <Image
                  src={tenant.logo || "/logo.png"}
                  alt={`Logo ${tenant.name}`}
                  fill
                  sizes="40px"
                  className="object-contain p-1"
                  onError={() => setLogoFailed(true)}
                />
              )}
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="font-display truncate text-base font-semibold tracking-tight">
                {brandFirst} <span className="text-primary">{brandRest.join(" ")}</span>
              </span>
              <span className="hidden text-[11px] font-medium tracking-wide text-muted-foreground uppercase sm:block">
                Mekanik
              </span>
            </span>
          </Link>

          {/* Navigasi desktop */}
          <nav
            aria-label="Menu utama"
            className="ml-4 hidden flex-1 items-center justify-center gap-0.5 xl:flex"
          >
            {MEKANIK_NAV.map((item, index) => {
              const Icon = item.icon;
              const active = isActivePath(pathname, item.href);
              const hasMenu = Boolean(item.groups?.length);
              const isOpen = openMenu === item.label;

              return (
                <div
                  key={item.label}
                  data-aos="fade-down"
                  data-aos-delay={120 + index * 60}
                  onMouseEnter={() => (hasMenu ? openDesktopMenu(item.label) : closeMenuNow())}
                >
                  <div
                    data-active={active}
                    data-open={isOpen}
                    className="group relative flex items-center rounded-xl transition-colors duration-300 hover:bg-muted/70 data-[open=true]:bg-muted/70"
                  >
                    <Link
                      href={item.href}
                      onClick={closeAll}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-1.5 rounded-xl py-2 font-display text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors duration-300 group-hover:text-foreground group-data-[active=true]:text-foreground group-data-[open=true]:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                        hasMenu ? "pr-1 pl-3" : "px-3"
                      }`}
                    >
                      <Icon className="hidden size-4 transition-all duration-300 group-hover:-translate-y-0.5 group-hover:scale-110 group-hover:text-primary group-data-[active=true]:text-primary 2xl:block" />
                      {item.label}
                    </Link>

                    {hasMenu && (
                      <button
                        type="button"
                        aria-label={`Buka submenu ${item.label}`}
                        aria-haspopup="true"
                        aria-expanded={isOpen}
                        onClick={() => {
                          cancelClose();
                          setSearchOpen(false);
                          setOpenMenu(isOpen ? null : item.label);
                        }}
                        className="mr-1 flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-300 group-hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <ChevronDown className="size-3.5 transition-transform duration-300 group-data-[open=true]:rotate-180" />
                      </button>
                    )}

                    <span className="pointer-events-none absolute inset-x-3 bottom-0.5 h-0.5 origin-center scale-x-0 rounded-full bg-primary transition-transform duration-300 ease-out group-hover:scale-x-100 group-data-[active=true]:scale-x-100 group-data-[open=true]:scale-x-100" />
                  </div>
                </div>
              );
            })}
          </nav>

          {/* Aksi kanan */}
          <div className="ml-auto flex items-center gap-2 xl:ml-0" onMouseEnter={closeMenuNow}>
            <button
              type="button"
              onClick={toggleSearch}
              aria-label={searchOpen ? "Tutup pencarian" : "Cari produk"}
              aria-expanded={searchOpen}
              className={iconButton}
            >
              {searchOpen ? <X className="size-[18px]" /> : <Search className="size-[18px]" />}
            </button>

            <ThemeToggle />

            <button
              type="button"
              onClick={() => {
                closeAll();
                setConfirmLogout(true);
              }}
              aria-label="Keluar"
              title="Keluar"
              className={iconButton}
            >
              <LogOut className="size-[18px]" />
            </button>

            <Link
              href={MEKANIK_STOCK_HREF}
              className="group hidden h-10 items-center gap-2 rounded-xl bg-primary px-4 font-display text-sm font-semibold text-primary-foreground shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:inline-flex"
            >
              <Package className="size-4 transition-transform duration-300 group-hover:rotate-12" />
              <span className="hidden 2xl:inline">Lihat Stok</span>
              <span className="2xl:hidden">Stok</span>
            </Link>

            <button
              type="button"
              onClick={toggleMobile}
              aria-label={mobileOpen ? "Tutup menu" : "Buka menu"}
              aria-expanded={mobileOpen}
              className={`${iconButton} xl:hidden`}
            >
              {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {/* Dropdown desktop (mega menu), satu panel per menu */}
        {MEKANIK_NAV.map((item) => {
          if (!item.groups?.length) {
            return null;
          }

          const isOpen = openMenu === item.label;
          const FeatureIcon = item.feature?.icon;
          let order = 0;

          return (
            <div
              key={`panel-${item.label}`}
              data-open={isOpen}
              inert={!isOpen}
              className="group/panel pointer-events-none invisible absolute inset-x-0 top-full hidden -translate-y-2 opacity-0 transition-[opacity,transform,visibility] duration-300 ease-out data-[open=true]:pointer-events-auto data-[open=true]:visible data-[open=true]:translate-y-0 data-[open=true]:opacity-100 xl:block"
            >
              {/* Dropdown menempel ke header: selebar layar, warna sama dengan header */}
              <div className="relative overflow-hidden border-b border-border bg-background shadow-[var(--shadow-lift)]">
                {/* Garis pemisah tipis, sejajar dengan padding header */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-3 top-0 h-px bg-border/70 sm:inset-x-4 lg:inset-x-6 xl:inset-x-7 2xl:inset-x-8"
                />
                {/* Latar: cahaya warna tema + pola grid halus */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_95%_at_92%_0%,color-mix(in_oklab,var(--primary)_14%,transparent),transparent_70%)]"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(65%_110%_at_100%_0%,black,transparent_75%)]"
                />

                <div
                  className={`relative grid w-full gap-8 px-3 py-7 sm:px-4 lg:px-6 xl:px-7 2xl:px-8 ${
                    item.feature ? "xl:grid-cols-[minmax(0,1fr)_340px]" : ""
                  }`}
                >
                  <div className="-ml-2.5 grid content-start gap-x-8 gap-y-6 xl:grid-cols-3">
                    {item.groups.map((group) => (
                      <div key={group.title}>
                        <p className="mb-2 px-2.5 font-display text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                          {group.title}
                        </p>
                        <ul className="flex flex-col gap-0.5">
                          {group.items.map((child) => {
                            const ChildIcon = child.icon;
                            const delay = 90 + order * 45;

                            order += 1;

                            return (
                              <li
                                key={child.label}
                                style={{ transitionDelay: isOpen ? `${delay}ms` : "0ms" }}
                                className="translate-y-2 opacity-0 transition-[opacity,transform] duration-300 group-data-[open=true]/panel:translate-y-0 group-data-[open=true]/panel:opacity-100"
                              >
                                <NavAnchor
                                  href={child.href}
                                  external={child.external}
                                  onClick={closeAll}
                                  className="group/item flex items-start gap-3 rounded-xl p-2.5 transition-colors duration-300 hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-all duration-300 group-hover/item:scale-105 group-hover/item:border-transparent group-hover/item:bg-primary group-hover/item:text-primary-foreground">
                                    <ChildIcon className="size-[18px]" />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1 font-display text-sm font-semibold">
                                      {child.label}
                                      <ArrowRight className="size-3.5 -translate-x-1 text-primary opacity-0 transition-all duration-300 group-hover/item:translate-x-0 group-hover/item:opacity-100" />
                                    </span>
                                    <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                                      {child.description}
                                    </span>
                                  </span>
                                </NavAnchor>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>

                  {item.feature && FeatureIcon && (
                    <div
                      style={{ transitionDelay: isOpen ? "140ms" : "0ms" }}
                      className="translate-y-2 opacity-0 transition-[opacity,transform] duration-300 group-data-[open=true]/panel:translate-y-0 group-data-[open=true]/panel:opacity-100"
                    >
                      <NavAnchor
                        href={item.feature.href}
                        external={item.feature.external}
                        onClick={closeAll}
                        className="group/feature relative flex h-full min-h-[200px] flex-col justify-between overflow-hidden rounded-2xl bg-primary p-6 text-primary-foreground shadow-[var(--shadow-lift)] transition-transform duration-300 hover:-translate-y-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <span
                          aria-hidden
                          className="absolute -top-12 -right-12 size-44 rounded-full bg-white/15 transition-transform duration-700 group-hover/feature:scale-125"
                        />
                        <span
                          aria-hidden
                          className="absolute -right-4 -bottom-16 size-40 rounded-full bg-black/10 transition-transform duration-700 group-hover/feature:scale-125"
                        />
                        <span className="relative flex size-11 items-center justify-center rounded-xl bg-white/20">
                          <FeatureIcon className="size-5" />
                        </span>
                        <span className="relative mt-6 block">
                          <span className="block font-display text-lg leading-snug font-semibold">
                            {item.feature.title}
                          </span>
                          <span className="mt-1.5 block text-sm leading-6 opacity-90">
                            {item.feature.description}
                          </span>
                          <span className="mt-4 inline-flex items-center gap-1.5 font-display text-sm font-semibold">
                            {item.feature.cta}
                            <ArrowRight className="size-4 transition-transform duration-300 group-hover/feature:translate-x-1" />
                          </span>
                        </span>
                      </NavAnchor>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Panel pencarian */}
        <div
          className={`absolute inset-x-0 top-full grid border-b border-border bg-background/95 backdrop-blur-xl transition-[grid-template-rows,opacity] duration-300 ease-out ${
            searchOpen
              ? "grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] border-transparent opacity-0"
          }`}
          inert={!searchOpen}
        >
          <div className="overflow-hidden">
            <form
              onSubmit={submitSearch}
              role="search"
              className={`flex w-full items-center gap-2 py-3 ${gutter}`}
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari ban, velg, shock, filter oli..."
                  aria-label="Cari produk"
                  className="h-11 w-full rounded-xl border border-border bg-card pr-4 pl-10 text-sm outline-none transition-shadow placeholder:text-muted-foreground focus:border-primary-border focus:ring-2 focus:ring-ring"
                />
              </div>
              <button
                type="submit"
                className="h-11 rounded-xl bg-primary px-5 font-display text-sm font-semibold text-primary-foreground transition-transform duration-300 hover:-translate-y-0.5"
              >
                Cari
              </button>
            </form>
          </div>
        </div>

        {/* Panel menu mobile (accordion) */}
        <div
          className={`absolute inset-x-0 top-full grid border-b border-border bg-background shadow-[var(--shadow-soft)] transition-[grid-template-rows,opacity] duration-300 ease-out xl:hidden ${
            mobileOpen
              ? "grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] border-transparent opacity-0"
          }`}
          inert={!mobileOpen}
        >
          <div className="overflow-hidden">
            <nav
              aria-label="Menu utama mobile"
              className="flex max-h-[calc(100dvh-4rem)] w-full flex-col gap-1 overflow-y-auto px-3 py-4 sm:px-4"
            >
              {MEKANIK_NAV.map((item) => {
                const Icon = item.icon;
                const active = isActivePath(pathname, item.href);
                const hasMenu = Boolean(item.groups?.length);
                const expanded = mobileExpanded === item.label;

                const rowClass =
                  "group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-display text-[15px] font-medium text-muted-foreground transition-all duration-300 hover:bg-muted hover:text-foreground data-[active=true]:bg-primary-soft data-[active=true]:text-primary";

                const iconBox = (
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card transition-colors duration-300 group-hover:border-primary-border group-hover:text-primary group-data-[active=true]:border-primary-border group-data-[active=true]:text-primary">
                    <Icon className="size-[18px]" />
                  </span>
                );

                if (!hasMenu) {
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      onClick={closeAll}
                      data-active={active}
                      className={rowClass}
                    >
                      {iconBox}
                      {item.label}
                    </Link>
                  );
                }

                return (
                  <div key={item.label}>
                    <button
                      type="button"
                      data-active={active || expanded}
                      aria-expanded={expanded}
                      onClick={() => setMobileExpanded(expanded ? null : item.label)}
                      className={rowClass}
                    >
                      {iconBox}
                      <span className="flex-1">{item.label}</span>
                      <ChevronDown
                        className={`size-4 transition-transform duration-300 ${
                          expanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    <div
                      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                        expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                      }`}
                      inert={!expanded}
                    >
                      <div className="overflow-hidden">
                        <div className="ml-[1.35rem] flex flex-col gap-3 border-l border-border py-2 pl-3">
                          <Link
                            href={item.href}
                            onClick={closeAll}
                            className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 font-display text-sm font-semibold text-primary"
                          >
                            Lihat semua {item.label}
                            <ArrowRight className="size-4" />
                          </Link>

                          {item.groups?.map((group) => (
                            <div key={group.title}>
                              <p className="mb-1 px-2.5 font-display text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                                {group.title}
                              </p>
                              {group.items.map((child) => {
                                const ChildIcon = child.icon;

                                return (
                                  <NavAnchor
                                    key={child.label}
                                    href={child.href}
                                    external={child.external}
                                    onClick={closeAll}
                                    className="group/child flex items-center gap-3 rounded-lg px-2.5 py-2 transition-all duration-300 hover:translate-x-1 hover:bg-muted"
                                  >
                                    <ChildIcon className="size-4 shrink-0 text-muted-foreground transition-colors duration-300 group-hover/child:text-primary" />
                                    <span className="min-w-0">
                                      <span className="block font-display text-sm font-medium">
                                        {child.label}
                                      </span>
                                      <span className="block text-xs text-muted-foreground">
                                        {child.description}
                                      </span>
                                    </span>
                                  </NavAnchor>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-4">
                <Link
                  href={MEKANIK_STOCK_HREF}
                  onClick={closeAll}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-display text-sm font-semibold text-primary-foreground transition-transform duration-300 hover:-translate-y-0.5"
                >
                  <Package className="size-4" />
                  Stok
                </Link>
                <a
                  href={MEKANIK_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card font-display text-sm font-semibold transition-all duration-300 hover:-translate-y-0.5 hover:border-primary-border hover:text-primary"
                >
                  <MessageCircle className="size-4" />
                  WhatsApp
                </a>
              </div>
            </nav>
          </div>
        </div>
      </header>

      <LogoutConfirmModal
        open={confirmLogout}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={logout}
      />

      {/* Peredup halaman di belakang dropdown desktop */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 z-30 hidden bg-black/35 backdrop-blur-[2px] transition-opacity duration-300 xl:block ${
          menuOpen ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Latar gelap di belakang menu mobile */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Tutup menu"
          onClick={closeAll}
          className="fixed inset-0 top-16 z-30 bg-black/40 backdrop-blur-[2px] lg:top-[72px] xl:hidden"
        />
      )}
    </>
  );
}