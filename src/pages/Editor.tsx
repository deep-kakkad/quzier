import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Copy, ImagePlus, Link2, Play, Plus, Share2, Trash2, WandSparkles, X, Zap } from 'lucide-react';
import { api } from '../lib/api';
import { optionColor, letter } from '../lib/colors';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { Fact, Field, Segmented, Stepper, Switch, useDialog } from '../components/ui';
import ThemePicker from '../components/ThemePicker';
import SharePanel from '../components/SharePanel';
import PublicPanel from '../components/PublicPanel';
import { Menu } from '../components/ui';
import ImportDialog from '../components/ImportDialog';
import { BUZZ_SECONDS, buzzSeconds } from '../../shared/buzzer';
import { correctSet, displayOrder, isMulti,
  DEFAULT_POINTS,
  MAX_IMAGE_CHARS,
  POINT_CHOICES,
  TIMER_CHOICES,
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

const TYPE_ORDER: SlideType[] = ['mcq', 'ynm', 'scale', 'rank', 'draw', 'quiz', 'tf', 'type', 'buzz', 'heading', 'image'];
const TYPE_HINT: Record<SlideType, string> = {
  mcq: 'Pick one option',
  ynm: 'Quick opinion',
  scale: 'Rate statements',
  rank: 'Put items in order, optionally graded',
  quiz: 'One or more correct answers',
  tf: 'True or false',
  type: 'Students type it',
  buzz: 'First to buzz answers',
  draw: 'Students sketch it',
  heading: 'Title and text',
  image: 'Picture with caption',
};
const GROUPS: { name: string; types: SlideType[] }[] = [
  { name: 'Polls', types: ['mcq', 'ynm', 'scale', 'rank', 'draw'] },
  { name: 'Quiz · scored', types: ['quiz', 'tf', 'type', 'buzz'] },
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
    ...(base.accepted && s.accepted?.some((a) => a.trim()) && { accepted: s.accepted }),
    timer: type === 'buzz' ? 0 : isQuiz(type) && (!isQuiz(s.type) || s.type === 'buzz') ? base.timer : isInteractive(type) ? s.timer : 0,
    correct: type === 'quiz' || type === 'tf' ? Math.min(s.correct ?? 0, options.length - 1) : type === 'mcq' && typeof s.correct === 'number' ? Math.min(s.correct, options.length - 1) : undefined,
    multi: type === 'quiz' && s.multi ? true : undefined,
    graded: type === 'rank' && s.graded ? true : undefined,
    corrects: type === 'quiz' && s.multi ? (s.corrects ?? []).filter((c) => c < options.length) : undefined,
    chart: base.chart ? (s.chart ?? base.chart) : undefined,
    points: s.points,
    speedBonus: type === 'buzz' ? undefined : isQuiz(type) ? (s.speedBonus ?? true) : type === 'mcq' || type === 'rank' ? s.speedBonus : undefined,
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
  if ((s.type === 'type' || (s.type === 'buzz' && s.answerBy === 'phone')) && !(s.accepted ?? []).some((a) => a.trim())) out.push('Add the correct answer');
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
  const [touched, setTouched] = useState(false); // the first edit; before it, "Saved" sits still
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<Presentation | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [addAt, setAddAt] = useState({ left: 0, top: 0, maxHeight: 0 });
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    api<Presentation>(`/presentations/${id}`).then((p) => {
      setDeck(p);
      latest.current = p;
    });
  }, [id]);

  /** The slide list scrolls, so the menu floats above the page: beside the button on a computer, below it on a phone. */
  const toggleAdd = () => {
    const r = addRef.current?.querySelector('button')?.getBoundingClientRect();
    if (r) {
      const HEIGHT = 570;
      const beside = window.innerWidth >= 768;
      const top = Math.max(12, Math.min(beside ? r.top : r.bottom + 8, window.innerHeight - HEIGHT - 12));
      setAddAt({ left: beside ? r.right + 12 : Math.max(12, Math.min(r.left, window.innerWidth - 380)), top, maxHeight: window.innerHeight - top - 12 });
    }
    setAdding((a) => !a);
  };

  useEffect(() => {
    if (!adding) return;
    const close = (e: MouseEvent) => !addRef.current?.contains(e.target as Node) && !addMenuRef.current?.contains(e.target as Node) && setAdding(false);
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
    setTouched(true);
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
      <header className="relative z-20 flex h-20 shrink-0 items-center gap-2 px-4">
        <Link to="/" className="btn-secondary btn-icon" aria-label="Back to dashboard"><ArrowLeft className="h-4 w-4" /></Link>
        <input
          aria-label="Presentation title"
          className="h-12 min-w-0 flex-1 rounded-full bg-transparent px-1 text-[17px] sm:px-4 sm:text-[20px] font-semibold tracking-[-0.02em] transition-colors hover:bg-ink/[0.05] focus:bg-surface focus:outline-none"
          value={deck.title}
          onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
        />
        {/* Saves by itself; the button shows where it is, and can be pressed to save now or retry. */}
        <button
          key={status === 'saved' ? 'saved' : 'pending'}
          type="button"
          onClick={() => { clearTimeout(saveTimer.current); save(); }}
          aria-live="polite"
          className={`hidden min-w-[7rem] sm:inline-flex ${status === 'saved' ? `btn-done ${touched ? 'animate-done' : ''}` : status === 'error' ? 'btn bg-bad-soft text-bad' : 'btn-secondary'}`}
        >
          {status === 'saved' && <Check className="h-4 w-4" strokeWidth={2.75} />}
          <span>{status === 'saved' ? 'Saved' : status === 'error' ? 'Retry save' : 'Saving…'}</span>
        </button>
        <ThemePicker value={deck.theme} onChange={(theme) => update((p) => ({ ...p, theme }))} />
        <Menu button={<button className="btn-secondary max-sm:w-12 max-sm:px-0" aria-haspopup="dialog" aria-label="Share"><Share2 className="h-4 w-4" /> <span className="hidden sm:inline">Share</span></button>}>
          <div className="max-h-[calc(100dvh-110px)] overflow-y-auto" onClick={(e) => e.stopPropagation()}><SharePanel presentationId={deck.id} /><div className="mx-4 border-t hairline" /><PublicPanel presentationId={deck.id} /></div>
        </Menu>
        <button className="btn-primary max-sm:w-12 max-sm:px-0" onClick={present} disabled={starting || slides.length === 0} aria-label="Present">
          <Play className="h-3.5 w-3.5 fill-current" /> <span className="hidden sm:inline">Present</span>
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4 md:flex-row md:overflow-visible">
        {/* Filmstrip */}
        <aside className="flex shrink-0 gap-3 overflow-x-auto rounded-3xl bg-surface p-3 md:w-[232px] md:flex-col md:overflow-y-auto">
          {slides.map((s, i) => (
            <button
              key={s.id}
              onClick={() => setSel(i)}
              aria-current={i === selIdx ? 'true' : undefined}
              className="group flex w-52 shrink-0 items-start gap-2 text-left md:w-full"
            >
              <span className={`num mt-1 w-4 text-right text-[12px] ${i === selIdx ? 'font-semibold text-ink' : 'text-ink-3'}`}>{i + 1}</span>
              <span
                className={`relative block aspect-[16/10] flex-1 overflow-hidden rounded-2xl bg-surface-2 transition-shadow duration-200 ${
                  i === selIdx ? 'shadow-[0_0_0_2.5px_var(--cp-ink)]' : 'group-hover:shadow-[0_0_0_2.5px_var(--cp-surface-3)]'
                }`}
              >
                <SlideMini slide={s} />
                {allProblems[i].length > 0 && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-bad" title={allProblems[i].join(', ')} />}
              </span>
            </button>
          ))}
          <div className="relative shrink-0 md:mt-1 md:pl-6" ref={addRef}>
            <button className="btn-ghost h-full w-36 md:h-12 md:w-full" onClick={toggleAdd} aria-expanded={adding}>
              <Plus className="h-4 w-4" /> Add slide
            </button>
            {adding && createPortal(
              <div ref={addMenuRef} className="animate-pop fixed z-40 w-[23rem] max-w-[calc(100vw-24px)] overflow-y-auto rounded-3xl bg-surface p-2 shadow-pop" style={addAt} role="menu">
                {GROUPS.map((g) => (
                  <div key={g.name}>
                    <p className="eyebrow px-2.5 pt-2.5 pb-1.5">{g.name}</p>
                    <div className="grid grid-cols-2 gap-1">
                      {g.types.map((t) => {
                        const I = SLIDE_ICONS[t];
                        return (
                          <button key={t} role="menuitem" onClick={() => addSlide(t)} className="flex items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-surface-2">
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink"><I className="h-4 w-4" /></span>
                            <span className="min-w-0">
                              <span className="block truncate text-[15px] font-semibold">{SLIDE_LABELS[t]}</span>
                              <span className="block truncate text-[13px] text-ink-2">{TYPE_HINT[t]}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button role="menuitem" onClick={() => { setAdding(false); setImporting(true); }} className="mt-1 flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-surface-2">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-on-accent"><WandSparkles className="h-4 w-4" /></span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">Paste a quiz</span>
                    <span className="block text-[13px] text-ink-2">Questions, options and answers become slides</span>
                  </span>
                </button>
              </div>,
              document.body,
            )}
          </div>
        </aside>

        {/* Canvas */}
        <main className="shrink-0 md:min-h-0 md:shrink md:flex-1 md:overflow-y-auto md:px-2 lg:px-6">
          {slide ? (
            <div className="mx-auto max-w-[900px]">
              <div
                key={`${slide.id}-${deck.theme}`}
                data-slide-theme={deck.theme}
                className="theme-bg animate-pop flex min-h-48 flex-col justify-center overflow-hidden rounded-[28px] bg-surface p-6 sm:aspect-video sm:min-h-0 text-ink sm:p-12 [&:not([data-slide-theme=paper])]:bg-canvas"
              >
                <SlidePreview slide={slide} />
              </div>
              <div className="mt-5 flex items-center justify-between gap-3 px-1">
                <div className="flex gap-4 whitespace-nowrap sm:gap-8">
                  <Fact label="Slide">{selIdx + 1} of {slides.length}</Fact>
                  {isInteractive(slide.type) && <Fact label="Time">{slide.type === 'buzz' ? `${buzzSeconds(slide)} s to answer` : slide.timer ? `${slide.timer} s` : 'No limit'}</Fact>}
                  {isScored(slide) && <Fact label="Points">{(slide.points ?? DEFAULT_POINTS).toLocaleString()}</Fact>}
                </div>
                <div className="flex gap-1 sm:gap-2">
                  <button className="icon-btn" onClick={() => move(-1)} disabled={selIdx === 0} aria-label="Move slide up" title="Move up"><ArrowUp className="h-4 w-4" /></button>
                  <button className="icon-btn" onClick={() => move(1)} disabled={selIdx === slides.length - 1} aria-label="Move slide down" title="Move down"><ArrowDown className="h-4 w-4" /></button>
                  <button className="icon-btn" onClick={duplicate} aria-label="Duplicate slide" title="Duplicate"><Copy className="h-4 w-4" /></button>
                  <button className="icon-btn hover:bg-bad-soft hover:text-bad" onClick={remove} aria-label="Delete slide" title="Delete"><Trash2 className="h-4 w-4" /></button>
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
    <aside className="flex shrink-0 flex-col gap-4 rounded-3xl md:w-[348px] md:overflow-y-auto">
      <Section>
        <div>
          <span className="label" id="type-label">Slide type</span>
          <div role="radiogroup" aria-labelledby="type-label" className="flex flex-wrap gap-1.5">
            {TYPE_ORDER.map((t) => {
              const I = SLIDE_ICONS[t];
              const on = slide.type === t;
              return (
                <button key={t} type="button" role="radio" aria-checked={on} title={TYPE_HINT[t]} className="pick px-3" onClick={() => !on && setSlide(changeType(slide, t))}>
                  <I className="h-3.5 w-3.5" />{SLIDE_LABELS[t]}
                </button>
              );
            })}
          </div>
        </div>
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
                <input type="checkbox" aria-label={`Option ${letter(i)} is correct`} className="mark"
                  checked={(slide.corrects ?? []).includes(i)}
                  onChange={(e) => {
                    const corrects = (e.target.checked ? [...(slide.corrects ?? []), i] : (slide.corrects ?? []).filter((c) => c !== i)).sort((a, b) => a - b);
                    setSlide({ corrects, correct: corrects[0] ?? 0 });
                  }} />
              ) : isScored(slide) ? (
                <input type="radio" name="correct" aria-label={`Option ${letter(i)} is correct`} className="mark"
                  checked={slide.correct === i} onChange={() => setSlide({ correct: i })} />
              ) : (
                <span className="num grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-[14px] font-semibold text-on-opt" style={{ background: optionColor(i) }}>{letter(i)}</span>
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
            <div className="flex items-start justify-between gap-4 rounded-2xl bg-surface-2 p-4">
              <div>
                <p className="text-[15px] font-semibold">Select all that apply</p>
                <p className="mt-1 text-[13px] leading-snug text-ink-2">
                  {slide.multi ? 'Several options are correct. Students pick every one and must match the set exactly to score.' : 'One option is correct.'}
                </p>
              </div>
              <Switch label="Select all that apply" checked={!!slide.multi}
                onChange={(on) => setSlide(on ? { multi: true, corrects: typeof slide.correct === 'number' ? [slide.correct] : [] } : { multi: undefined, corrects: undefined, correct: slide.corrects?.[0] ?? slide.correct ?? 0 })} />
            </div>
          )}
          {slide.type === 'mcq' && (
            <div className="flex items-start justify-between gap-4 rounded-2xl bg-surface-2 p-4">
              <div>
                <p className="text-[15px] font-semibold">Grade this question</p>
                <p className="mt-1 text-[13px] leading-snug text-ink-2">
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
          <div className="flex items-start justify-between gap-4 rounded-2xl bg-surface-2 p-4">
            <div>
              <p className="text-[15px] font-semibold">Grade this question</p>
              <p className="mt-1 text-[13px] leading-snug text-ink-2">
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

      {slide.type === 'buzz' && <BuzzOptions slide={slide} setSlide={setSlide} />}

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

      {isInteractive(slide.type) && slide.type !== 'buzz' && (
        <Section title="Presentation">
          {isChoice(slide.type) && (
            <Field label="Results chart">
              <Segmented label="Results chart" value={slide.chart ?? 'bars'} onChange={(chart) => setSlide({ chart })}
                options={[{ value: 'bars', label: 'Bars' }, { value: 'dots', label: 'Dots' }]} />
            </Field>
          )}
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[15px] font-semibold">Time</p>
              <p className="mt-0.5 text-[13px] leading-snug text-ink-2">{slide.timer ? 'Closes by itself' : 'You close voting'}</p>
            </div>
            <Stepper label="Timer" value={slide.timer} steps={TIMER_CHOICES} format={(v) => (v ? `${v} s` : 'Off')} onChange={(timer) => setSlide({ timer })} />
          </div>
          {isScored(slide) && (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[15px] font-semibold">Points</p>
                <p className="mt-0.5 text-[13px] leading-snug text-ink-2">For a right answer</p>
              </div>
              <Stepper label="Points" value={slide.points ?? DEFAULT_POINTS} steps={POINT_CHOICES} format={(v) => v.toLocaleString()} onChange={(points) => setSlide({ points: points === DEFAULT_POINTS ? undefined : points })} />
            </div>
          )}
          {isScored(slide) && (
            <Field
              label="Score allocation"
              hint={slide.speedBonus !== false ? `${(slide.points ?? DEFAULT_POINTS).toLocaleString()} for an instant right answer, down to ${((slide.points ?? DEFAULT_POINTS) / 2).toLocaleString()} at the end.` : `Every right answer gets ${(slide.points ?? DEFAULT_POINTS).toLocaleString()}, however fast.`}
            >
              <Segmented
                label="Score allocation"
                value={slide.speedBonus !== false ? 'time' : 'fixed'}
                onChange={(v) => setSlide({ speedBonus: v === 'time' })}
                options={[
                  { value: 'time', label: <span className="flex items-center justify-center gap-1"><Zap className="h-3.5 w-3.5" /> Time-based</span> },
                  { value: 'fixed', label: 'Fixed points' },
                ]}
              />
            </Field>
          )}
        </Section>
      )}

      {issues.length > 0 && (
        <Section>
          <ul className="space-y-1 rounded-2xl bg-bad-soft p-4 text-[14px] font-semibold text-bad">
            {issues.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </Section>
      )}
    </aside>
  );
}

/** Buzzer questions: the answer, and the rules for this one question. */
function BuzzOptions({ slide, setSlide }: { slide: Slide; setSlide: (p: Partial<Slide>) => void }) {
  const typed = slide.answerBy === 'phone';
  return (
    <>
      <Section>
        {typed ? (
          <>
            <ListEditor label="Accepted answers" items={slide.accepted ?? ['']} min={1} max={8}
              placeholder={(i) => (i === 0 ? 'Correct answer' : 'Another accepted spelling')} onChange={(accepted) => setSlide({ accepted })} />
            <p className="text-[12px] leading-snug text-ink-3">Capitals, accents, spaces and punctuation are ignored when matching.</p>
          </>
        ) : (
          <Field label="Answer" htmlFor="buzz-answer" hint="Stays hidden until someone gets it right or you show it.">
            <input id="buzz-answer" className="input" maxLength={60} placeholder="Correct answer" value={slide.accepted?.[0] ?? ''}
              onChange={(e) => setSlide({ accepted: [e.target.value, ...(slide.accepted ?? []).slice(1)] })} />
          </Field>
        )}
      </Section>
      <Section title="Buzzer rules">
        <Row title="Points" text="For the first right answer">
          <Stepper label="Points" value={slide.points ?? DEFAULT_POINTS} steps={POINT_CHOICES} format={(v) => v.toLocaleString()} onChange={(points) => setSlide({ points: points === DEFAULT_POINTS ? undefined : points })} />
        </Row>
        <Row title="Time to answer" text={typed ? 'Starts on their turn' : 'Starts on their turn. You still decide'}>
          <Stepper label="Time to answer" value={buzzSeconds(slide)} steps={BUZZ_SECONDS} format={(v) => `${v} s`} onChange={(answerTime) => setSlide({ answerTime })} />
        </Row>
        <Field label="How they answer" hint={typed ? 'Typed on their phone and marked for you. No answer in time counts as wrong.' : 'You mark it right or wrong from your screen.'}>
          <Segmented label="How they answer" value={slide.answerBy ?? 'voice'} onChange={(answerBy) => setSlide({ answerBy })}
            options={[{ value: 'voice', label: 'Out loud' }, { value: 'phone', label: 'On phone' }]} />
        </Field>
        <Field label="After a wrong answer" hint={slide.afterWrong === 'again' ? 'The line is cleared and everyone else buzzes again.' : 'The turn passes down the line.'}>
          <Segmented label="After a wrong answer" value={slide.afterWrong ?? 'next'} onChange={(afterWrong) => setSlide({ afterWrong })}
            options={[{ value: 'next', label: 'Next in line' }, { value: 'again', label: 'Buzz again' }]} />
        </Field>
        <Field label="A wrong answer costs" hint={slide.wrongCost === 'half' || slide.wrongCost === 'all' ? `Takes ${((slide.points ?? DEFAULT_POINTS) / (slide.wrongCost === 'half' ? 2 : 1)).toLocaleString()} off their score, which can go below zero.` : undefined}>
          <Segmented label="A wrong answer costs" value={slide.wrongCost ?? 'none'} onChange={(wrongCost) => setSlide({ wrongCost })}
            options={[{ value: 'none', label: 'Nothing' }, { value: 'half', label: 'Half' }, { value: 'all', label: 'All points' }]} />
        </Field>
        <Row title="Winner sits out the next one" text="Gives others a chance on the next buzzer question">
          <Switch label="Winner sits out the next one" checked={!!slide.winnerSitsOut} onChange={(on) => setSlide({ winnerSitsOut: on || undefined })} />
        </Row>
      </Section>
    </>
  );
}

function Row({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-[15px] font-semibold">{title}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-ink-2">{text}</p>
      </div>
      {children}
    </div>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="shrink-0 space-y-5 rounded-3xl bg-surface p-5">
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
              <span className="flex shrink-0 flex-col gap-1">
                <button className="grid h-[22px] w-8 place-items-center rounded-full bg-ink/[0.06] transition-colors hover:bg-ink/[0.12] disabled:opacity-30" disabled={i === 0} aria-label={`Move line ${i + 1} up`} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                <button className="grid h-[22px] w-8 place-items-center rounded-full bg-ink/[0.06] transition-colors hover:bg-ink/[0.12] disabled:opacity-30" disabled={i === items.length - 1} aria-label={`Move line ${i + 1} down`} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
              </span>
            )}
            <button className="icon-btn icon-btn-sm" disabled={items.length <= min} aria-label={`Remove line ${i + 1}`}
              onClick={() => onChange(items.filter((_, j) => j !== i), i)}><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      {items.length < max && (
        <button className="btn-ghost btn-sm mt-3" onClick={() => onChange([...items, ''])}><Plus className="h-4 w-4" /> Add</button>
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
      <label className="flex h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface-2 text-[14px] font-semibold text-ink-2 transition-colors hover:bg-surface-3">
        <ImagePlus className="h-5 w-5" />
        {busy ? 'Processing…' : url ? 'Replace image' : 'Upload an image'}
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute top-4 left-4 h-4 w-4 text-ink-3" />
          <input className="input pl-10" placeholder="or paste an https:// link" value={link} onChange={(e) => setLink(e.target.value)} />
        </div>
        <button className="btn-ghost" disabled={!/^https:\/\/\S+$/.test(link)} onClick={() => onChange(link)}>Use</button>
      </div>
      {url && <button className="btn-ghost btn-sm text-bad" onClick={() => { onChange(''); setLink(''); }}>Remove image</button>}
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
      <p className="eyebrow mb-3 flex items-center gap-1.5"><Icon className="h-3 w-3" /> {isScored(slide) && slide.type !== 'buzz' ? 'Quiz' : SLIDE_LABELS[slide.type]}</p>
      <h2 className="t-hero mb-6 text-[clamp(1.25rem,2.8vw,2.25rem)] leading-[1.12] text-balance">{slide.question || <span className="text-ink-3">Your question</span>}</h2>
      {slide.type === 'buzz' ? (
        <div className="relative flex h-24 items-center sm:h-32">
          <span className="text-[clamp(.9rem,1.7vw,1.35rem)] text-ink-2">Buzzers are on. Who gets here first?</span>
          <span className="ml-auto h-full w-3" style={{ background: 'repeating-conic-gradient(var(--cp-ink) 0 25%, transparent 0 50%) 0 0 / 12px 12px' }} aria-hidden />
          <span className="w-[14%]" aria-hidden />
        </div>
      ) : slide.type === 'type' || slide.type === 'draw' ? (
        <div className="rounded-2xl bg-ink/[0.05] p-6 text-center text-ink-2">
          {slide.type === 'draw' ? 'Students sketch their answer on their phone' : 'Students type their answer on their phone'}
        </div>
      ) : slide.type === 'scale' ? (
        <div className="space-y-3">
          {slide.options.map((o, i) => (
            <div key={i} className="flex items-center justify-between gap-4 rounded-2xl bg-ink/[0.05] px-4 py-3">
              <span className="text-[15px] font-medium">{o || <span className="text-ink-3">Statement {i + 1}</span>}</span>
              <span className="num text-[13px] text-ink-3">1 – {slide.scaleMax ?? 5}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className={`grid gap-2.5 ${slide.type === 'rank' ? '' : 'sm:grid-cols-2'}`}>
          {displayOrder(slide).map((i, pos) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl bg-ink/[0.05] px-3.5 py-3">
              <span className="num grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-[14px] font-semibold text-on-opt" style={{ background: optionColor(i) }}>
                {slide.type === 'rank' ? (slide.graded ? '•' : pos + 1) : letter(i)}
              </span>
              <span className="truncate text-[15px] font-medium">{slide.options[i] || <span className="text-ink-3">{slide.type === 'rank' ? `Item ${i + 1}` : `Option ${i + 1}`}</span>}</span>
              {isScored(slide) && correctSet(slide).includes(i) && <span className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-full bg-good-fill text-on-good"><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>}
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
  const rows = slide.type === 'image' || slide.type === 'draw' || slide.type === 'buzz' ? 0 : slide.type === 'type' ? 1 : Math.min(slide.options.length, 4);
  return (
    <span className="flex h-full flex-col p-2.5">
      <span className="flex items-center gap-1 text-[9px] font-semibold text-ink-2"><Icon className="h-2.5 w-2.5" />{SLIDE_LABELS[slide.type]}</span>
      <span className="mt-1 line-clamp-2 text-[12px] leading-tight font-semibold tracking-[-0.02em] text-ink">{slide.question || <span className="text-ink-3">Untitled</span>}</span>
      <span className="mt-auto flex flex-col gap-[3px]">
        {slide.type === 'buzz' && <span className="h-2 w-full" style={{ background: 'repeating-conic-gradient(var(--cp-ink) 0 25%, transparent 0 50%) 0 0 / 8px 8px' }} />}
        {(slide.type === 'image' || slide.type === 'draw') && <span className="h-6 w-full rounded-sm bg-surface-3" />}
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} className="flex items-center gap-1">
            {slide.type !== 'type' && slide.type !== 'scale' && <span className="h-1.5 w-1.5 rounded-full" style={{ background: optionColor(i) }} />}
            <span className="h-1.5 flex-1 rounded-full bg-surface-3" style={{ width: `${70 - i * 12}%` }} />
          </span>
        ))}
      </span>
    </span>
  );
}
