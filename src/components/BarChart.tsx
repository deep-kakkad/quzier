import { Check } from 'lucide-react';
import { optionColor, letter } from '../lib/colors';

interface Props {
  options: string[];
  counts: number[];
  correct?: number[];
  size?: 'md' | 'xl';
}

/** Horizontal bars with share and count. Correct answers (quiz) are marked; the others recede. */
export default function BarChart({ options, counts, correct, size = 'md' }: Props) {
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  const xl = size === 'xl';
  return (
    <div className={xl ? 'space-y-[clamp(12px,2.6vh,30px)]' : 'space-y-4'}>
      {options.map((opt, i) => {
        const n = counts[i] ?? 0;
        const pct = total ? Math.round((100 * n) / total) : 0;
        const isCorrect = !!correct?.includes(i);
        const faded = correct !== undefined && !isCorrect;
        return (
          <div key={i} className={`transition-opacity duration-500 ${faded ? 'opacity-40' : ''}`}>
            <div className={`mb-1.5 flex items-end justify-between gap-3 sm:gap-6 ${xl ? 'text-[20px] sm:text-[26px] lg:text-[30px]' : 'text-[15px]'}`}>
              <span className="flex min-w-0 items-center gap-3 font-medium">
                <span
                  className={`num grid shrink-0 place-items-center rounded-lg font-semibold text-on-opt ${xl ? 'h-9 w-9 text-lg' : 'h-6 w-6 text-[11px]'}`}
                  style={{ background: optionColor(i) }}
                >
                  {letter(i)}
                </span>
                <span className="truncate">{opt || <em className="text-ink-3">Empty option</em>}</span>
                {isCorrect && (
                  <span className={`chip shrink-0 bg-good-fill text-on-good ${xl ? 'h-9 px-3.5 text-lg max-sm:h-7 max-sm:px-1.5' : ''}`}>
                    <Check className={xl ? 'h-5 w-5' : 'h-3.5 w-3.5'} strokeWidth={2.5} /> <span className={xl ? 'max-sm:sr-only' : ''}>Correct</span>
                  </span>
                )}
              </span>
              <span className={`figure shrink-0 ${xl ? 'text-[28px] sm:text-[clamp(32px,5vh,48px)]' : 'text-[24px]'}`}>
                {pct}%<span className={`ml-2 font-medium tracking-normal text-ink-2 ${xl ? 'text-[15px] sm:text-xl' : 'text-[14px]'}`}>{n} {n === 1 ? 'vote' : 'votes'}</span>
              </span>
            </div>
            <div className={`overflow-hidden rounded-full bg-ink/[0.06] ${xl ? 'h-[clamp(18px,3.2vh,34px)]' : 'h-3'}`}>
              <div
                className="bar-fill h-full rounded-full"
                data-winner={n === max && n > 0 ? '' : undefined}
                style={{ '--w': `${(100 * n) / max}%`, animationDelay: `${i * 90}ms`, background: optionColor(i), color: optionColor(i) } as React.CSSProperties}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
