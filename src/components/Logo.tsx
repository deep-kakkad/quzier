export default function Logo({ className = '', mark = 26 }: { className?: string; mark?: number }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-semibold tracking-[-0.02em] ${className}`}>
      <svg viewBox="0 0 32 32" width={mark} height={mark} aria-hidden>
        <rect width="32" height="32" rx="10" className="fill-[#111] dark:fill-[#2c2e2a]" />
        <path d="M7 17h4.5l2.5-6 4.5 11 2.5-7 1.5 2H25" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" stroke="#c8f04b" />
      </svg>
      DeepMeter
    </span>
  );
}
