export default function Logo({ className = '', mark = 28 }: { className?: string; mark?: number }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" width={mark} height={mark} aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-zinc-900 dark:fill-white" />
        <path d="M6 17h5l2.5-6 4.5 12 3-8 1.5 2H26" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="stroke-white dark:stroke-zinc-900" />
      </svg>
      ClassPulse
    </span>
  );
}
