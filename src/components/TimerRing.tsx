/** A clock-like countdown: a ring that drains, a sweeping hand, twelve ticks; the last five seconds beat. */
export default function TimerRing({ left, total, size = 72 }: { left: number; total: number; size?: number }) {
  const r = 31;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? left / total : 0;
  const urgent = left <= 5;
  const angle = 360 * (1 - frac);
  return (
    <div key={urgent ? left : 'calm'} className={`relative shrink-0 ${urgent ? 'tick' : ''}`} style={{ width: size, height: size }} role="timer" aria-label={`${left} seconds left`}>
      <svg viewBox="0 0 72 72" className="h-full w-full">
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="4" className="stroke-surface-3" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1="36" y1="4" x2="36" y2={i % 3 === 0 ? 8.5 : 6.5} strokeWidth={i % 3 === 0 ? 1.6 : 1} className="stroke-ink-3" transform={`rotate(${i * 30} 36 36)`} />
        ))}
        <circle cx="36" cy="36" r={r} fill="none" strokeWidth="4" strokeLinecap="round" transform="rotate(-90 36 36)"
          className={urgent ? 'stroke-bad' : 'stroke-ink'}
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} style={{ transition: 'stroke-dashoffset .25s linear' }} />
        <line x1="36" y1="36" x2="36" y2="10" strokeWidth="2" strokeLinecap="round" className={urgent ? 'stroke-bad' : 'stroke-ink'}
          transform={`rotate(${angle} 36 36)`} style={{ transition: 'transform .25s linear', transformOrigin: '36px 36px' }} />
        <circle cx="36" cy="36" r="2.6" className={urgent ? 'fill-bad' : 'fill-ink'} />
      </svg>
      <span className={`num absolute inset-x-0 bottom-[14%] text-center font-semibold leading-none ${urgent ? 'text-bad' : ''}`} style={{ fontSize: size * 0.22 }}>
        {left}
      </span>
    </div>
  );
}
