import { EyeOff, RotateCcw } from 'lucide-react';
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
      <div className={xl ? 'space-y-8' : 'space-y-5'}>
        {slide.options.map((statement, i) => {
          const avg = result.averages[i];
          const dist = result.dist[i] ?? [];
          const peak = Math.max(1, ...dist);
          return (
            <div key={i} style={{ animation: `fade-up .5s ${i * 60}ms var(--ease-out-quint) both` }}>
              <div className={`mb-2.5 flex items-end justify-between gap-4 ${xl ? 'text-[26px] lg:text-[30px]' : 'text-[15px]'}`}>
                <span className="font-medium">{statement}</span>
                <span className="num shrink-0 font-semibold">
                  {avg ?? '–'}<span className={`font-normal text-ink-3 ${xl ? 'text-xl' : 'text-[13px]'}`}> / {result.max}</span>
                </span>
              </div>
              <div className={`relative rounded-md bg-surface-2 ${xl ? 'h-4' : 'h-2'}`}>
                {avg != null && (
                  <div className="absolute inset-y-0 left-0 rounded-md bg-ink transition-[width] duration-700 ease-[var(--ease-out-quint)]" style={{ width: `${((avg - 1) / (result.max - 1)) * 100}%` }} />
                )}
              </div>
              <div className={`mt-2 flex items-end gap-1 ${xl ? 'h-12' : 'h-6'}`} aria-label="Distribution of ratings">
                {dist.map((n, k) => (
                  <div key={k} className="flex h-full flex-1 flex-col justify-end">
                    <div className="w-full rounded-[3px] bg-surface-3" style={{ height: `${(n / peak) * 100}%`, minHeight: n ? 3 : 0 }} title={`${k + 1}: ${n}`} />
                  </div>
                ))}
              </div>
              <div className={`mt-1.5 flex justify-between text-ink-3 ${xl ? 'text-base' : 'text-[11px]'}`}>
                <span className="num">1{lo && ` · ${lo}`}</span>
                <span className="num">{hi && `${hi} · `}{result.max}</span>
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
      <ol className={xl ? 'space-y-3' : 'space-y-2'}>
        {result.order.map((item, pos) => {
          const avg = result.avgRank[item];
          const strength = avg == null ? 0 : (n - avg + 1) / n;
          return (
            <li key={item} className="flex items-center gap-4" style={{ animation: `slideIn .4s ${pos * 70}ms var(--ease-out-quint) both` }}>
              <span className={`num w-8 text-right font-semibold text-ink-3 ${xl ? 'text-[30px]' : 'text-[14px]'}`}>{pos + 1}</span>
              <div className={`relative flex-1 overflow-hidden rounded-xl bg-surface shadow-card ${xl ? 'h-16' : 'h-10'}`}>
                <div className="absolute inset-y-0 left-0 transition-[width] duration-700 ease-[var(--ease-out-quint)]" style={{ width: `${strength * 100}%`, background: `${OPTION_COLORS[item % 8]}22` }} />
                <div className={`relative flex h-full items-center justify-between px-5 font-medium ${xl ? 'text-[26px]' : 'text-[14px]'}`}>
                  <span>{slide.options[item]}</span>
                  <span className={`num font-normal text-ink-2 ${xl ? 'text-lg' : 'text-[12px]'}`}>avg. rank {avg ?? '–'}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    );
  }

  const pct = result.total ? Math.round((100 * result.correctCount) / result.total) : 0;
  const shown = onToggleText ? result.groups : result.groups.filter((g) => !g.hidden);
  return (
    <div>
      <div className={`mb-6 flex flex-wrap items-baseline gap-x-8 gap-y-1 ${xl ? 'text-[24px]' : 'text-[14px]'}`}>
        <span className="text-ink-2">
          Answer <span className="font-semibold text-good">{(slide.accepted ?? []).filter(Boolean).join(' / ')}</span>
        </span>
        <span className="text-ink-2">
          <span className="num font-semibold text-ink">{pct}%</span> correct · <span className="num">{result.correctCount} of {result.total}</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {shown.slice(0, 30).map((g, i) => (
          <span
            key={g.key}
            style={{ animation: `pop .3s ${i * 40}ms var(--ease-out-quint) both` }}
            className={`inline-flex items-center gap-2.5 rounded-xl font-medium ${xl ? 'px-4 py-2 text-[22px]' : 'px-3 py-1.5 text-[14px]'} ${
              g.hidden ? 'bg-surface-2 text-ink-3' : g.correct ? 'bg-good-soft text-good' : 'bg-surface text-ink shadow-card'
            }`}
          >
            {g.hidden ? <span className="italic">hidden</span> : g.text}
            {g.count > 1 && <span className="num rounded-md bg-black/6 px-1.5 text-[0.8em] dark:bg-white/10">{g.count}</span>}
            {onToggleText && !g.correct && (
              <button
                onClick={() => onToggleText(g.key, !g.hidden)}
                className="rounded-md p-0.5 text-ink-3 transition-colors hover:text-bad"
                aria-label={g.hidden ? `Show hidden answer “${g.text}”` : `Hide “${g.text}”`}
                title={g.hidden ? 'Show' : 'Hide from screen'}
              >
                {g.hidden ? <RotateCcw className="h-[0.8em] w-[0.8em]" /> : <EyeOff className="h-[0.8em] w-[0.8em]" />}
              </button>
            )}
          </span>
        ))}
        {result.groups.length === 0 && <span className="text-ink-3">No answers.</span>}
      </div>
    </div>
  );
}
