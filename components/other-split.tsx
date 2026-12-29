"use client";

export type OtherSplit = "Semua" | "Velg" | "Non Velg";

/** Hanya berlaku saat kategori yang dipilih Others. */
export function matchSplit(split: OtherSplit, category: string, sub: string | undefined): boolean {
  if (category !== "Others" || split === "Semua") return true;
  return ((sub ?? "").trim().toLowerCase() === "velg") === (split === "Velg");
}

export function OtherSplitChips({ category, value, onChange }: { category: string; value: OtherSplit; onChange: (value: OtherSplit) => void }) {
  if (category !== "Others") return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Velg atau Non Velg">
      {(["Semua", "Velg", "Non Velg"] as const).map((name) => (
        <button key={name} type="button" aria-pressed={value === name} onClick={() => onChange(name)}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold ${value === name ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/60"}`}>
          {name}
        </button>
      ))}
    </div>
  );
}
