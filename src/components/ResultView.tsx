import { useState } from 'react';
import { Check, EyeOff, RotateCcw, X } from 'lucide-react';
import { Avatar } from '../lib/avatars';
import BarChart from './BarChart';
import DotsChart from './DotsChart';
import { buzzTime, signed } from './PhotoFinish';
import { optionTint } from '../lib/colors';
import { correctSet, isQuiz, isScored, type Slide, type SlideResult } from '../../shared/types';

interface Props {
  slide: Slide;
  result: SlideResult;
  size?: 'md' | 'xl';
  /** Teacher controls to hide/show a typed answer (projector only). */
  onToggleText?: (key: string, hide: boolean) => void;
  /** URL of a student's sketch for 'draw' slides. */
  sketchUrl?: (participantId: string) => string;
}

export default function ResultView({ slide, result, size = 'md', onToggleText, sketchUrl }: Props) {
  const xl = size === 'xl';
  if (result.kind === 'draw') return <SketchMosaic items={result.items} xl={xl} url={sketchUrl ?? (() => '')} />;
  if (result.kind === 'buzz') {
    const answer = (slide.accepted ?? []).filter((a) => a.trim());
    return (
      <div>
        {answer.length > 0 && <p className="mb-4 text-[14px] text-ink-2">Answer <span className="ml-1 inline-flex rounded-full bg-good-fill px-3 py-0.5 font-semibold text-on-good">{answer.join(' / ')}</span></p>}
        {result.entries.length === 0 && <p className="text-[15px] text-ink-2">Nobody buzzed.</p>}
        <ol className="space-y-2">
          {result.entries.map((e, i) => (
            <li key={e.id} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-[22px] bg-surface-2 px-4 py-1.5 text-[15px]">
              <span className="num w-5 text-ink-3">{i + 1}</span>
              <Avatar id={e.avatar} size={26} />
              <span className="min-w-0 flex-1 truncate font-semibold">{e.nickname}{e.said && <span className="ml-2 font-normal text-ink-2">“{e.said}”</span>}</span>
              <span className="num text-ink-2">{buzzTime(e.ms)}</span>
              <span className={`num inline-flex h-7 items-center gap-1 rounded-full px-3 text-[13px] font-semibold ${e.status === 'right' ? 'bg-good-fill text-on-good' : 'bg-ink/[0.07] text-ink-2'}`}>
                {e.status === 'right' ? <><Check className="h-3.5 w-3.5" strokeWidth={3} /> {signed(e.points)}</> : e.status === 'wrong' ? `Wrong${e.points ? `, ${signed(e.points)}` : ''}` : e.status === 'skipped' ? 'Skipped' : 'No turn'}
              </span>
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (result.kind === 'choice') {
    const correct = isScored(slide) ? correctSet(slide) : undefined;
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
                <span className={`figure shrink-0 ${xl ? 'text-[44px]' : 'text-[24px]'}`}>
                  {avg ?? '–'}<span className={`ml-2 font-medium tracking-normal text-ink-2 ${xl ? 'text-xl' : 'text-[14px]'}`}>out of {result.max}</span>
                </span>
              </div>
              <div className={`relative rounded-full bg-ink/[0.07] ${xl ? 'h-4' : 'h-2.5'}`}>
                {avg != null && (
                  <div className="absolute inset-y-0 left-0 rounded-full bg-ink transition-[width] duration-700 ease-[var(--ease-out-quint)]" style={{ width: `${((avg - 1) / (result.max - 1)) * 100}%` }} />
                )}
              </div>
              <div className={`mt-2 grid gap-1 ${xl ? 'h-9' : 'h-6'}`} style={{ gridTemplateColumns: `repeat(${result.max}, minmax(0, 1fr))` }} aria-label="Votes per rating">
                {dist.map((n, k) => (
                  <div key={k} className={`num flex items-center justify-center rounded-full ${xl ? 'text-[14px]' : 'text-[11px]'} ${n ? 'text-ink' : 'text-ink-3'}`}
                    style={{ background: n ? `color-mix(in srgb, var(--cp-ink) ${8 + Math.round((n / peak) * 22)}%, transparent)` : 'color-mix(in srgb, var(--cp-ink) 4%, transparent)' }} title={`${n} rated ${k + 1}`}>
                    {n || ''}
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
        {slide.graded && (
          <li className={`flex items-center gap-3 rounded-full bg-good-fill px-5 text-on-good ${xl ? 'h-14 text-[22px]' : 'h-9 text-[13px]'}`}>
            <Check className={xl ? 'h-6 w-6' : 'h-4 w-4'} strokeWidth={2.5} />
            <span className="truncate font-medium">{slide.options.join(' → ')}</span>
          </li>
        )}
        {result.order.map((item, pos) => {
          const avg = result.avgRank[item];
          const strength = avg == null ? 0 : (n - avg + 1) / n;
          return (
            <li key={item} className="flex items-center gap-4" style={{ animation: `slideIn .4s ${pos * 70}ms var(--ease-out-quint) both` }}>
              <span className={`num w-8 text-right font-semibold text-ink-3 ${xl ? 'text-[30px]' : 'text-[14px]'}`}>{pos + 1}</span>
              <div className={`relative flex-1 overflow-hidden rounded-full ${xl ? 'h-16 bg-surface shadow-card' : 'h-11 bg-surface-2'}`}>
                <div className="absolute inset-y-0 left-0 transition-[width] duration-700 ease-[var(--ease-out-quint)]" style={{ width: `${strength * 100}%`, background: optionTint(item, 55) }} />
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
          Answer <span className="ml-1 inline-flex rounded-full bg-good-fill px-3 py-0.5 font-semibold text-on-good">{(slide.accepted ?? []).filter(Boolean).join(' / ')}</span>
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
            className={`inline-flex items-center gap-2.5 rounded-full font-semibold ${xl ? 'px-4 py-2 text-[22px]' : 'px-3 py-1.5 text-[14px]'} ${
              g.hidden ? 'bg-surface-2 text-ink-3' : g.correct ? 'bg-good-fill text-on-good' : `${xl ? 'bg-surface shadow-card' : 'bg-surface-2'} text-ink`
            }`}
          >
            {g.hidden ? <span className="italic">hidden</span> : g.text}
            {g.count > 1 && <span className="num rounded-full bg-black/10 px-1.5 text-[0.8em] dark:bg-white/10">{g.count}</span>}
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

/** Every student's sketch, tap one to enlarge. */
function SketchMosaic({ items, xl, url }: { items: { id: string; nickname: string; avatar: number }[]; xl: boolean; url: (id: string) => string }) {
  const [open, setOpen] = useState<{ id: string; nickname: string; avatar: number } | null>(null);
  if (items.length === 0) return <p className="text-ink-3">No sketches yet.</p>;
  const cols = xl ? (items.length <= 2 ? 2 : items.length <= 6 ? 3 : items.length <= 12 ? 4 : 5) : 3;
  return (
    <>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {items.map((it, i) => (
          <button key={it.id} onClick={() => setOpen(it)} className={`group overflow-hidden rounded-3xl p-2 text-left ${xl ? 'bg-surface' : 'bg-surface-2'} shadow-card transition-transform hover:scale-[1.02]`} style={{ animation: `pop .35s ${i * 40}ms var(--ease-out-quint) both` }}>
            <img src={url(it.id)} alt={`Sketch by ${it.nickname}`} className="aspect-[4/3] w-full rounded-2xl bg-white object-contain" loading="lazy" />
            <span className={`flex items-center gap-1.5 px-2 pt-2 pb-1 text-ink ${xl ? 'text-[14px]' : 'text-[12px]'}`}><Avatar id={it.avatar} size={xl ? 20 : 16} />{it.nickname}</span>
          </button>
        ))}
      </div>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6 backdrop-blur-sm" onClick={() => setOpen(null)}>
          <div className="animate-pop max-h-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-pop" onClick={(e) => e.stopPropagation()}>
            <img src={url(open.id)} alt={`Sketch by ${open.nickname}`} className="max-h-[78vh] w-auto" />
            <div className="flex items-center justify-between px-4 py-3 text-ink">
              <span className="flex items-center gap-2 text-[17px] font-medium"><Avatar id={open.avatar} size={24} />{open.nickname}</span>
              <button className="btn-ghost btn-sm" onClick={() => setOpen(null)}><X className="h-4 w-4" /> Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
