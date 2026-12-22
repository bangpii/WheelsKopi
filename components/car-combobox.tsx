"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadCarOptions, searchCarOptions } from "@/lib/car-catalog";

interface CarComboboxProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
}

/**
 * Kolom pilih mobil: Merek + Model dalam satu daftar, bisa diketik untuk
 * mencari. Ketikan bebas tetap diterima bila mobilnya tidak ada di daftar.
 */
export function CarCombobox({
  value,
  onChange,
  placeholder = "Ketik untuk mencari, mis. Toyota Avanza",
  required,
  className,
}: CarComboboxProps) {
  const [options, setOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;

    void loadCarOptions().then((rows) => {
      if (cancelled) return;
      setOptions(rows);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const results = useMemo(
    () => searchCarOptions(options, value, 60),
    [options, value],
  );

  useEffect(() => {
    if (active < 0 || !listRef.current) return;

    const node = listRef.current.children[active];

    if (node instanceof HTMLElement) node.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (option: string) => {
    onChange(option);
    setOpen(false);
    setActive(-1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && active >= 0 && results[active]) {
      event.preventDefault();
      choose(results[active]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <input
        required={required}
        value={value}
        autoComplete="off"
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={className}
      />
      {open && (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          {results.map((option, index) => (
            <li
              key={option}
              role="option"
              aria-selected={index === active}
              // mouseDown + preventDefault: pilihan terambil sebelum input kehilangan fokus.
              onMouseDown={(event) => {
                event.preventDefault();
                choose(option);
              }}
              onMouseEnter={() => setActive(index)}
              className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${
                index === active ? "bg-primary-soft text-primary" : "hover:bg-muted/60"
              }`}
            >
              {option}
            </li>
          ))}
          {results.length === 0 && (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              {loading
                ? "Memuat katalog mobil..."
                : "Tidak ada di katalog, akan disimpan sesuai ketikan Anda."}
            </li>
          )}
          {results.length > 0 && loading && (
            <li className="px-3 py-2 text-[11px] text-muted-foreground">
              Katalog global masih dimuat...
            </li>
          )}
        </ul>
      )}
    </div>
  );
}