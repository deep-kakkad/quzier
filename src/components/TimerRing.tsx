/** Circular countdown. */
export default function TimerRing({ left, total, size = 72 }: { left: number; total: number; size?: number }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? left / total : 0;
  const urgent = left <= 5;
  return (
    <div className="relative" style={{ width: size, height: size }} role="timer" aria-label={`${left} seconds left`}>
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="6" className="stroke-slate-200 dark:stroke-slate-800" />
        <circle
          cx="36" cy="36" r={r} fill="none" strokeWidth="6" strokeLinecap="round"
          stroke={urgent ? '#ef4444' : '#4f46e5'}
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke-dashoffset .25s linear' }}
        />
      </svg>
      <span className={`absolute inset-0 grid place-items-center font-bold tabular-nums ${urgent ? 'text-red-500' : ''}`} style={{ fontSize: size * 0.32 }}>
        {left}
      </span>
    </div>
  );
}
