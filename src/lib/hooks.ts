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
