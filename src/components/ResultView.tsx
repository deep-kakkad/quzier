import BarChart from './BarChart';
import DotsChart from './DotsChart';
import { OPTION_COLORS } from '../lib/colors';
import { isQuiz, type Slide, type SlideResult } from '../../shared/types';

interface Props {
  slide: Slide;
  result: SlideResult;
  size?: 'md' | 'xl';
  /** Teacher controls to hide/show a typed answer (projector only). */
  onToggleText?: (key: string, hide: boolean) => void;
}

export default function ResultView({ slide, result, size = 'md', onToggleText }: Props) {
  const xl = size === 'xl';
  if (result.kind === 'choice') {
    const correct = isQuiz(slide.type) ? slide.correct : undefined;
    return slide.chart === 'dots' ? (
      <DotsChart options={slide.options} counts={result.counts} correct={correct} size={size} />
    ) : (
      <BarChart options={slide.options} counts={result.counts} correct={correct} size={size} />
    );
  }

  if (result.kind === 'scale') {
    const [lo, hi] = slide.scaleLabels ?? ['', ''];
    return (
      <div className={xl ? 'space-y-7' : 'space-y-4'}>
        {slide.options.map((statement, i) => {
          const avg = result.averages[i];
          const dist = result.dist[i] ?? [];
          const peak = Math.max(1, ...dist);
          return (
            <div key={i}>
              <div className={`mb-2 flex items-baseline justify-between gap-4 ${xl ? 'text-2xl lg:text-3xl' : 'text-sm'}`}>
                <span className="font-medium">{statement}</span>
                <span className="shrink-0 num font-semibold">
                  {avg ?? '–'} <span className={`font-normal text-zinc-500 ${xl ? 'text-lg' : 'text-xs'}`}>/ {result.max}</span>
                </span>
              </div>
              <div className={`relative rounded-sm bg-zinc-100 dark:bg-zinc-800 ${xl ? 'h-3' : 'h-1.5'}`}>
                {avg != null && (
                  <div className="absolute inset-y-0 left-0 rounded-sm bg-zinc-900 dark:bg-white transition-[width] duration-700" style={{ width: `${((avg - 1) / (result.max - 1)) * 100}%` }} />
                )}
              </div>
              <div className={`mt-2 flex items-end gap-1 ${xl ? 'h-12' : 'h-6'}`} aria-label="Distribution of ratings">
                {dist.map((n, k) => (
                  <div key={k} className="flex h-full flex-1 flex-col items-center justify-end">
                    <div className="w-full rounded-[2px] bg-zinc-300 dark:bg-zinc-700" style={{ height: `${(n / peak) * 100}%`, minHeight: n ? 3 : 0 }} title={`${k + 1}: ${n}`} />
                  </div>
                ))}
              </div>
              <div className={`mt-1 flex justify-between text-zinc-500 ${xl ? 'text-base' : 'text-[11px]'}`}>
                <span>1 {lo && `· ${lo}`}</span>
                <span>{hi && `${hi} · `}{result.max}</span>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (result.kind === 'rank') {
    const n = slide.options.length;
    return (
      <ol className={xl ? 'space-y-4' : 'space-y-2'}>
        {result.order.map((item, pos) => {
          const avg = result.avgRank[item];
          const strength = avg == null ? 0 : (n - avg + 1) / n; // 1st place = full bar
          return (
            <li key={item} className="flex items-center gap-4">
              <span className={`num w-8 text-right font-semibold text-zinc-400 ${xl ? 'text-3xl' : 'text-sm'}`}>{pos + 1}</span>
              <div className={`relative flex-1 overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 ${xl ? 'h-16' : 'h-9'}`}>
                <div className="absolute inset-y-0 left-0 transition-[width] duration-700" style={{ width: `${strength * 100}%`, background: `${OPTION_COLORS[item % 8]}26` }} />
                <div className={`relative flex h-full items-center justify-between px-4 font-medium ${xl ? 'text-2xl' : 'text-sm'}`}>
                  <span>{slide.options[item]}</span>
                  <span className={`num font-normal text-zinc-500 ${xl ? 'text-lg' : 'text-xs'}`}>avg. rank {avg ?? '–'}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    );
  }

  // Typed answers
  const pct = result.total ? Math.round((100 * result.correctCount) / result.total) : 0;
  const shown = onToggleText ? result.groups : result.groups.filter((g) => !g.hidden);
  return (
    <div>
      <div className={`mb-5 flex flex-wrap items-baseline gap-x-6 gap-y-1 ${xl ? 'text-2xl' : 'text-sm'}`}>
        <span>
          Answer: <b className="text-emerald-600">{(slide.accepted ?? []).filter(Boolean).join(' / ')}</b>
        </span>
        <span className="text-zinc-500">
          <b className="num font-semibold text-zinc-900 dark:text-white">{pct}%</b> correct ({result.correctCount} of {result.total})
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {shown.slice(0, 30).map((g) => (
          <span
            key={g.key}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1 font-medium ${xl ? 'text-xl' : 'text-sm'} ${
              g.hidden
                ? 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800'
                : g.correct
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-900'
                  : 'bg-white text-zinc-700 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800'
            }`}
          >
            {g.hidden ? <span className="italic">hidden</span> : g.text}
            {g.count > 1 && <span className="num rounded bg-black/5 px-1.5 text-[0.8em] dark:bg-white/10">{g.count}</span>}
            {onToggleText && !g.correct && (
              <button
                onClick={() => onToggleText(g.key, !g.hidden)}
                className="rounded-full px-1 text-[0.75em] font-medium text-zinc-400 hover:text-red-600"
                aria-label={g.hidden ? `Show hidden answer “${g.text}”` : `Hide “${g.text}”`}
                title={g.hidden ? 'Show' : 'Hide'}
              >
                {g.hidden ? 'show' : '✕'}
              </button>
            )}
          </span>
        ))}
        {result.groups.length === 0 && <span className="text-zinc-500">No answers.</span>}
      </div>
    </div>
  );
}
