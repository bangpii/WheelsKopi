"use client";

import { useEffect, useRef } from "react";

const TIME_ZONE = "Asia/Jakarta";
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const dateFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric",
});

/** Jam WIB realtime. Ditulis langsung ke DOM agar milidetik tidak me-render ulang React. */
export function LiveClock() {
  const timeRef = useRef<HTMLSpanElement>(null);
  const msRef = useRef<HTMLSpanElement>(null);
  const dateRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const now = new Date();
      if (timeRef.current) timeRef.current.textContent = timeFormat.format(now);
      if (msRef.current) msRef.current.textContent = `.${String(now.getMilliseconds()).padStart(3, "0")}`;
      if (dateRef.current) dateRef.current.textContent = dateFormat.format(now);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div role="timer" aria-label="Jam Waktu Indonesia Barat" className="inline-flex h-10 items-center gap-3 whitespace-nowrap rounded-xl border border-border bg-card px-3.5">
      <p ref={dateRef} className="text-xs font-medium text-muted-foreground">&nbsp;</p>
      <span aria-hidden="true" className="h-4 w-px bg-border" />
      <p className="flex items-baseline font-mono tabular-nums text-foreground">
        <span ref={timeRef} className="text-sm font-semibold">--:--:--</span>
        <span ref={msRef} className="w-[4ch] text-[11px] text-muted-foreground">.000</span>
        <span className="ml-1.5 text-[11px] font-semibold text-primary">WIB</span>
      </p>
    </div>
  );
}
