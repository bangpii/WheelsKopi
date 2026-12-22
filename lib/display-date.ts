// Tanggal disimpan sebagai teks tampilan ("22 Des 2026" atau "22/12/2026").
// `new Date()` tidak mengenali format Indonesia (Mei/Agu/Okt/Des gagal, dan
// "5/12/2026" terbaca 12 Mei), jadi semua pembacaan tanggal lewat fungsi ini.

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7,
  agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12,
};

const pad = (value: number) => String(value).padStart(2, "0");

/** Mengubah teks tanggal menjadi YYYY-MM-DD (nilai input date). Kosong bila tidak valid. */
export function parseDisplayDate(value: string | undefined | null): string {
  const text = (value ?? "").trim();

  if (!text || text === "-") return "";

  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) return `${slash[3]}-${pad(Number(slash[2]))}-${pad(Number(slash[1]))}`;

  const named = text.match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (month) return `${named[3]}-${pad(month)}-${pad(Number(named[1]))}`;
  }

  return "";
}
