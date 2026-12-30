"use client";

import type { SupplierKind, SupplierTerm, SupplierTerms } from "@/lib/master-data";
import { emptyTerm, SUPPLIER_KINDS } from "@/lib/supplier-billing";

type TermKey = keyof SupplierTerm;

export const termFields = (kind: SupplierKind): { key: TermKey; label: string }[] => [
  { key: "discount", label: "Discount (%)" },
  ...(kind === "Ban"
    ? [{ key: "discountCase" as const, label: "Discount Case (%)" }]
    : [
        { key: "discTypeCash" as const, label: "Disc Type/Cash (%)" },
        { key: "sswDisc" as const, label: "SSW Disc (%)" },
      ]),
  { key: "tenorBulan", label: kind === "Ban" ? "Tenor Bayar" : "Tenor Bayar (Bulan)" },
];

/** Pilih jenis supplier (Ban / Velg / Non Velg) beserta diskon & tenornya. */
export function SupplierTermsFields({ value, onChange }: { value: SupplierTerms; onChange: (value: SupplierTerms) => void }) {
  return (
    <div className="space-y-2">
      {SUPPLIER_KINDS.map((kind) => {
        const term = value[kind];

        return (
          <div key={kind} className={`rounded-xl border p-3 transition-colors ${term ? "border-primary/30 bg-primary-soft/40" : "border-border bg-background/50"}`}>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={Boolean(term)}
                onChange={(event) => {
                  const next = { ...value };
                  if (event.target.checked) next[kind] = { ...emptyTerm };
                  else delete next[kind];
                  onChange(next);
                }}
              />
              Supplier {kind}
            </label>
            {term && (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {termFields(kind).map((field) => (
                  <label key={field.key} className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted-foreground">{field.label}</span>
                    {field.key === "tenorBulan" && kind === "Ban" ? (
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          className="field-input w-full"
                          placeholder="0"
                          value={term.tenorBulan || ""}
                          onChange={(event) => onChange({ ...value, [kind]: { ...term, tenorBulan: Math.max(0, Number(event.target.value) || 0) } })}
                        />
                        <select
                          className="field-select w-[96px]"
                          value={term.tenorUnit ?? "bulan"}
                          onChange={(event) => onChange({ ...value, [kind]: { ...term, tenorUnit: event.target.value === "minggu" ? "minggu" : "bulan" } })}
                        >
                          <option value="bulan">Bulan</option>
                          <option value="minggu">Minggu</option>
                        </select>
                      </div>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        max={field.key === "tenorBulan" ? undefined : 100}
                        step={field.key === "tenorBulan" ? 1 : "any"}
                        className="field-input w-full"
                        placeholder="0"
                        value={term[field.key] || ""}
                        onChange={(event) => onChange({ ...value, [kind]: { ...term, [field.key]: Math.max(0, Number(event.target.value) || 0) } })}
                      />
                    )}
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
