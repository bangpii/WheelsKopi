"use client";

import Image from "next/image";
import { useEffect, useState, useSyncExternalStore } from "react";

const SLIDES = [
  "/pelanggan/hero.jpg",
  "/pelanggan/lifestyle-1.jpg",
  "/pelanggan/lifestyle-2.jpg",
  "/pelanggan/lifestyle-3.jpg",
];

const AUTOPLAY_MS = 5200;
const SLIDE_MS = 1200;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(callback: () => void) {
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getReducedMotionSnapshot() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot() {
  return false;
}

export function HeroSlideshow() {
  const [index, setIndex] = useState(0);
  const [instant, setInstant] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );

  useEffect(() => {
    if (reducedMotion) {
      return;
    }

    const timer = window.setInterval(() => {
      setIndex((current) => (current >= SLIDES.length ? SLIDES.length : current + 1));
    }, AUTOPLAY_MS);

    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  useEffect(() => {
    if (index !== SLIDES.length) {
      return;
    }

    const timer = window.setTimeout(() => {
      setInstant(true);
      setIndex(0);
    }, SLIDE_MS + 80);

    return () => window.clearTimeout(timer);
  }, [index]);

  useEffect(() => {
    if (!instant) {
      return;
    }

    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setInstant(false));
    });

    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [instant]);

  const active = index % SLIDES.length;
  const visibleIndex = reducedMotion ? 0 : index;

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden>
      <div
        className={`flex h-full ${
          instant || reducedMotion
            ? ""
            : "transition-transform duration-[1200ms] ease-[cubic-bezier(0.76,0,0.24,1)]"
        }`}
        style={{ transform: `translate3d(-${visibleIndex * 100}%, 0, 0)` }}
      >
        {SLIDES.map((src, slideIndex) => (
          <div key={src} className="relative h-full w-full shrink-0">
            <Image
              src={src}
              alt=""
              fill
              priority={slideIndex === 0}
              loading={slideIndex === 0 ? undefined : "eager"}
              sizes="100vw"
              className="object-cover object-center"
            />
          </div>
        ))}
        <div className="relative h-full w-full shrink-0">
          <Image
            src={SLIDES[0]}
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-center"
          />
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-6 z-20 flex items-center justify-center gap-1.5">
        {SLIDES.map((src, slideIndex) => (
          <span
            key={src}
            className={`h-1.5 rounded-full transition-all duration-500 ${
              slideIndex === active ? "w-6 bg-[var(--brand-bright)]" : "w-1.5 bg-white/40"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
