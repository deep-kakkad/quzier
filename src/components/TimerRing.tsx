/** Circular countdown; turns red for the last 5 seconds. */
export default function TimerRing({ left, total, size = 72 }: { left: number; total: number; size?: number }) {
  const r = 31;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? left / total : 0;
  const urgent = left <= 5;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="timer" aria-label={`${left} seconds left`}>
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="4" className="stroke-zinc-200 dark:stroke-zinc-800" />
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="4" strokeLinecap="round"
          className={urgent ? 'stroke-red-500' : 'stroke-zinc-900 dark:stroke-white'}
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} style={{ transition: 'stroke-dashoffset .25s linear' }} />
      </svg>
      <span className={`num absolute inset-0 grid place-items-center font-semibold ${urgent ? 'text-red-500' : ''}`} style={{ fontSize: size * 0.3 }}>
        {left}
      </span>
    </div>
  );
}
