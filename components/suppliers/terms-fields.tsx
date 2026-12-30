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
          <div key={kind} className={`rounded-2xl border p-4 transition-colors ${term ? "border-primary/30 bg-primary-soft/40" : "border-border bg-background/50"}`}>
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
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {termFields(kind).map((field) => {
                  const isTenor = field.key === "tenorBulan";
                  return (
                    <label key={field.key} className="block space-y-1.5">
                      <span className="block text-xs font-medium text-muted-foreground">{field.label.replace(" (%)", "")}</span>
                      <span className="flex items-center gap-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={isTenor ? undefined : 100}
                          step={isTenor ? 1 : "any"}
                          className="field-input h-11 w-full min-w-0 text-base font-semibold tabular-nums"
                          placeholder="0"
                          value={term[field.key] || ""}
                          onChange={(event) => onChange({ ...value, [kind]: { ...term, [field.key]: Math.max(0, Number(event.target.value) || 0) } })}
                        />
                        {isTenor && kind === "Ban" ? (
                          <select
                            aria-label="Satuan tenor"
                            className="field-select h-11 w-32 shrink-0"
                            value={term.tenorUnit ?? "bulan"}
                            onChange={(event) => onChange({ ...value, [kind]: { ...term, tenorUnit: event.target.value === "minggu" ? "minggu" : "bulan" } })}
                          >
                            <option value="bulan">Bulan</option>
                            <option value="minggu">Minggu</option>
                          </select>
                        ) : (
                          <span className="w-12 shrink-0 text-sm text-muted-foreground">{isTenor ? "bulan" : "%"}</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
