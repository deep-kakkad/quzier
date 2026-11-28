import { OPTION_COLORS, letter } from '../lib/colors';

interface Props {
  options: string[];
  counts: number[];
  correct?: number;
  size?: 'md' | 'xl';
}

/** Horizontal bars with count and percentage. The correct answer (quiz) is marked; others fade. */
export default function BarChart({ options, counts, correct, size = 'md' }: Props) {
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  const xl = size === 'xl';
  return (
    <div className={xl ? 'space-y-4' : 'space-y-2.5'}>
      {options.map((opt, i) => {
        const n = counts[i] ?? 0;
        const pct = total ? Math.round((100 * n) / total) : 0;
        const isCorrect = correct === i;
        const faded = correct !== undefined && !isCorrect;
        return (
          <div key={i} className={`transition-opacity ${faded ? 'opacity-45' : ''}`}>
            <div className={`mb-1 flex items-baseline justify-between gap-4 ${xl ? 'text-2xl lg:text-3xl' : 'text-sm'}`}>
              <span className="flex min-w-0 items-center gap-2 font-medium">
                <span
                  className={`grid shrink-0 place-items-center rounded-md font-bold text-white ${xl ? 'h-9 w-9 text-lg' : 'h-5 w-5 text-[11px]'}`}
                  style={{ background: OPTION_COLORS[i % OPTION_COLORS.length] }}
                >
                  {letter(i)}
                </span>
                <span className="truncate">{opt || <em className="text-slate-400">Empty option</em>}</span>
                {isCorrect && (
                  <span className={`shrink-0 rounded-full bg-emerald-100 px-2 font-semibold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300 ${xl ? 'text-base py-0.5' : 'text-[11px]'}`}>
                    ✓ Correct
                  </span>
                )}
              </span>
              <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                <b className="text-slate-900 dark:text-white">{n}</b> · {pct}%
              </span>
            </div>
            <div className={`overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 ${xl ? 'h-8' : 'h-3'}`}>
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-out"
                style={{ width: `${(100 * n) / max}%`, background: OPTION_COLORS[i % OPTION_COLORS.length] }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
