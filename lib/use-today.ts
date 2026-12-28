"use client";

import { useEffect, useState } from "react";

// en-CA menghasilkan format YYYY-MM-DD.
const todayWib = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

/** Tanggal hari ini (WIB). Otomatis berganti saat lewat tengah malam. */
export function useToday(): string {
  const [today, setToday] = useState(todayWib);

  useEffect(() => {
    const timer = setInterval(() => setToday(todayWib()), 1000);
    return () => clearInterval(timer);
  }, []);

  return today;
}
