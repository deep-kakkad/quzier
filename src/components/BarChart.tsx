import { Check } from 'lucide-react';
import { OPTION_COLORS, letter } from '../lib/colors';

interface Props {
  options: string[];
  counts: number[];
  correct?: number;
  size?: 'md' | 'xl';
}

/** Horizontal bars with count and percentage. The correct answer (quiz) is marked; others recede. */
export default function BarChart({ options, counts, correct, size = 'md' }: Props) {
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  const xl = size === 'xl';
  return (
    <div className={xl ? 'space-y-6' : 'space-y-3'}>
      {options.map((opt, i) => {
        const n = counts[i] ?? 0;
        const pct = total ? Math.round((100 * n) / total) : 0;
        const isCorrect = correct === i;
        const faded = correct !== undefined && !isCorrect;
        return (
          <div key={i} className={`transition-opacity duration-500 ${faded ? 'opacity-35' : ''}`}>
            <div className={`mb-1.5 flex items-end justify-between gap-6 ${xl ? 'text-2xl lg:text-[1.75rem]' : 'text-sm'}`}>
              <span className="flex min-w-0 items-center gap-2.5 font-medium">
                <span
                  className={`num grid shrink-0 place-items-center rounded-md font-semibold text-white ${xl ? 'h-8 w-8 text-base' : 'h-5 w-5 text-[10px]'}`}
                  style={{ background: OPTION_COLORS[i % OPTION_COLORS.length] }}
                >
                  {letter(i)}
                </span>
                <span className="truncate">{opt || <em className="text-zinc-400">Empty option</em>}</span>
                {isCorrect && (
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 font-medium text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900 ${xl ? 'px-3 py-0.5 text-base' : 'px-2 text-[11px]'}`}>
                    <Check className={xl ? 'h-4 w-4' : 'h-3 w-3'} strokeWidth={2.5} /> Correct
                  </span>
                )}
              </span>
              <span className="num shrink-0 text-zinc-500">
                <span className="font-semibold text-zinc-900 dark:text-white">{pct}%</span>
                <span className={xl ? 'ml-3 text-lg' : 'ml-2 text-xs'}>{n}</span>
              </span>
            </div>
            <div className={`overflow-hidden rounded-sm bg-zinc-100 dark:bg-zinc-800/80 ${xl ? 'h-6' : 'h-2'}`}>
              <div
                className="h-full rounded-sm transition-[width] duration-700 ease-out"
                style={{ width: `${(100 * n) / max}%`, background: OPTION_COLORS[i % OPTION_COLORS.length] }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
