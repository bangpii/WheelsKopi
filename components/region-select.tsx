"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, LoaderCircle, Search } from "lucide-react";

/* ------------------------------------------------------------------ */
/*  API wilayah Indonesia v2 (statis, tanpa API key)                  */
/*  Sumber: https://github.com/emsifa/api-wilayah-indonesia           */
/*  Respons: { data: [{ id, name, ... }], meta }. ID hirarkis pakai   */
/*  titik: 12 -> 12.71 -> 12.71.01 -> 12.71.01.1001                    */
/* ------------------------------------------------------------------ */

const API_BASE = "https://www.emsifa.com/api-wilayah-indonesia/v2";

interface RegionItem {
  id: string;
  name: string;
}

interface RegionApiResponse {
  data: RegionItem[];
}

interface RegionListState {
  items: RegionItem[];
  loading: boolean;
  error: boolean;
  retry: () => void;
}

const EMPTY_ITEMS: RegionItem[] = [];

// Cache level modul: satu URL cukup di-fetch sekali selama tab terbuka.
const listCache = new Map<string, RegionItem[]>();

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function findId(items: RegionItem[], name: string): string | null {
  if (!name) return null;

  return items.find((item) => sameName(item.name, name))?.id ?? null;
}

function useRegionList(path: string | null): RegionListState {
  const [, setVersion] = useState(0);
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path || listCache.has(path)) return;

    let cancelled = false;

    async function load(target: string) {
      try {
        const response = await fetch(`${API_BASE}/${target}`);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const body: RegionApiResponse = await response.json();

        if (!Array.isArray(body.data)) {
          throw new Error("Format respons wilayah tidak dikenali");
        }

        listCache.set(
          target,
          body.data.map((item) => ({ id: item.id, name: item.name })),
        );

        if (cancelled) return;

        setFailedPath((current) => (current === target ? null : current));
        setVersion((current) => current + 1);
      } catch (error) {
        console.error(`Gagal memuat data wilayah (${API_BASE}/${target}):`, error);

        if (!cancelled) setFailedPath(target);
      }
    }

    void load(path);

    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  const cached = path ? listCache.get(path) : undefined;

  const retry = () => {
    setFailedPath(null);
    setAttempt((current) => current + 1);
  };

  return {
    items: cached ?? EMPTY_ITEMS,
    loading: path !== null && !cached && failedPath !== path,
    error: path !== null && !cached && failedPath === path,
    retry,
  };
}

/* ------------------------------------------------------------------ */
/*  Dropdown dengan kolom pencarian                                   */
/* ------------------------------------------------------------------ */

interface SearchableSelectProps {
  label: string;
  placeholder: string;
  value: string;
  options: RegionItem[];
  disabled?: boolean;
  loading?: boolean;
  error?: boolean;
  onSelect: (item: RegionItem) => void;
  onRetry?: () => void;
}

export function SearchableSelect({
  label,
  placeholder,
  value,
  options,
  disabled = false,
  loading = false,
  error = false,
  onSelect,
  onRetry,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const controlId = useId();

  const closeDropdown = () => {
    setOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setOpen(false);
        setQuery("");
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const keyword = query.trim().toLowerCase();

  const filtered = keyword
    ? options.filter((option) => option.name.toLowerCase().includes(keyword))
    : options;

  const handleSelect = (item: RegionItem) => {
    onSelect(item);
    closeDropdown();
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Enter di kolom cari tidak boleh men-submit form Store.
    if (event.key !== "Enter") return;

    event.preventDefault();

    if (filtered.length > 0) handleSelect(filtered[0]);
  };

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor={controlId}
        className="mb-2 block text-sm font-medium text-foreground"
      >
        {label}
      </label>

      <button
        id={controlId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? closeDropdown() : setOpen(true))}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left text-sm text-foreground outline-none transition-all focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className={`truncate ${value ? "" : "text-muted-foreground"}`}>
          {value || placeholder}
        </span>
        {loading ? (
          <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <ChevronDown
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>

      {open && (
        <div className="absolute top-full right-0 left-0 z-20 mt-1 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={`Cari ${label.toLowerCase()}...`}
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          <ul role="listbox" aria-label={label} className="max-h-56 overflow-y-auto py-1">
            {loading && (
              <li className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                <LoaderCircle className="size-3.5 animate-spin" /> Memuat data...
              </li>
            )}

            {error && (
              <li className="flex items-center justify-between gap-2 px-3 py-3 text-xs text-danger">
                <span>Gagal memuat data wilayah.</span>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="font-semibold underline hover:no-underline"
                  >
                    Coba lagi
                  </button>
                )}
              </li>
            )}

            {!loading && !error && filtered.length === 0 && (
              <li className="px-3 py-3 text-xs text-muted-foreground">
                {options.length === 0 ? "Data tidak tersedia." : "Tidak ditemukan."}
              </li>
            )}

            {filtered.map((option) => {
              const selected = sameName(option.name, value);

              return (
                <li key={option.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handleSelect(option)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-muted ${selected ? "bg-primary-soft font-medium text-primary" : ""}`}
                  >
                    <span className="truncate">{option.name}</span>
                    {selected && <Check className="size-4 shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Provinsi → Kota/Kabupaten → Kecamatan → Kelurahan                 */
/* ------------------------------------------------------------------ */

export interface RegionValue {
  province: string;
  kota: string;
  kecamatan: string;
  kelurahan: string;
}

interface RegionFieldsProps {
  value: RegionValue;
  onChange: (patch: Partial<RegionValue>) => void;
}

export function RegionFields({ value, onChange }: RegionFieldsProps) {
  // ID wilayah dicari dari nama yang tersimpan, jadi mode Edit otomatis
  // memuat ulang rantai dropdown dari data Store yang sudah ada.
  const provinces = useRegionList("provinces.json");
  const provinceId = findId(provinces.items, value.province);

  const regencies = useRegionList(
    provinceId ? `regencies/${provinceId}.json` : null,
  );
  const regencyId = findId(regencies.items, value.kota);

  const districts = useRegionList(
    regencyId ? `districts/${regencyId}.json` : null,
  );
  const districtId = findId(districts.items, value.kecamatan);

  const villages = useRegionList(
    districtId ? `villages/${districtId}.json` : null,
  );

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SearchableSelect
          label="Provinsi"
          placeholder="Pilih provinsi"
          value={value.province}
          options={provinces.items}
          loading={provinces.loading}
          error={provinces.error}
          onRetry={provinces.retry}
          onSelect={(item) => {
            if (sameName(item.name, value.province)) return;

            onChange({
              province: item.name,
              kota: "",
              kecamatan: "",
              kelurahan: "",
            });
          }}
        />

        <SearchableSelect
          label="Kota / Kabupaten"
          placeholder={provinceId ? "Pilih kota / kabupaten" : "Pilih provinsi dulu"}
          value={value.kota}
          options={regencies.items}
          disabled={!provinceId}
          loading={regencies.loading}
          error={regencies.error}
          onRetry={regencies.retry}
          onSelect={(item) => {
            if (sameName(item.name, value.kota)) return;

            onChange({ kota: item.name, kecamatan: "", kelurahan: "" });
          }}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SearchableSelect
          label="Kecamatan"
          placeholder={regencyId ? "Pilih kecamatan" : "Pilih kota dulu"}
          value={value.kecamatan}
          options={districts.items}
          disabled={!regencyId}
          loading={districts.loading}
          error={districts.error}
          onRetry={districts.retry}
          onSelect={(item) => {
            if (sameName(item.name, value.kecamatan)) return;

            onChange({ kecamatan: item.name, kelurahan: "" });
          }}
        />

        <SearchableSelect
          label="Kelurahan"
          placeholder={districtId ? "Pilih kelurahan" : "Pilih kecamatan dulu"}
          value={value.kelurahan}
          options={villages.items}
          disabled={!districtId}
          loading={villages.loading}
          error={villages.error}
          onRetry={villages.retry}
          onSelect={(item) => onChange({ kelurahan: item.name })}
        />
      </div>
    </>
  );
}