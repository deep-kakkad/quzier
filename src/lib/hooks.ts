import { useEffect, useRef, useState } from 'react';

/**
 * Seconds left until `endsAt` (server clock). `serverNow` is the server's clock
 * when the view was sent, so phones with a wrong clock still count down correctly.
 */
export function useCountdown(endsAt: number | null, serverNow: number): number | null {
  const offset = useRef(0);
  useEffect(() => {
    offset.current = serverNow - Date.now();
  }, [serverNow]);
  const calc = () => (endsAt ? Math.max(0, Math.ceil((endsAt - (Date.now() + offset.current)) / 1000)) : null);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!endsAt) return;
    const t = setInterval(() => setLeft(calc()), 200);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, serverNow]);
  return left;
}

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(iso).toLocaleDateString();
}

/** Animates a number from `from` to `to` once `start` is true (ease-out). */
export function useCountUp(from: number, to: number, start = true, durationMs = 900, delayMs = 0): number {
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (!start) {
      setValue(from);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delayMs;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / durationMs));
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(from + (to - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Browsers pause animation frames in background tabs; always land on the final value anyway.
    const settle = setTimeout(() => setValue(to), delayMs + durationMs + 50);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(settle);
    };
  }, [from, to, start, durationMs, delayMs]);
  return value;
}

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
