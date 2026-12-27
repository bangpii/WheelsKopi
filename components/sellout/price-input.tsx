"use client";

import { Minus, Plus } from "lucide-react";

const STEP = 10_000;

const stepClass = "shrink-0 px-2 text-muted-foreground hover:bg-muted hover:text-primary";

/** Harga bisa diketik langsung (pemisah ribuan otomatis) atau dinaik-turunkan. */
export function PriceInput({ value, onChange, label = "Harga", stepper = true }: {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  stepper?: boolean;
}) {
  return (
    <div className="flex items-stretch overflow-hidden rounded-xl border border-border bg-background/70 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring/30">
      {stepper && (
        <button type="button" className={stepClass} onClick={() => onChange(Math.max(0, value - STEP))} aria-label="Turunkan harga">
          <Minus className="size-3.5" />
        </button>
      )}
      <input
        inputMode="numeric"
        value={value.toLocaleString("id-ID")}
        onChange={(event) => onChange(Number(event.target.value.replace(/\D/g, "")))}
        onFocus={(event) => event.target.select()}
        // Enter di sini tidak boleh langsung menyimpan form.
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
        className="w-full min-w-0 bg-transparent py-2.5 text-center text-sm tabular-nums outline-none"
        placeholder={label}
        aria-label={label}
      />
      {stepper && (
        <button type="button" className={stepClass} onClick={() => onChange(value + STEP)} aria-label="Naikkan harga">
          <Plus className="size-3.5" />
        </button>
      )}
    </div>
  );
}
