/** Countdown: a block that drains with the seconds on top; the last five seconds turn red and beat. */
export default function TimerRing({ left, total, size = 72 }: { left: number; total: number; size?: number }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  const urgent = left <= 5;
  const face = 'num absolute inset-0 grid place-items-center font-semibold leading-none tracking-[-0.02em]';
  return (
    <div className="relative shrink-0 overflow-hidden rounded-ctl bg-surface-3 text-ink" style={{ width: size, height: size, fontSize: size * 0.38 }} role="timer" aria-label={`${left} seconds left`}>
      {urgent ? (
        <span key={left} className={`${face} bg-[#c8402a] text-white`}><span className="tick">{left}</span></span>
      ) : (
        <>
          <span className={face}>{left}</span>
          {/* The same number again on lime, cut to the time that is left, so it reads on both halves. */}
          <span aria-hidden className={`${face} bg-good-fill text-on-good`} style={{ clipPath: `inset(${(1 - frac) * 100}% 0 0 0)`, transition: 'clip-path 1s linear' }}>{left}</span>
        </>
      )}
    </div>
  );
}
