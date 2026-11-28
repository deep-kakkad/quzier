export default function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-bold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#4f46e5" />
        <rect x="7" y="17" width="4" height="8" rx="1" fill="white" />
        <rect x="14" y="11" width="4" height="14" rx="1" fill="white" />
        <rect x="21" y="7" width="4" height="18" rx="1" fill="white" />
      </svg>
      ClassPulse
    </span>
  );
}
