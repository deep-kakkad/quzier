import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Copy, ImagePlus, Link2, Play, Plus, Share2, Trash2, WandSparkles, X, Zap } from 'lucide-react';
import { api } from '../lib/api';
import { optionColor, letter } from '../lib/colors';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { Field, Segmented, Switch, useDialog } from '../components/ui';
import ThemePicker from '../components/ThemePicker';
import SharePanel from '../components/SharePanel';
import { Menu } from '../components/ui';
import ImportDialog from '../components/ImportDialog';
import { correctSet, displayOrder, isMulti,
  MAX_IMAGE_CHARS,
  SLIDE_LABELS,
  isChoice,
  isInteractive,
  isQuiz,
  isScored,
  newSlide,
  type Presentation,
  type Slide,
  type SlideType,
} from '../../shared/types';

const TYPE_ORDER: SlideType[] = ['mcq', 'ynm', 'scale', 'rank', 'draw', 'quiz', 'tf', 'type', 'heading', 'image'];
const TYPE_HINT: Record<SlideType, string> = {
  mcq: 'Pick one option',
  ynm: 'Quick opinion',
  scale: 'Rate statements',
  rank: 'Put items in order, optionally graded',
  quiz: 'One or more correct answers',
  tf: 'True or false',
  type: 'Students type it',
  draw: 'Students sketch it',
  heading: 'Title and text',
  image: 'Picture with caption',
};
const GROUPS: { name: string; types: SlideType[] }[] = [
  { name: 'Polls', types: ['mcq', 'ynm', 'scale', 'rank', 'draw'] },
  { name: 'Quiz · scored', types: ['quiz', 'tf', 'type'] },
  { name: 'Content', types: ['heading', 'image'] },
];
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
    correct: type === 'quiz' || type === 'tf' ? Math.min(s.correct ?? 0, options.length - 1) : type === 'mcq' && typeof s.correct === 'number' ? Math.min(s.correct, options.length - 1) : undefined,
    multi: type === 'quiz' && s.multi ? true : undefined,
    graded: type === 'rank' && s.graded ? true : undefined,
    corrects: type === 'quiz' && s.multi ? (s.corrects ?? []).filter((c) => c < options.length) : undefined,
    chart: base.chart ? (s.chart ?? base.chart) : undefined,
    speedBonus: isQuiz(type) ? (s.speedBonus ?? true) : type === 'mcq' || type === 'rank' ? s.speedBonus : undefined,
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
  if (isMulti(s) && !(s.corrects ?? []).length) out.push('Tick at least one correct answer');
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

export default function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const dialog = useDialog();
  const [deck, setDeck] = useState<Presentation | null>(null);
  const [sel, setSel] = useState(0);
  const [status, setStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<Presentation | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    api<Presentation>(`/presentations/${id}`).then((p) => {
      setDeck(p);
      latest.current = p;
    });
  }, [id]);

  useEffect(() => {
    if (!adding) return;
    const close = (e: MouseEvent) => !addRef.current?.contains(e.target as Node) && setAdding(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setAdding(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [adding]);

  const save = useCallback(async () => {
    const p = latest.current;
    if (!p) return;
    setStatus('saving');
    try {
      await api(`/presentations/${p.id}`, { method: 'PUT', body: { title: p.title, slides: p.slides, theme: p.theme } });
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

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (status === 'dirty' || status === 'saving') e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  if (!deck) return <div className="grid h-full place-items-center text-ink-3">Loading…</div>;
  const slides = deck.slides;
  const selIdx = Math.min(sel, slides.length - 1);
  const slide: Slide | undefined = slides[selIdx];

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

  const remove = async () => {
    if (!slide) return;
    if (slide.question.trim() && !(await dialog.confirm({ title: 'Delete this slide?', message: slide.question, confirmLabel: 'Delete', destructive: true }))) return;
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
    <div className="flex h-full flex-col bg-canvas">
      <header className="relative z-20 flex h-14 shrink-0 items-center gap-2 bg-surface/70 px-3 backdrop-blur-xl">
        <Link to="/" className="btn-ghost btn-icon" aria-label="Back to dashboard"><ArrowLeft className="h-4 w-4" /></Link>
        <input
          aria-label="Presentation title"
          className="h-9 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-[15px] font-semibold tracking-[-0.01em] transition-colors hover:bg-surface-2 focus:bg-surface-2 focus:outline-none"
          value={deck.title}
          onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
        />
        <span className={`hidden items-center gap-1.5 text-[12px] sm:flex ${status === 'error' ? 'text-bad' : 'text-ink-3'}`} aria-live="polite">
          <span className={`h-1.5 w-1.5 rounded-full ${status === 'saved' ? 'bg-good' : status === 'error' ? 'bg-bad' : 'bg-ink-3'}`} />
          {status === 'saved' ? 'Saved' : status === 'error' ? 'Not saved' : 'Saving…'}
        </span>
        <ThemePicker value={deck.theme} onChange={(theme) => update((p) => ({ ...p, theme }))} />
        <Menu button={<button className="btn-ghost" aria-haspopup="dialog"><Share2 className="h-4 w-4" /> <span className="hidden sm:inline">Share</span></button>}>
          <div onClick={(e) => e.stopPropagation()}><SharePanel presentationId={deck.id} /></div>
        </Menu>
        <button className="btn-primary ml-1" onClick={present} disabled={starting || slides.length === 0}>
          <Play className="h-3.5 w-3.5 fill-current" /> Present
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Filmstrip */}
        <aside className="flex shrink-0 gap-3 overflow-x-auto border-t border-line bg-surface p-3 md:w-[232px] md:flex-col md:overflow-y-auto md:border-t-0 md:border-r">
          {slides.map((s, i) => (
            <button
              key={s.id}
              onClick={() => setSel(i)}
              aria-current={i === selIdx ? 'true' : undefined}
              className="group flex w-44 shrink-0 items-start gap-2 text-left md:w-full"
            >
              <span className={`num mt-1 w-4 text-right text-[11px] ${i === selIdx ? 'font-semibold text-ink' : 'text-ink-3'}`}>{i + 1}</span>
              <span
                className={`relative block aspect-[16/10] flex-1 overflow-hidden rounded-lg bg-canvas transition-shadow duration-200 ${
                  i === selIdx ? 'shadow-[0_0_0_2px_var(--cp-accent)]' : 'shadow-card group-hover:shadow-float'
                }`}
              >
                <SlideMini slide={s} />
                {allProblems[i].length > 0 && <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-warn" title={allProblems[i].join(', ')} />}
              </span>
            </button>
          ))}
          <div className="relative shrink-0 md:mt-1 md:pl-6" ref={addRef}>
            <button className="btn-secondary h-full w-36 md:w-full" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
              <Plus className="h-4 w-4" /> Add slide
            </button>
            {adding && (
              <div className="animate-pop absolute left-0 z-20 mt-2 w-[22rem] rounded-2xl bg-surface p-2 shadow-pop md:left-6 md:top-full" role="menu">
                {GROUPS.map((g) => (
                  <div key={g.name}>
                    <p className="eyebrow px-2.5 pt-2.5 pb-1.5">{g.name}</p>
                    <div className="grid grid-cols-2 gap-1">
                      {g.types.map((t) => {
                        const I = SLIDE_ICONS[t];
                        return (
                          <button key={t} role="menuitem" onClick={() => addSlide(t)} className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-surface-2">
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink"><I className="h-4 w-4" /></span>
                            <span className="min-w-0">
                              <span className="block truncate text-[14px] font-medium">{SLIDE_LABELS[t]}</span>
                              <span className="block truncate text-[12px] text-ink-2">{TYPE_HINT[t]}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button role="menuitem" onClick={() => { setAdding(false); setImporting(true); }} className="mt-1 flex w-full items-center gap-3 rounded-xl border-t border-line px-2.5 py-2.5 text-left transition-colors hover:bg-surface-2">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><WandSparkles className="h-4 w-4" /></span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium">Paste a quiz</span>
                    <span className="block text-[12px] text-ink-2">Questions, options and answers become slides</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Canvas */}
        <main className="min-h-0 flex-1 overflow-y-auto px-6 py-8 lg:px-12">
          {slide ? (
            <div className="mx-auto max-w-[900px]">
              <div
                key={`${slide.id}-${deck.theme}`}
                data-slide-theme={deck.theme}
                className="theme-bg animate-pop flex aspect-video flex-col justify-center overflow-hidden rounded-[22px] bg-canvas p-8 text-ink shadow-float sm:p-12"
              >
                <SlidePreview slide={slide} />
              </div>
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="t-footnote num">
                  Slide {selIdx + 1} of {slides.length}
                  {isInteractive(slide.type) && ` · ${slide.timer ? `${slide.timer} s` : 'no timer'}`}
                </span>
                <div className="inline-flex gap-0.5 rounded-xl bg-surface p-1 shadow-card">
                  <button className="btn-ghost btn-sm btn-icon w-8" onClick={() => move(-1)} disabled={selIdx === 0} aria-label="Move slide up"><ArrowUp className="h-4 w-4" /></button>
                  <button className="btn-ghost btn-sm btn-icon w-8" onClick={() => move(1)} disabled={selIdx === slides.length - 1} aria-label="Move slide down"><ArrowDown className="h-4 w-4" /></button>
                  <button className="btn-ghost btn-sm" onClick={duplicate}><Copy className="h-4 w-4" /> Duplicate</button>
                  <button className="btn-ghost btn-sm text-ink-2 hover:text-bad" onClick={remove}><Trash2 className="h-4 w-4" /> Delete</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid h-full place-items-center text-center text-ink-2">
              <div>
                <p className="mb-3">This presentation has no slides.</p>
                <button className="btn-primary" onClick={() => addSlide('mcq')}>Add a slide</button>
              </div>
            </div>
          )}
        </main>

        {/* Inspector */}
        {slide && <Inspector slide={slide} setSlide={setSlide} />}
      </div>
      {importing && (
        <ImportDialog
          mode="append"
          onClose={() => setImporting(false)}
          onDone={(r) => {
            update((p) => ({ ...p, slides: [...p.slides, ...r.slides] }));
            setImporting(false);
          }}
        />
      )}
    </div>
  );
}

function Inspector({ slide, setSlide }: { slide: Slide; setSlide: (p: Partial<Slide>) => void }) {
  const issues = problems(slide);
  return (
    <aside className="shrink-0 overflow-y-auto border-t border-line bg-surface md:w-[320px] md:border-t-0 md:border-l">
      <Section>
        <Field label="Slide type" htmlFor="type">
          <select id="type" className="input" value={slide.type} onChange={(e) => setSlide(changeType(slide, e.target.value as SlideType))}>
            {TYPE_ORDER.map((t) => <option key={t} value={t}>{SLIDE_LABELS[t]}</option>)}
          </select>
        </Field>
      </Section>

      <Section>
        <Field label={slide.type === 'heading' ? 'Title' : slide.type === 'image' ? 'Caption' : 'Question'} htmlFor="q">
          <textarea
            id="q" rows={3} maxLength={300} className="input resize-none"
            placeholder={slide.type === 'heading' ? 'Section title' : slide.type === 'image' ? 'Optional, shown under the image' : 'What do you want to ask?'}
            value={slide.question} onChange={(e) => setSlide({ question: e.target.value })}
          />
        </Field>
        {slide.type === 'heading' && (
          <Field label="Text" htmlFor="body">
            <textarea id="body" rows={5} maxLength={1000} className="input resize-none" placeholder="Optional paragraph or bullet points"
              value={slide.body ?? ''} onChange={(e) => setSlide({ body: e.target.value })} />
          </Field>
        )}
        {slide.type === 'image' && <ImagePicker url={slide.imageUrl ?? ''} onChange={(imageUrl) => setSlide({ imageUrl })} />}
      </Section>

      {(slide.type === 'mcq' || slide.type === 'quiz') && (
        <Section>
          <ListEditor
            label={isMulti(slide) ? 'Options · tick every correct one' : isScored(slide) ? 'Options · tick the correct one' : 'Options'}
            items={slide.options} min={2} max={8} placeholder={(i) => `Option ${i + 1}`}
            marker={(i) =>
              isMulti(slide) ? (
                <input type="checkbox" aria-label={`Option ${letter(i)} is correct`} className="h-4 w-4 accent-[var(--cp-good)]"
                  checked={(slide.corrects ?? []).includes(i)}
                  onChange={(e) => {
                    const corrects = (e.target.checked ? [...(slide.corrects ?? []), i] : (slide.corrects ?? []).filter((c) => c !== i)).sort((a, b) => a - b);
                    setSlide({ corrects, correct: corrects[0] ?? 0 });
                  }} />
              ) : isScored(slide) ? (
                <input type="radio" name="correct" aria-label={`Option ${letter(i)} is correct`} className="h-4 w-4 accent-[var(--cp-good)]"
                  checked={slide.correct === i} onChange={() => setSlide({ correct: i })} />
              ) : (
                <span className="num grid h-6 w-6 shrink-0 place-items-center rounded-md text-[11px] font-semibold text-white" style={{ background: optionColor(i) }}>{letter(i)}</span>
              )
            }
            onChange={(options, removed) => {
              const c = slide.correct;
              const correct = typeof c === 'number' && removed !== undefined ? (c === removed ? 0 : c > removed ? c - 1 : c) : c;
              const corrects = removed !== undefined ? (slide.corrects ?? []).filter((x) => x !== removed).map((x) => (x > removed ? x - 1 : x)) : slide.corrects;
              setSlide({ options, correct: isMulti(slide) ? (corrects?.[0] ?? 0) : correct, corrects });
            }}
          />
          {slide.type === 'quiz' && (
            <div className="flex items-start justify-between gap-4 rounded-xl bg-surface-2 p-3.5">
              <div>
                <p className="text-[14px] font-medium">Select all that apply</p>
                <p className="mt-1 text-[12px] leading-snug text-ink-2">
                  {slide.multi ? 'Several options are correct. Students pick every one and must match the set exactly to score.' : 'One option is correct.'}
                </p>
              </div>
              <Switch label="Select all that apply" checked={!!slide.multi}
                onChange={(on) => setSlide(on ? { multi: true, corrects: typeof slide.correct === 'number' ? [slide.correct] : [] } : { multi: undefined, corrects: undefined, correct: slide.corrects?.[0] ?? slide.correct ?? 0 })} />
            </div>
          )}
          {slide.type === 'mcq' && (
            <div className="flex items-start justify-between gap-4 rounded-xl bg-surface-2 p-3.5">
              <div>
                <p className="text-[14px] font-medium">Grade this question</p>
                <p className="mt-1 text-[12px] leading-snug text-ink-2">
                  {isScored(slide) ? 'Has a correct answer and earns points, like a quiz.' : 'A poll: no right answer, no points.'}
                </p>
              </div>
              <Switch label="Grade this question" checked={isScored(slide)} onChange={(on) => setSlide({ correct: on ? 0 : undefined, speedBonus: on ? (slide.speedBonus ?? true) : undefined })} />
            </div>
          )}
        </Section>
      )}

      {slide.type === 'tf' && (
        <Section>
          <Field label="Correct answer">
            <Segmented label="Correct answer" value={slide.correct ?? 0} onChange={(correct) => setSlide({ correct })}
              options={[{ value: 0, label: 'True' }, { value: 1, label: 'False' }]} />
          </Field>
        </Section>
      )}

      {slide.type === 'rank' && (
        <Section>
          <ListEditor label={slide.graded ? 'Items · in the correct order, first to last' : 'Items to rank'} items={slide.options} min={2} max={8} placeholder={(i) => `Item ${i + 1}`} onChange={(options) => setSlide({ options })} reorder />
          <div className="flex items-start justify-between gap-4 rounded-xl bg-surface-2 p-3.5">
            <div>
              <p className="text-[14px] font-medium">Grade this question</p>
              <p className="mt-1 text-[12px] leading-snug text-ink-2">
                {slide.graded ? 'The order above is the answer: use the arrows to arrange it. Students see the items shuffled and score for the exact order.' : 'A poll: students rank by preference, no points.'}
              </p>
            </div>
            <Switch label="Grade this question" checked={!!slide.graded} onChange={(on) => setSlide({ graded: on ? true : undefined, speedBonus: on ? (slide.speedBonus ?? true) : undefined, timer: on && !slide.timer ? 30 : slide.timer })} />
          </div>
        </Section>
      )}

      {slide.type === 'scale' && (
        <Section>
          <ListEditor label="Statements to rate" items={slide.options} min={1} max={6} placeholder={(i) => `Statement ${i + 1}`} onChange={(options) => setSlide({ options })} />
          <Field label="Scale">
            <Segmented label="Scale" value={slide.scaleMax ?? 5} onChange={(v) => setSlide({ scaleMax: v as 5 | 10 })}
              options={[{ value: 5, label: '1 to 5' }, { value: 10, label: '1 to 10' }]} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Low label" htmlFor="lo">
              <input id="lo" className="input" maxLength={40} value={slide.scaleLabels?.[0] ?? ''}
                onChange={(e) => setSlide({ scaleLabels: [e.target.value, slide.scaleLabels?.[1] ?? ''] })} />
            </Field>
            <Field label="High label" htmlFor="hi">
              <input id="hi" className="input" maxLength={40} value={slide.scaleLabels?.[1] ?? ''}
                onChange={(e) => setSlide({ scaleLabels: [slide.scaleLabels?.[0] ?? '', e.target.value] })} />
            </Field>
          </div>
        </Section>
      )}

      {slide.type === 'type' && (
        <Section>
          <ListEditor label="Accepted answers" items={slide.accepted ?? ['']} min={1} max={8}
            placeholder={(i) => (i === 0 ? 'Correct answer' : 'Another accepted spelling')} onChange={(accepted) => setSlide({ accepted })} />
          <p className="text-[12px] leading-snug text-ink-3">Capitals, accents, spaces and punctuation are ignored when matching.</p>
        </Section>
      )}

      {slide.type === 'ynm' && (
        <Section>
          <p className="t-footnote">Students answer Yes, No or Maybe.</p>
        </Section>
      )}

      {slide.type === 'draw' && (
        <Section>
          <p className="t-footnote">Students draw on their phone with two colours. The projector shows every sketch as a mosaic; tap one to enlarge it.</p>
        </Section>
      )}

      {isScored(slide) && (
        <Section>
          <Field label="Explanation" hint="Shown on each student's phone right after the reveal. One or two sentences.">
            <textarea id="explanation" rows={3} maxLength={240} className="input resize-none" placeholder="Why this is the answer"
              value={slide.explanation ?? ''} onChange={(e) => setSlide({ explanation: e.target.value })} />
          </Field>
        </Section>
      )}

      {isInteractive(slide.type) && (
        <Section title="Presentation">
          {isChoice(slide.type) && (
            <Field label="Results chart">
              <Segmented label="Results chart" value={slide.chart ?? 'bars'} onChange={(chart) => setSlide({ chart })}
                options={[{ value: 'bars', label: 'Bars' }, { value: 'dots', label: 'Dots' }]} />
            </Field>
          )}
          <Field label="Timer" hint={slide.timer ? 'Voting closes automatically.' : 'You close voting yourself.'}>
            <Segmented label="Timer" value={slide.timer} onChange={(timer) => setSlide({ timer })}
              options={[{ value: 0, label: 'Off' }, { value: 10, label: '10 s' }, { value: 20, label: '20 s' }, { value: 30, label: '30 s' }, { value: 60, label: '60 s' }]} />
          </Field>
          {isScored(slide) && (
            <Field
              label="Score allocation"
              hint={slide.speedBonus !== false ? '1000 points for an instant correct answer, down to 500 at the end of the timer.' : 'Every correct answer gets 1000 points, however fast.'}
            >
              <Segmented
                label="Score allocation"
                value={slide.speedBonus !== false ? 'time' : 'fixed'}
                onChange={(v) => setSlide({ speedBonus: v === 'time' })}
                options={[
                  { value: 'time', label: <span className="inline-flex items-center gap-1"><Zap className="h-3.5 w-3.5" /> Time-based</span> },
                  { value: 'fixed', label: 'Fixed points' },
                ]}
              />
            </Field>
          )}
        </Section>
      )}

      {issues.length > 0 && (
        <Section>
          <ul className="space-y-1 rounded-xl bg-warn-soft p-3.5 text-[13px] text-warn">
            {issues.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </Section>
      )}
    </aside>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="space-y-4 border-b border-line p-5 last:border-b-0">
      {title && <p className="eyebrow">{title}</p>}
      {children}
    </div>
  );
}

function ListEditor({
  label, items, min, max, placeholder, onChange, marker, reorder,
}: {
  label: string;
  items: string[];
  min: number;
  max: number;
  placeholder: (i: number) => string;
  onChange: (items: string[], removedIndex?: number) => void;
  marker?: (i: number) => ReactNode;
  /** Show move up/down buttons (when the order of the lines matters). */
  reorder?: boolean;
}) {
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div>
      <span className="label">{label}</span>
      <div className="space-y-2">
        {items.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            {marker?.(i)}
            <input className="input" maxLength={120} placeholder={placeholder(i)} value={o}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
            {reorder && (
              <span className="flex shrink-0 flex-col">
                <button className="btn-ghost btn-icon h-5 w-7 rounded-md text-ink-3" disabled={i === 0} aria-label={`Move line ${i + 1} up`} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                <button className="btn-ghost btn-icon h-5 w-7 rounded-md text-ink-3" disabled={i === items.length - 1} aria-label={`Move line ${i + 1} down`} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
              </span>
            )}
            <button className="btn-ghost btn-sm btn-icon w-8 text-ink-3" disabled={items.length <= min} aria-label={`Remove line ${i + 1}`}
              onClick={() => onChange(items.filter((_, j) => j !== i), i)}><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      {items.length < max && (
        <button className="btn-ghost btn-sm mt-2 -ml-2" onClick={() => onChange([...items, ''])}><Plus className="h-4 w-4" /> Add</button>
      )}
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
      <label className="flex h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-surface-2 text-[13px] text-ink-2 transition-colors hover:bg-surface-3">
        <ImagePlus className="h-5 w-5" />
        {busy ? 'Processing…' : url ? 'Replace image' : 'Upload an image'}
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-ink-3" />
          <input className="input pl-9" placeholder="or paste an https:// link" value={link} onChange={(e) => setLink(e.target.value)} />
        </div>
        <button className="btn-secondary" disabled={!/^https:\/\/\S+$/.test(link)} onClick={() => onChange(link)}>Use</button>
      </div>
      {url && <button className="btn-ghost btn-sm -ml-2 text-bad" onClick={() => { onChange(''); setLink(''); }}>Remove image</button>}
      {err && <p className="text-[13px] text-bad">{err}</p>}
    </div>
  );
}

/** Full-size preview of a slide inside the editor canvas. */
function SlidePreview({ slide }: { slide: Slide }) {
  if (slide.type === 'heading')
    return (
      <div>
        <h2 className="t-hero text-[clamp(1.5rem,3.5vw,2.75rem)] text-balance">{slide.question || <span className="text-ink-3">Title</span>}</h2>
        {slide.body && <p className="mt-5 max-w-2xl whitespace-pre-line text-[clamp(.9rem,1.6vw,1.25rem)] leading-relaxed text-ink-2">{slide.body}</p>}
      </div>
    );
  if (slide.type === 'image')
    return slide.imageUrl ? (
      <figure className="flex h-full flex-col items-center justify-center gap-3">
        <img src={slide.imageUrl} alt={slide.question || 'Slide image'} className="max-h-[85%] max-w-full rounded-lg object-contain" />
        {slide.question && <figcaption className="text-center text-ink-2">{slide.question}</figcaption>}
      </figure>
    ) : (
      <p className="text-center text-ink-3">Add an image in the panel on the right</p>
    );
  const Icon = SLIDE_ICONS[slide.type];
  return (
    <>
      <p className="eyebrow mb-3 flex items-center gap-1.5"><Icon className="h-3 w-3" /> {isScored(slide) ? 'Quiz' : SLIDE_LABELS[slide.type]}</p>
      <h2 className="t-hero mb-6 text-[clamp(1.25rem,2.8vw,2.25rem)] leading-[1.12] text-balance">{slide.question || <span className="text-ink-3">Your question</span>}</h2>
      {slide.type === 'type' || slide.type === 'draw' ? (
        <div className="rounded-xl border border-dashed border-line-strong p-5 text-center text-ink-3">
          {slide.type === 'draw' ? 'Students sketch their answer on their phone' : 'Students type their answer on their phone'}
        </div>
      ) : slide.type === 'scale' ? (
        <div className="space-y-3">
          {slide.options.map((o, i) => (
            <div key={i} className="flex items-center justify-between gap-4 rounded-lg bg-surface px-4 py-2.5 shadow-card">
              <span className="text-[15px] font-medium">{o || <span className="text-ink-3">Statement {i + 1}</span>}</span>
              <span className="num text-[13px] text-ink-3">1 – {slide.scaleMax ?? 5}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className={`grid gap-2.5 ${slide.type === 'rank' ? '' : 'sm:grid-cols-2'}`}>
          {displayOrder(slide).map((i, pos) => (
            <div key={i} className="flex items-center gap-3 rounded-xl bg-surface px-3.5 py-3 shadow-card">
              <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-md text-[13px] font-semibold text-white" style={{ background: optionColor(i) }}>
                {slide.type === 'rank' ? (slide.graded ? '•' : pos + 1) : letter(i)}
              </span>
              <span className="truncate text-[15px] font-medium">{slide.options[i] || <span className="text-ink-3">{slide.type === 'rank' ? `Item ${i + 1}` : `Option ${i + 1}`}</span>}</span>
              {isScored(slide) && correctSet(slide).includes(i) && <Check className="ml-auto h-4 w-4 text-good" strokeWidth={2.5} />}
            </div>
          ))}
          {slide.type === 'rank' && slide.graded && <p className="t-footnote text-ink-3">Shown shuffled on the screen and phones. The answer is the order in the list on the right.</p>}
        </div>
      )}
    </>
  );
}

/** Filmstrip thumbnail: enough to recognise the slide, drawn with CSS rather than scaled HTML. */
function SlideMini({ slide }: { slide: Slide }) {
  const Icon = SLIDE_ICONS[slide.type];
  const rows = slide.type === 'image' || slide.type === 'draw' ? 0 : slide.type === 'type' ? 1 : Math.min(slide.options.length, 4);
  return (
    <span className="flex h-full flex-col p-2.5">
      <span className="flex items-center gap-1 text-[8px] font-semibold uppercase tracking-wider text-ink-3"><Icon className="h-2.5 w-2.5" />{SLIDE_LABELS[slide.type]}</span>
      <span className="mt-1 line-clamp-2 text-[10.5px] leading-tight font-semibold tracking-tight text-ink">{slide.question || <span className="text-ink-3">Untitled</span>}</span>
      <span className="mt-auto flex flex-col gap-[3px]">
        {(slide.type === 'image' || slide.type === 'draw') && <span className="h-6 w-full rounded-sm bg-surface-3" />}
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} className="flex items-center gap-1">
            {slide.type !== 'type' && slide.type !== 'scale' && <span className="h-1.5 w-1.5 rounded-sm" style={{ background: optionColor(i) }} />}
            <span className="h-1.5 flex-1 rounded-sm bg-surface-3" style={{ width: `${70 - i * 12}%` }} />
          </span>
        ))}
      </span>
    </span>
  );
}
