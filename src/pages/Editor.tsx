import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { OPTION_COLORS, letter } from '../lib/colors';
import {
  SLIDE_LABELS,
  TIMER_CHOICES,
  isInteractive,
  isQuiz,
  newSlide,
  type Presentation,
  type Slide,
  type SlideType,
} from '../../shared/types';

const TYPE_ORDER: SlideType[] = ['mcq', 'ynm', 'quiz', 'tf', 'heading'];
const TYPE_ICON: Record<SlideType, string> = { mcq: '📊', ynm: '👍', quiz: '🏆', tf: '✔︎', heading: 'T' };
const TYPE_HINT: Record<SlideType, string> = {
  mcq: 'Poll · pick one option',
  ynm: 'Poll · quick opinion',
  quiz: 'Scored · one correct answer',
  tf: 'Scored · true or false',
  heading: 'Text only · no answers',
};

/** Converts a slide to another type, keeping what still makes sense. */
function changeType(s: Slide, type: SlideType): Slide {
  const base = newSlide(type, s.id);
  const keepOptions = (type === 'mcq' || type === 'quiz') && (s.type === 'mcq' || s.type === 'quiz') && s.options.length >= 2;
  return {
    ...base,
    question: s.question,
    options: keepOptions ? s.options : base.options,
    timer: isQuiz(type) && !isQuiz(s.type) ? base.timer : isInteractive(type) ? s.timer : 0,
    correct: isQuiz(type) ? Math.min(s.correct ?? 0, (keepOptions ? s.options : base.options).length - 1) : undefined,
  };
}

function problems(s: Slide): string[] {
  const out: string[] = [];
  if (!s.question.trim()) out.push(s.type === 'heading' ? 'Add a title' : 'Add a question');
  if ((s.type === 'mcq' || s.type === 'quiz') && s.options.filter((o) => o.trim()).length < 2) out.push('Add at least 2 options');
  if ((s.type === 'mcq' || s.type === 'quiz') && s.options.some((o) => !o.trim())) out.push('Fill in or remove empty options');
  return out;
}

export default function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const [deck, setDeck] = useState<Presentation | null>(null);
  const [sel, setSel] = useState(0);
  const [status, setStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<Presentation | null>(null);

  useEffect(() => {
    api<Presentation>(`/presentations/${id}`).then((p) => {
      setDeck(p);
      latest.current = p;
    });
  }, [id]);

  const save = useCallback(async () => {
    const p = latest.current;
    if (!p) return;
    setStatus('saving');
    try {
      await api(`/presentations/${p.id}`, { method: 'PUT', body: { title: p.title, slides: p.slides } });
      setStatus((s) => (s === 'saving' ? 'saved' : s));
    } catch {
      setStatus('error');
    }
  }, []);

  const update = (fn: (p: Presentation) => Presentation) => {
    setDeck((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      latest.current = next;
      return next;
    });
    setStatus('dirty');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, 700);
  };

  // Save before leaving the page.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (status === 'dirty' || status === 'saving') e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  if (!deck) return <div className="grid h-full place-items-center text-slate-400">Loading…</div>;
  const slides = deck.slides;
  const slide: Slide | undefined = slides[Math.min(sel, slides.length - 1)];
  const selIdx = Math.min(sel, slides.length - 1);

  const setSlide = (patch: Partial<Slide>) =>
    update((p) => ({ ...p, slides: p.slides.map((s, i) => (i === selIdx ? { ...s, ...patch } : s)) }));

  const addSlide = (type: SlideType) => {
    const s = newSlide(type, crypto.randomUUID());
    update((p) => {
      const at = p.slides.length ? selIdx + 1 : 0;
      return { ...p, slides: [...p.slides.slice(0, at), s, ...p.slides.slice(at)] };
    });
    setSel(slides.length ? selIdx + 1 : 0);
    setAdding(false);
  };

  const move = (dir: -1 | 1) => {
    const j = selIdx + dir;
    if (j < 0 || j >= slides.length) return;
    update((p) => {
      const arr = [...p.slides];
      [arr[selIdx], arr[j]] = [arr[j], arr[selIdx]];
      return { ...p, slides: arr };
    });
    setSel(j);
  };

  const duplicate = () => {
    update((p) => {
      const copy = { ...p.slides[selIdx], id: crypto.randomUUID(), options: [...p.slides[selIdx].options] };
      return { ...p, slides: [...p.slides.slice(0, selIdx + 1), copy, ...p.slides.slice(selIdx + 1)] };
    });
    setSel(selIdx + 1);
  };

  const remove = () => {
    if (!slide) return;
    update((p) => ({ ...p, slides: p.slides.filter((_, i) => i !== selIdx) }));
    setSel(Math.max(0, selIdx - 1));
  };

  const allProblems = slides.map(problems);
  const firstBad = allProblems.findIndex((x) => x.length);

  async function present() {
    if (firstBad >= 0) {
      setSel(firstBad);
      return;
    }
    setStarting(true);
    clearTimeout(saveTimer.current);
    await save();
    const { sessionId } = await api<{ sessionId: string }>(`/presentations/${deck!.id}/sessions`, { body: {} });
    nav(`/present/${sessionId}`);
  }

  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950 sm:px-4">
        <Link to="/" className="btn-ghost px-2.5" aria-label="Back to dashboard">←</Link>
        <input
          aria-label="Presentation title"
          className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1.5 text-base font-semibold hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:hover:bg-slate-800 dark:focus:bg-slate-800"
          value={deck.title}
          onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
        />
        <span className={`hidden text-xs sm:inline ${status === 'error' ? 'text-red-500' : 'text-slate-400'}`}>
          {status === 'saved' ? 'All changes saved' : status === 'error' ? 'Save failed, retrying on next edit' : 'Saving…'}
        </span>
        <button className="btn-primary" onClick={present} disabled={starting || slides.length === 0}>
          ▶ Present
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Slide list */}
        <aside className="flex shrink-0 gap-2 overflow-x-auto border-b border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950 md:w-60 md:flex-col md:overflow-y-auto md:border-r md:border-b-0">
          {slides.map((s, i) => (
            <button
              key={s.id}
              onClick={() => setSel(i)}
              className={`group relative flex w-40 shrink-0 gap-2 rounded-xl border p-2.5 text-left transition md:w-full ${
                i === selIdx
                  ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/20 dark:bg-brand-500/10'
                  : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
              }`}
            >
              <span className="w-5 text-xs font-semibold text-slate-400">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {TYPE_ICON[s.type]} {SLIDE_LABELS[s.type]}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-sm">{s.question || <em className="text-slate-400">Untitled</em>}</span>
              </span>
              {allProblems[i].length > 0 && <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-amber-500" title={allProblems[i].join(', ')} />}
            </button>
          ))}
          <div className="relative shrink-0 md:mt-1">
            <button className="btn-secondary h-full w-36 md:w-full" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
              + Add slide
            </button>
            {adding && (
              <div className="absolute left-0 z-20 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 md:top-full">
                {TYPE_ORDER.map((t) => (
                  <button key={t} onClick={() => addSlide(t)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 dark:bg-slate-800">{TYPE_ICON[t]}</span>
                    <span>
                      <span className="block text-sm font-semibold">{SLIDE_LABELS[t]}</span>
                      <span className="block text-xs text-slate-500">{TYPE_HINT[t]}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Preview */}
        <main className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-4 dark:bg-slate-900/40 sm:p-8">
          {slide ? (
            <div className="mx-auto max-w-3xl">
              <div className="card flex aspect-video flex-col justify-center overflow-hidden p-6 sm:p-10">
                {slide.type === 'heading' ? (
                  <div className="text-center">
                    <h2 className="text-2xl font-bold sm:text-4xl">{slide.question || <span className="text-slate-300">Title</span>}</h2>
                    {slide.body && <p className="mt-4 whitespace-pre-line text-slate-500 sm:text-lg">{slide.body}</p>}
                  </div>
                ) : (
                  <>
                    <h2 className="mb-6 text-xl font-bold sm:text-3xl">{slide.question || <span className="text-slate-300">Your question</span>}</h2>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {slide.options.map((o, i) => (
                        <div key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700">
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-sm font-bold text-white" style={{ background: OPTION_COLORS[i % 8] }}>
                            {letter(i)}
                          </span>
                          <span className="truncate font-medium">{o || <span className="text-slate-300">Option {i + 1}</span>}</span>
                          {isQuiz(slide.type) && slide.correct === i && <span className="ml-auto text-emerald-600">✓</span>}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-slate-500">
                  Slide {selIdx + 1} of {slides.length}
                  {isInteractive(slide.type) && ` · ${slide.timer ? `${slide.timer}s timer` : 'no timer'}`}
                </span>
                <div className="flex gap-1">
                  <button className="btn-ghost px-3" onClick={() => move(-1)} disabled={selIdx === 0} aria-label="Move slide up">↑</button>
                  <button className="btn-ghost px-3" onClick={() => move(1)} disabled={selIdx === slides.length - 1} aria-label="Move slide down">↓</button>
                  <button className="btn-ghost" onClick={duplicate}>Duplicate</button>
                  <button className="btn-danger" onClick={remove}>Delete</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid h-full place-items-center text-center text-slate-500">
              <div>
                <p className="mb-3">This presentation has no slides.</p>
                <button className="btn-primary" onClick={() => addSlide('mcq')}>Add a slide</button>
              </div>
            </div>
          )}
        </main>

        {/* Settings */}
        {slide && (
          <aside className="shrink-0 space-y-5 overflow-y-auto border-t border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950 md:w-80 md:border-t-0 md:border-l">
            <div>
              <label className="label" htmlFor="type">Slide type</label>
              <select id="type" className="input" value={slide.type} onChange={(e) => setSlide(changeType(slide, e.target.value as SlideType))}>
                {TYPE_ORDER.map((t) => <option key={t} value={t}>{SLIDE_LABELS[t]}</option>)}
              </select>
            </div>

            <div>
              <label className="label" htmlFor="q">{slide.type === 'heading' ? 'Title' : 'Question'}</label>
              <textarea
                id="q" rows={3} maxLength={300} className="input resize-none"
                placeholder={slide.type === 'heading' ? 'Section title' : 'What do you want to ask?'}
                value={slide.question} onChange={(e) => setSlide({ question: e.target.value })}
              />
            </div>

            {slide.type === 'heading' && (
              <div>
                <label className="label" htmlFor="body">Text</label>
                <textarea id="body" rows={5} maxLength={1000} className="input resize-none" placeholder="Optional paragraph or bullet points"
                  value={slide.body ?? ''} onChange={(e) => setSlide({ body: e.target.value })} />
              </div>
            )}

            {(slide.type === 'mcq' || slide.type === 'quiz') && (
              <div>
                <span className="label">Options{slide.type === 'quiz' && ' · tick the correct one'}</span>
                <div className="space-y-2">
                  {slide.options.map((o, i) => (
                    <div key={i} className="flex items-center gap-2">
                      {slide.type === 'quiz' ? (
                        <input type="radio" name="correct" aria-label={`Option ${letter(i)} is correct`} className="h-4 w-4 accent-emerald-600"
                          checked={slide.correct === i} onChange={() => setSlide({ correct: i })} />
                      ) : (
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-xs font-bold text-white" style={{ background: OPTION_COLORS[i % 8] }}>{letter(i)}</span>
                      )}
                      <input
                        className="input py-2" maxLength={120} placeholder={`Option ${i + 1}`} value={o}
                        onChange={(e) => setSlide({ options: slide.options.map((x, j) => (j === i ? e.target.value : x)) })}
                      />
                      <button className="btn-ghost px-2" disabled={slide.options.length <= 2} aria-label={`Remove option ${letter(i)}`}
                        onClick={() => {
                          const options = slide.options.filter((_, j) => j !== i);
                          const c = slide.correct ?? 0;
                          setSlide({ options, correct: slide.type === 'quiz' ? (c === i ? 0 : c > i ? c - 1 : c) : undefined });
                        }}>×</button>
                    </div>
                  ))}
                </div>
                {slide.options.length < 8 && (
                  <button className="btn-ghost mt-2 px-2 text-brand-600" onClick={() => setSlide({ options: [...slide.options, ''] })}>+ Add option</button>
                )}
              </div>
            )}

            {slide.type === 'tf' && (
              <div>
                <span className="label">Correct answer</span>
                <div className="grid grid-cols-2 gap-2">
                  {['True', 'False'].map((t, i) => (
                    <button key={t} onClick={() => setSlide({ correct: i })}
                      className={`btn ${slide.correct === i ? 'bg-emerald-600 text-white' : 'btn-secondary'}`}>{t}</button>
                  ))}
                </div>
              </div>
            )}

            {slide.type === 'ynm' && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500 dark:bg-slate-900">Students answer Yes, No or Maybe.</p>}

            {isInteractive(slide.type) && (
              <div>
                <label className="label" htmlFor="timer">Timer</label>
                <select id="timer" className="input" value={slide.timer} onChange={(e) => setSlide({ timer: Number(e.target.value) })}>
                  {TIMER_CHOICES.map((t) => <option key={t} value={t}>{t ? `${t} seconds` : 'No timer (close manually)'}</option>)}
                </select>
                {isQuiz(slide.type) && <p className="mt-1.5 text-xs text-slate-500">Faster correct answers earn more points (1000 → 500).</p>}
              </div>
            )}

            {problems(slide).length > 0 && (
              <ul className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {problems(slide).map((p) => <li key={p}>• {p}</li>)}
              </ul>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
