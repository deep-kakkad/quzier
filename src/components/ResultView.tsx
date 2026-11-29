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
                <span className="shrink-0 font-bold tabular-nums">
                  {avg ?? '–'} <span className={`font-normal text-slate-500 ${xl ? 'text-lg' : 'text-xs'}`}>/ {result.max}</span>
                </span>
              </div>
              <div className={`relative rounded-full bg-slate-100 dark:bg-slate-800 ${xl ? 'h-4' : 'h-2'}`}>
                {avg != null && (
                  <div className="absolute inset-y-0 left-0 rounded-full bg-brand-500 transition-[width] duration-700" style={{ width: `${((avg - 1) / (result.max - 1)) * 100}%` }} />
                )}
              </div>
              <div className={`mt-2 flex items-end gap-1 ${xl ? 'h-12' : 'h-6'}`} aria-label="Distribution of ratings">
                {dist.map((n, k) => (
                  <div key={k} className="flex h-full flex-1 flex-col items-center justify-end">
                    <div className="w-full rounded-sm bg-brand-500/30" style={{ height: `${(n / peak) * 100}%`, minHeight: n ? 3 : 0 }} title={`${k + 1}: ${n}`} />
                  </div>
                ))}
              </div>
              <div className={`mt-1 flex justify-between text-slate-500 ${xl ? 'text-base' : 'text-[11px]'}`}>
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
              <span className={`w-8 text-right font-bold text-slate-400 tabular-nums ${xl ? 'text-3xl' : 'text-sm'}`}>{pos + 1}</span>
              <div className={`relative flex-1 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800 ${xl ? 'h-16' : 'h-9'}`}>
                <div className="absolute inset-y-0 left-0 transition-[width] duration-700" style={{ width: `${strength * 100}%`, background: `${OPTION_COLORS[item % 8]}33` }} />
                <div className={`relative flex h-full items-center justify-between px-4 font-semibold ${xl ? 'text-2xl' : 'text-sm'}`}>
                  <span>{slide.options[item]}</span>
                  <span className={`font-normal text-slate-500 tabular-nums ${xl ? 'text-lg' : 'text-xs'}`}>avg. rank {avg ?? '–'}</span>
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
        <span className="text-slate-500">
          <b className="text-slate-900 dark:text-white">{pct}%</b> correct ({result.correctCount} of {result.total})
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {shown.slice(0, 30).map((g) => (
          <span
            key={g.key}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-semibold ${xl ? 'text-xl' : 'text-sm'} ${
              g.hidden
                ? 'bg-slate-100 text-slate-400 dark:bg-slate-800'
                : g.correct
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {g.hidden ? <span className="italic">hidden</span> : g.text}
            {g.count > 1 && <span className="rounded-full bg-black/10 px-2 text-[0.8em] tabular-nums dark:bg-white/10">{g.count}</span>}
            {onToggleText && !g.correct && (
              <button
                onClick={() => onToggleText(g.key, !g.hidden)}
                className="rounded-full px-1 text-[0.75em] font-medium text-slate-400 hover:text-red-600"
                aria-label={g.hidden ? `Show hidden answer “${g.text}”` : `Hide “${g.text}”`}
                title={g.hidden ? 'Show' : 'Hide'}
              >
                {g.hidden ? 'show' : '✕'}
              </button>
            )}
          </span>
        ))}
        {result.groups.length === 0 && <span className="text-slate-500">No answers.</span>}
      </div>
    </div>
  );
}
