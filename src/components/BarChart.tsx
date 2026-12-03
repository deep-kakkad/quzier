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
    <div className={xl ? 'space-y-7' : 'space-y-4'}>
      {options.map((opt, i) => {
        const n = counts[i] ?? 0;
        const pct = total ? Math.round((100 * n) / total) : 0;
        const isCorrect = !!correct?.includes(i);
        const faded = correct !== undefined && !isCorrect;
        return (
          <div key={i} className={`transition-opacity duration-500 ${faded ? 'opacity-40' : ''}`}>
            <div className={`mb-2 flex items-end justify-between gap-6 ${xl ? 'text-[26px] lg:text-[30px]' : 'text-[15px]'}`}>
              <span className="flex min-w-0 items-center gap-3 font-medium">
                <span
                  className={`num grid shrink-0 place-items-center rounded-lg font-semibold text-white ${xl ? 'h-9 w-9 text-lg' : 'h-6 w-6 text-[11px]'}`}
                  style={{ background: optionColor(i) }}
                >
                  {letter(i)}
                </span>
                <span className="truncate">{opt || <em className="text-ink-3">Empty option</em>}</span>
                {isCorrect && (
                  <span className={`chip shrink-0 bg-good-soft text-good ${xl ? 'h-9 px-3.5 text-lg' : ''}`}>
                    <Check className={xl ? 'h-5 w-5' : 'h-3.5 w-3.5'} strokeWidth={2.5} /> Correct
                  </span>
                )}
              </span>
              <span className="num shrink-0 font-semibold">
                {pct}%<span className={`ml-2 font-normal text-ink-3 ${xl ? 'text-xl' : 'text-[13px]'}`}>{n}</span>
              </span>
            </div>
            <div className={`overflow-hidden rounded-md bg-surface-2 ${xl ? 'h-7' : 'h-2.5'}`}>
              <div
                className="bar-fill h-full rounded-md"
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
