import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { OPTION_COLORS, letter } from '../lib/colors';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Copy, Play, Plus, Trash2, X, Zap } from 'lucide-react';
import {
  SLIDE_LABELS,
  TIMER_CHOICES,
  MAX_IMAGE_CHARS,
  isChoice,
  isInteractive,
  isQuiz,
  newSlide,
  type Presentation,
  type Slide,
  type SlideType,
} from '../../shared/types';

const TYPE_ORDER: SlideType[] = ['mcq', 'ynm', 'scale', 'rank', 'quiz', 'tf', 'type', 'heading', 'image'];
const TYPE_ICON = SLIDE_ICONS;
const TYPE_HINT: Record<SlideType, string> = {
  mcq: 'Poll · pick one option',
  ynm: 'Poll · quick opinion',
  scale: 'Poll · rate statements 1–5 or 1–10',
  rank: 'Poll · put items in order',
  quiz: 'Scored · one correct answer',
  tf: 'Scored · true or false',
  type: 'Scored · students type the answer',
  heading: 'Text only · no answers',
  image: 'Picture with a caption · no answers',
};
const LIST_TYPES: SlideType[] = ['mcq', 'quiz', 'rank', 'scale'];

/** Converts a slide to another type, keeping what still makes sense. */
function changeType(s: Slide, type: SlideType): Slide {
  const base = newSlide(type, s.id);
  const keep = LIST_TYPES.includes(type) && LIST_TYPES.includes(s.type) && s.options.length >= 1;
  let options = keep ? s.options : base.options;
  if (type === 'scale') options = options.slice(0, 6);
  else if (keep && options.length < 2) options = [...options, ''];
  return {
    ...base,
    question: s.question,
    options,
    timer: isQuiz(type) && !isQuiz(s.type) ? base.timer : isInteractive(type) ? s.timer : 0,
    correct: type === 'quiz' || type === 'tf' ? Math.min(s.correct ?? 0, options.length - 1) : undefined,
    chart: base.chart ? (s.chart ?? base.chart) : undefined,
  };
}

function problems(s: Slide): string[] {
  const out: string[] = [];
  const titled = s.type === 'heading' || s.type === 'image';
  if (!s.question.trim() && s.type !== 'image') out.push(titled ? 'Add a title' : 'Add a question');
  const filled = s.options.filter((o) => o.trim()).length;
  if ((s.type === 'mcq' || s.type === 'quiz' || s.type === 'rank') && filled < 2) out.push(`Add at least 2 ${s.type === 'rank' ? 'items' : 'options'}`);
  if (s.type === 'scale' && filled < 1) out.push('Add a statement to rate');
  if (LIST_TYPES.includes(s.type) && s.options.some((o) => !o.trim())) out.push('Fill in or remove empty lines');
  if (s.type === 'type' && !(s.accepted ?? []).some((a) => a.trim())) out.push('Add the correct answer');
  if (s.type === 'image' && !s.imageUrl) out.push('Add an image');
  return out;
}

/** Downscales an uploaded picture to a JPEG data URL small enough to store with the deck. */
async function fileToDataUrl(file: File): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Could not read that image'));
    i.src = URL.createObjectURL(file);
  });
  for (const [maxSide, quality] of [[1600, 0.82], [1280, 0.75], [1024, 0.7], [800, 0.6]] as const) {
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', quality);
    if (url.length <= MAX_IMAGE_CHARS) return url;
  }
  throw new Error('That image is too large. Try a smaller one.');
}

/** Editable list of lines (options, statements, items, accepted answers). */
function ListEditor({
  label, items, min, max, placeholder, onChange, marker,
}: {
  label: string;
  items: string[];
  min: number;
  max: number;
  placeholder: (i: number) => string;
  onChange: (items: string[], removedIndex?: number) => void;
  marker?: (i: number) => React.ReactNode;
}) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="space-y-2">
        {items.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            {marker?.(i)}
            <input className="input py-2" maxLength={120} placeholder={placeholder(i)} value={o}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
            <button className="btn-ghost px-2" disabled={items.length <= min} aria-label={`Remove line ${i + 1}`}
              onClick={() => onChange(items.filter((_, j) => j !== i), i)}><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      {items.length < max && (
        <button className="btn-ghost mt-2 px-2" onClick={() => onChange([...items, ''])}><Plus className="h-4 w-4" /> Add</button>
      )}
    </div>
  );
}

function SlidePreview({ slide }: { slide: Slide }) {
  if (slide.type === 'heading')
    return (
      <div className="text-center">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-4xl">{slide.question || <span className="text-zinc-300">Title</span>}</h2>
        {slide.body && <p className="mt-4 whitespace-pre-line text-zinc-500 sm:text-lg">{slide.body}</p>}
      </div>
    );
  if (slide.type === 'image')
    return slide.imageUrl ? (
      <figure className="flex h-full flex-col items-center justify-center gap-3">
        <img src={slide.imageUrl} alt={slide.question || 'Slide image'} className="max-h-[85%] max-w-full rounded-lg object-contain" />
        {slide.question && <figcaption className="text-center text-zinc-600 dark:text-zinc-300">{slide.question}</figcaption>}
      </figure>
    ) : (
      <p className="text-center text-zinc-400">Add an image in the settings panel →</p>
    );
  return (
    <>
      <h2 className="mb-6 text-xl font-semibold tracking-tight sm:text-3xl">{slide.question || <span className="text-zinc-300">Your question</span>}</h2>
      {slide.type === 'type' ? (
        <div className="rounded-xl border-2 border-dashed border-zinc-200 p-4 text-center text-zinc-400 dark:border-zinc-700">Students type their answer on their phone</div>
      ) : slide.type === 'scale' ? (
        <div className="space-y-3">
          {slide.options.map((o, i) => (
            <div key={i}>
              <p className="mb-1 font-medium">{o || <span className="text-zinc-300">Statement {i + 1}</span>}</p>
              <div className="flex gap-1">
                {Array.from({ length: slide.scaleMax ?? 5 }, (_, k) => (
                  <span key={k} className="grid h-7 flex-1 place-items-center rounded-md bg-zinc-100 text-xs text-zinc-500 dark:bg-zinc-800">{k + 1}</span>
                ))}
              </div>
            </div>
          ))}
          <div className="flex justify-between text-xs text-zinc-500"><span>{slide.scaleLabels?.[0]}</span><span>{slide.scaleLabels?.[1]}</span></div>
        </div>
      ) : (
        <div className={`grid gap-2 ${slide.type === 'rank' ? '' : 'sm:grid-cols-2'}`}>
          {slide.options.map((o, i) => (
            <div key={i} className="flex items-center gap-3 rounded-xl border border-zinc-200 px-3 py-2.5 dark:border-zinc-700">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-sm font-semibold text-white" style={{ background: OPTION_COLORS[i % 8] }}>
                {slide.type === 'rank' ? i + 1 : letter(i)}
              </span>
              <span className="truncate font-medium">{o || <span className="text-zinc-300">{slide.type === 'rank' ? `Item ${i + 1}` : `Option ${i + 1}`}</span>}</span>
              {(slide.type === 'quiz' || slide.type === 'tf') && slide.correct === i && <Check className="ml-auto h-5 w-5 text-emerald-600" />}
            </div>
          ))}
        </div>
      )}
    </>
  );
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

  if (!deck) return <div className="grid h-full place-items-center text-zinc-400">Loading…</div>;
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
      <header className="flex items-center gap-3 border-b border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950 sm:px-4">
        <Link to="/" className="btn-ghost px-2.5" aria-label="Back to dashboard"><ArrowLeft className="h-4 w-4" /></Link>
        <input
          aria-label="Presentation title"
          className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1.5 text-base font-semibold hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
          value={deck.title}
          onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
        />
        <span className={`hidden text-xs sm:inline ${status === 'error' ? 'text-red-500' : 'text-zinc-400'}`}>
          {status === 'saved' ? 'All changes saved' : status === 'error' ? 'Save failed, retrying on next edit' : 'Saving…'}
        </span>
        <button className="btn-primary" onClick={present} disabled={starting || slides.length === 0}>
          <Play className="h-3.5 w-3.5 fill-current" /> Present
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Slide list */}
        <aside className="flex shrink-0 gap-2 overflow-x-auto border-b border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950 md:w-60 md:flex-col md:overflow-y-auto md:border-r md:border-b-0">
          {slides.map((s, i) => (
            <button
              key={s.id}
              onClick={() => setSel(i)}
              className={`group relative flex w-40 shrink-0 gap-2 rounded-xl border p-2.5 text-left transition md:w-full ${
                i === selIdx
                  ? 'border-zinc-900 bg-white shadow-xs dark:border-white dark:bg-zinc-900'
                  : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
              }`}
            >
              <span className="w-5 text-xs font-semibold text-zinc-400">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  {(() => { const I = TYPE_ICON[s.type]; return <I className="h-3 w-3" />; })()} {SLIDE_LABELS[s.type]}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-sm">{s.question || <em className="text-zinc-400">Untitled</em>}</span>
              </span>
              {allProblems[i].length > 0 && <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-amber-500" title={allProblems[i].join(', ')} />}
            </button>
          ))}
          <div className="relative shrink-0 md:mt-1">
            <button className="btn-secondary h-full w-36 md:w-full" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
              <Plus className="h-4 w-4" /> Add slide
            </button>
            {adding && (
              <div className="absolute left-0 z-20 mt-2 max-h-[70vh] w-72 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 md:top-full">
                {TYPE_ORDER.map((t) => (
                  <button key={t} onClick={() => addSlide(t)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800">
                    <span className="grid h-8 w-8 place-items-center rounded-md border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">{(() => { const I = TYPE_ICON[t]; return <I className="h-4 w-4" />; })()}</span>
                    <span>
                      <span className="block text-sm font-semibold">{SLIDE_LABELS[t]}</span>
                      <span className="block text-xs text-zinc-500">{TYPE_HINT[t]}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Preview */}
        <main className="min-h-0 flex-1 overflow-y-auto bg-zinc-100 p-4 dark:bg-zinc-900/40 sm:p-8">
          {slide ? (
            <div className="mx-auto max-w-3xl">
              <div className="card flex aspect-video flex-col justify-center overflow-hidden p-6 sm:p-10">
                <SlidePreview slide={slide} />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-zinc-500">
                  Slide {selIdx + 1} of {slides.length}
                  {isInteractive(slide.type) && ` · ${slide.timer ? `${slide.timer}s timer` : 'no timer'}`}
                </span>
                <div className="flex gap-1">
                  <button className="btn-ghost px-3" onClick={() => move(-1)} disabled={selIdx === 0} aria-label="Move slide up"><ArrowUp className="h-4 w-4" /></button>
                  <button className="btn-ghost px-3" onClick={() => move(1)} disabled={selIdx === slides.length - 1} aria-label="Move slide down"><ArrowDown className="h-4 w-4" /></button>
                  <button className="btn-ghost" onClick={duplicate}><Copy className="h-4 w-4" /> Duplicate</button>
                  <button className="btn-danger" onClick={remove}><Trash2 className="h-4 w-4" /> Delete</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid h-full place-items-center text-center text-zinc-500">
              <div>
                <p className="mb-3">This presentation has no slides.</p>
                <button className="btn-primary" onClick={() => addSlide('mcq')}>Add a slide</button>
              </div>
            </div>
          )}
        </main>

        {/* Settings */}
        {slide && (
          <aside className="shrink-0 space-y-5 overflow-y-auto border-t border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 md:w-80 md:border-t-0 md:border-l">
            <div>
              <label className="label" htmlFor="type">Slide type</label>
              <select id="type" className="input" value={slide.type} onChange={(e) => setSlide(changeType(slide, e.target.value as SlideType))}>
                {TYPE_ORDER.map((t) => <option key={t} value={t}>{SLIDE_LABELS[t]}</option>)}
              </select>
            </div>

            <div>
              <label className="label" htmlFor="q">{slide.type === 'heading' ? 'Title' : slide.type === 'image' ? 'Caption (optional)' : 'Question'}</label>
              <textarea
                id="q" rows={3} maxLength={300} className="input resize-none"
                placeholder={slide.type === 'heading' ? 'Section title' : slide.type === 'image' ? 'Shown under the image' : 'What do you want to ask?'}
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
              <ListEditor
                label={slide.type === 'quiz' ? 'Options · tick the correct one' : 'Options'}
                items={slide.options} min={2} max={8} placeholder={(i) => `Option ${i + 1}`}
                marker={(i) =>
                  slide.type === 'quiz' ? (
                    <input type="radio" name="correct" aria-label={`Option ${letter(i)} is correct`} className="h-4 w-4 accent-emerald-600"
                      checked={slide.correct === i} onChange={() => setSlide({ correct: i })} />
                  ) : (
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-xs font-semibold text-white" style={{ background: OPTION_COLORS[i % 8] }}>{letter(i)}</span>
                  )
                }
                onChange={(options, removed) => {
                  const c = slide.correct ?? 0;
                  const correct = slide.type === 'quiz' && removed !== undefined ? (c === removed ? 0 : c > removed ? c - 1 : c) : slide.correct;
                  setSlide({ options, correct });
                }}
              />
            )}

            {slide.type === 'rank' && (
              <ListEditor label="Items to rank" items={slide.options} min={2} max={8} placeholder={(i) => `Item ${i + 1}`}
                onChange={(options) => setSlide({ options })} />
            )}

            {slide.type === 'scale' && (
              <>
                <ListEditor label="Statements to rate" items={slide.options} min={1} max={6} placeholder={(i) => `Statement ${i + 1}`}
                  onChange={(options) => setSlide({ options })} />
                <div>
                  <label className="label" htmlFor="scalemax">Scale</label>
                  <select id="scalemax" className="input" value={slide.scaleMax ?? 5} onChange={(e) => setSlide({ scaleMax: Number(e.target.value) as 5 | 10 })}>
                    <option value={5}>1 to 5</option>
                    <option value={10}>1 to 10</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="label" htmlFor="lo">Low label</label>
                    <input id="lo" className="input py-2" maxLength={40} value={slide.scaleLabels?.[0] ?? ''}
                      onChange={(e) => setSlide({ scaleLabels: [e.target.value, slide.scaleLabels?.[1] ?? ''] })} />
                  </div>
                  <div>
                    <label className="label" htmlFor="hi">High label</label>
                    <input id="hi" className="input py-2" maxLength={40} value={slide.scaleLabels?.[1] ?? ''}
                      onChange={(e) => setSlide({ scaleLabels: [slide.scaleLabels?.[0] ?? '', e.target.value] })} />
                  </div>
                </div>
              </>
            )}

            {slide.type === 'type' && (
              <div>
                <ListEditor label="Accepted answers" items={slide.accepted ?? ['']} min={1} max={8}
                  placeholder={(i) => (i === 0 ? 'Correct answer' : 'Another accepted spelling')}
                  onChange={(accepted) => setSlide({ accepted })} />
                <p className="mt-1.5 text-xs text-zinc-500">Matching ignores capitals, accents, spaces and punctuation.</p>
              </div>
            )}

            {slide.type === 'image' && <ImagePicker url={slide.imageUrl ?? ''} onChange={(imageUrl) => setSlide({ imageUrl })} />}

            {isChoice(slide.type) && (
              <div>
                <span className="label">Results chart</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['bars', 'dots'] as const).map((c) => (
                    <button key={c} onClick={() => setSlide({ chart: c })}
                      className={`btn ${(slide.chart ?? 'bars') === c ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'btn-secondary'}`}>
                      {c === 'bars' ? 'Bars' : 'Dots'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {slide.type === 'tf' && (
              <div>
                <span className="label">Correct answer</span>
                <div className="grid grid-cols-2 gap-2">
                  {['True', 'False'].map((t, i) => (
                    <button key={t} onClick={() => setSlide({ correct: i })}
                      className={`btn ${slide.correct === i ? 'bg-emerald-600 text-white' : 'btn-secondary'}`}>{slide.correct === i && <Check className="h-4 w-4" />}{t}</button>
                  ))}
                </div>
              </div>
            )}

            {slide.type === 'ynm' && <p className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-500 dark:bg-zinc-900">Students answer Yes, No or Maybe.</p>}

            {isInteractive(slide.type) && (
              <div>
                <label className="label" htmlFor="timer">Timer</label>
                <select id="timer" className="input" value={slide.timer} onChange={(e) => setSlide({ timer: Number(e.target.value) })}>
                  {TIMER_CHOICES.map((t) => <option key={t} value={t}>{t ? `${t} seconds` : 'No timer (close manually)'}</option>)}
                </select>
                {isQuiz(slide.type) && (
                  <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-zinc-900" checked={slide.speedBonus !== false}
                      onChange={(e) => setSlide({ speedBonus: e.target.checked })} />
                    <span className="text-sm">
                      <span className="flex items-center gap-1 font-medium"><Zap className="h-3.5 w-3.5" /> More points for fast answers</span>
                      <span className="block text-xs text-zinc-500">
                        {slide.speedBonus !== false ? '1000 points for an instant answer, down to 500 at the end of the timer.' : 'Every correct answer gets 1000 points.'}
                      </span>
                    </span>
                  </label>
                )}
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

function ImagePicker({ url, onChange }: { url: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [link, setLink] = useState(url.startsWith('https://') ? url : '');
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErr('');
    try {
      onChange(await fileToDataUrl(file));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <span className="label">Image</span>
      <label className="btn-secondary w-full cursor-pointer">
        {busy ? 'Processing…' : url ? 'Replace image' : 'Upload image'}
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <div className="flex gap-2">
        <input className="input py-2" placeholder="…or paste an https:// image link" value={link} onChange={(e) => setLink(e.target.value)} />
        <button className="btn-secondary" disabled={!/^https:\/\/\S+$/.test(link)} onClick={() => onChange(link)}>Use</button>
      </div>
      {url && <button className="btn-ghost px-2 text-red-600" onClick={() => { onChange(''); setLink(''); }}>Remove image</button>}
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
  );
}
