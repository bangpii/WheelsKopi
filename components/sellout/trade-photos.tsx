"use client";

/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { X } from "lucide-react";

/** Thumbnail foto barang bekas; klik untuk memperbesar. */
export function TradePhotos({ photos, onRemove }: { photos: string[]; onRemove?: (index: number) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!photos.length) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((photo, index) => (
        <div key={index} className="relative">
          <button type="button" onClick={() => setOpen(photo)} aria-label={`Lihat foto ${index + 1}`}>
            <img src={photo} alt={`Foto barang bekas ${index + 1}`} className="size-14 rounded-lg border border-border object-cover" />
          </button>
          {onRemove && (
            <button type="button" onClick={() => onRemove(index)} aria-label={`Hapus foto ${index + 1}`} className="absolute -top-1.5 -right-1.5 rounded-full bg-red-600 p-0.5 text-white">
              <X className="size-3" />
            </button>
          )}
        </div>
      ))}
      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4" onMouseDown={(e) => { e.stopPropagation(); setOpen(null); }}>
          <img src={open} alt="Foto barang bekas" className="max-h-full max-w-full rounded-xl" />
          <button type="button" aria-label="Tutup foto" className="absolute top-4 right-4 rounded-full bg-white p-2 text-black">
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
