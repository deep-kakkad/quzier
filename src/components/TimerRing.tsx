/** Countdown: a ring that drains clockwise with the seconds in the middle; the last five seconds turn red and beat. */
export default function TimerRing({ left, total, size = 72 }: { left: number; total: number; size?: number }) {
  const r = 32;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  const urgent = left <= 5;
  return (
    <div key={urgent ? left : 'calm'} className={`relative shrink-0 ${urgent ? 'tick' : ''}`} style={{ width: size, height: size }} role="timer" aria-label={`${left} seconds left`}>
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="5" className="stroke-surface-3" />
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="5" strokeLinecap="round"
          className={urgent ? 'stroke-bad' : 'stroke-ink'}
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} style={{ transition: 'stroke-dashoffset 1s linear' }} />
      </svg>
      <span className={`num absolute inset-0 grid place-items-center font-semibold leading-none tracking-[-0.02em] ${urgent ? 'text-bad' : ''}`} style={{ fontSize: size * 0.36 }}>
        {left}
      </span>
    </div>
  );
}
