import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { connectSocket } from '../lib/socket';
import Logo from '../components/Logo';
import TimerRing from '../components/TimerRing';
import { OPTION_COLORS, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { seconds, useCountdown, useCountUp } from '../lib/hooks';
import {
  ArrowDown, ArrowUp, BarChart3, Ban, Check, CircleCheck, CircleHelp, Flag, Hand, Loader2, Lock, MessageSquare, MonitorPlay, Trophy, X, Zap, type LucideIcon,
} from 'lucide-react';
import { REACTIONS, isChoice, isInteractive, isQuiz, type AnswerValue, type JoinErr, type JoinOk, type PlayerView, type PublicSlide } from '../../shared/types';

const tokenKey = (code: string) => `classpulse:${code}`;
const readToken = (code: string) => {
  try {
    return localStorage.getItem(tokenKey(code));
  } catch {
    return null;
  }
};
const saveToken = (code: string, t: string) => {
  try {
    localStorage.setItem(tokenKey(code), t);
  } catch {
    /* private mode: rejoin won't survive a refresh */
  }
};

export default function Join() {
  const params = useParams();
  const nav = useNavigate();
  const [code, setCode] = useState(params.code ?? '');
  const [step, setStep] = useState<'code' | 'name' | 'play'>(params.code ? 'name' : 'code');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<PlayerView | null>(null);
  const [kicked, setKicked] = useState(false);
  const [online, setOnline] = useState(true);
  const sock = useRef<Socket | null>(null);

  // Rejoin automatically if this phone already joined this session.
  useEffect(() => {
    if (params.code && readToken(params.code)) connect(params.code, '', readToken(params.code)!);
    return () => {
      sock.current?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function connect(c: string, name: string, token: string | null) {
    setBusy(true);
    setError('');
    sock.current?.disconnect();
    const s = connectSocket();
    sock.current = s;
    let joined = false;
    let savedToken = token;
    const doJoin = () =>
      s.emit('player:join', { code: c, nickname: name, token: savedToken }, (r: JoinOk | JoinErr) => {
        setBusy(false);
        if (r.ok) {
          joined = true;
          savedToken = r.token;
          saveToken(c, r.token);
          setNickname(r.nickname);
          setStep('play');
        } else {
          if (joined) setView(null);
          setError(r.error);
          if (!joined) {
            s.disconnect();
            if (savedToken) {
              // Stale token (session gone): fall back to the name step.
              setStep('name');
            }
          }
        }
      });
    s.on('connect', () => {
      setOnline(true);
      doJoin();
    });
    s.on('disconnect', () => setOnline(false));
    s.on('player:view', (v: PlayerView) => setView(v));
    s.on('player:kicked', () => setKicked(true));
    s.on('connect_error', () => {
      if (!joined) {
        setBusy(false);
        setError('Could not connect. Check your internet and try again.');
      }
    });
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    const c = code.replace(/\D/g, '');
    if (c.length !== 6) return setError('The code has 6 digits.');
    setBusy(true);
    setError('');
    const res = await fetch(`/api/join/${c}`).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) return setError(res && res.status === 404 ? 'No live session with that code.' : 'Could not reach the server. Try again in a moment.');
    setCode(c);
    nav(`/join/${c}`, { replace: true });
    const t = readToken(c);
    if (t) connect(c, '', t);
    else setStep('name');
  }

  function submitName(e: FormEvent) {
    e.preventDefault();
    const n = nickname.trim();
    if (n.length < 2) return setError('Nickname must be at least 2 characters.');
    connect(code, n, null);
  }

  if (kicked)
    return (
      <Shell>
        <Center icon={Ban} title="You were removed" text="The teacher removed you from this session." />
      </Shell>
    );

  if (step === 'code')
    return (
      <Shell>
        <form onSubmit={submitCode} className="mx-auto w-full max-w-sm space-y-4 pt-10">
          <h1 className="text-center text-2xl font-semibold tracking-tight">Join a session</h1>
          <input
            className="input code py-4 text-center text-3xl font-semibold tracking-[0.3em]"
            inputMode="numeric" autoComplete="off" placeholder="123 456" maxLength={7} autoFocus
            aria-label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)}
          />
          {error && <p className="text-center text-sm text-red-600">{error}</p>}
          <button className="btn-primary w-full py-4 text-base" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        </form>
      </Shell>
    );

  if (step === 'name')
    return (
      <Shell>
        <form onSubmit={submitName} className="mx-auto w-full max-w-sm space-y-4 pt-10">
          <h1 className="text-center text-2xl font-semibold tracking-tight">What's your name?</h1>
          <p className="text-center text-sm text-zinc-500">It appears on the leaderboard.</p>
          <input
            className="input py-4 text-center text-xl font-medium" maxLength={20} autoFocus autoComplete="nickname"
            placeholder="Nickname" aria-label="Nickname" value={nickname} onChange={(e) => setNickname(e.target.value)}
          />
          {error && <p className="text-center text-sm text-red-600">{error}</p>}
          <button className="btn-primary w-full py-4 text-base" disabled={busy}>{busy ? 'Joining…' : 'Join'}</button>
        </form>
      </Shell>
    );

  return (
    <Shell nickname={nickname} score={view?.me.score} rank={view?.me.rank ?? null} offline={!online}>
      {!view ? (
        <Center icon={Loader2} spin title="Connecting…" text={error} />
      ) : (
        <Live view={view} socket={sock.current} />
      )}
    </Shell>
  );
}

/** Live screen: reactions bar + either the current question or the Q&A sheet. */
function Live({ view, socket }: { view: PlayerView; socket: Socket | null }) {
  const [qaOpen, setQaOpen] = useState(false);
  const open = view.phase !== 'ended';
  const openQs = view.qa.filter((q) => !q.answered).length;
  return (
    <>
      {open && (
        <div className="-mx-4 flex items-center gap-0.5 border-b border-zinc-200/70 bg-white px-3 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
          {REACTIONS.map((e) => (
            <button key={e} onClick={() => socket?.emit('player:react', e)} className="grid h-9 w-9 place-items-center rounded-lg text-xl transition active:scale-90 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label={`React ${e}`}>
              {e}
            </button>
          ))}
          {view.index >= 0 && view.phase !== 'podium' && (
            <button
              onClick={() => socket?.emit('player:confused', !view.confused)}
              aria-pressed={view.confused}
              className={`ml-1 rounded-lg px-2.5 py-1.5 text-sm font-medium transition ${view.confused ? 'bg-amber-400 text-amber-950' : 'text-zinc-600 ring-1 ring-zinc-200 dark:text-zinc-300 dark:ring-zinc-800'}`}
            >
              <span className="inline-flex items-center gap-1"><CircleHelp className="h-4 w-4" />{view.confused ? 'Confused' : 'I’m lost'}</span>
            </button>
          )}
          <button
            onClick={() => setQaOpen((o) => !o)}
            aria-expanded={qaOpen}
            className={`ml-auto rounded-lg px-2.5 py-1.5 text-sm font-medium ${qaOpen ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-700 ring-1 ring-zinc-200 dark:text-zinc-200 dark:ring-zinc-800'}`}
          >
            <span className="inline-flex items-center gap-1"><MessageSquare className="h-4 w-4" />Q&amp;A{openQs > 0 && <span className="num">{openQs}</span>}</span>
          </button>
        </div>
      )}
      {qaOpen && open ? <QaSheet view={view} socket={socket} onClose={() => setQaOpen(false)} /> : <PlayScreen view={view} socket={socket} />}
    </>
  );
}

function QaSheet({ view, socket, onClose }: { view: PlayerView; socket: Socket | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (!socket || text.trim().length < 3) return;
    setBusy(true);
    setErr('');
    socket.emit('player:ask', text, (r: { ok: boolean; error?: string }) => {
      setBusy(false);
      if (r.ok) setText('');
      else setErr(r.error ?? 'Could not send');
    });
  };
  return (
    <div className="animate-pop flex flex-1 flex-col py-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-semibold tracking-tight">Ask the teacher</h2>
        <button className="btn-ghost px-3" onClick={onClose}>Back</button>
      </div>
      <form onSubmit={ask} className="space-y-2">
        <textarea className="input resize-none" rows={3} maxLength={280} placeholder="Type your question…" aria-label="Your question"
          value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-400">{text.length}/280</span>
          <button className="btn-primary" disabled={busy || text.trim().length < 3}>Ask</button>
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
      </form>
      <ul className="mt-5 space-y-2">
        {view.qa.length === 0 && <li className="text-center text-sm text-zinc-500">No questions yet. Be the first!</li>}
        {view.qa.map((q) => (
          <li key={q.id} className={`flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900 ${q.answered ? 'opacity-50' : ''}`}>
            <button
              onClick={() => socket?.emit('player:vote', q.id)}
              disabled={q.mine}
              aria-pressed={q.voted}
              aria-label={q.voted ? 'Remove upvote' : 'Upvote'}
              className={`flex w-11 shrink-0 flex-col items-center num rounded-lg py-1 text-sm font-semibold ${q.voted ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-white text-zinc-600 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800'} disabled:opacity-60`}
            >
              <ArrowUp className="h-3.5 w-3.5" />
              {q.votes}
            </button>
            <p className={`flex-1 text-sm ${q.answered ? 'line-through' : ''}`}>
              {q.text}
              {q.mine && <span className="ml-2 text-xs text-zinc-400">(you)</span>}
              {q.answered && <span className="ml-2 text-xs text-emerald-600">answered</span>}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Short description of a submitted answer, e.g. "B: Paris" or "1. Cats, 2. Dogs". */
function describe(slide: PublicSlide, a: AnswerValue): string {
  if (typeof a === 'number') return `You chose ${letter(a)}: ${slide.options[a]}`;
  if (typeof a === 'string') return `You answered “${a}”`;
  if (slide.type === 'rank') return a.map((item, i) => `${i + 1}. ${slide.options[item]}`).join('  ');
  return `Your ratings: ${a.join(', ')}`;
}

function PlayScreen({ view, socket }: { view: PlayerView; socket: Socket | null }) {
  const [pending, setPending] = useState<AnswerValue | null>(null);
  const [err, setErr] = useState('');
  const left = useCountdown(view.timerEndsAt, view.serverNow);
  const slide = view.slide;

  useEffect(() => {
    setPending(null);
    setErr('');
  }, [slide?.id, view.phase]);

  useEffect(() => {
    if (view.phase === 'podium' && view.podium?.some((p) => p.nickname === view.me.nickname)) burst();
    return stopConfetti;
  }, [view.phase, view.podium, view.me.nickname]);

  if (view.phase === 'lobby')
    return <Center icon={CircleCheck} tone="good" title={`You're in, ${view.me.nickname}!`} text="Waiting for the teacher to start. Keep this page open." />;
  if (view.phase === 'ended' || view.phase === 'podium') {
    const r = view.me.rank;
    const top = view.podium?.find((p) => p.nickname === view.me.nickname);
    return (
      <Center
        icon={top ? Trophy : view.phase === 'ended' ? Hand : Flag}
        tone={top ? 'gold' : 'neutral'}
        title={view.phase === 'ended' ? 'Thanks for taking part!' : top ? 'You made the podium!' : 'Quiz finished'}
        text={r ? `You finished #${r} with ${view.me.score.toLocaleString()} points.` : 'Look at the screen.'}
      />
    );
  }
  if (view.phase === 'leaderboard') return <RankCard me={view.me} />;
  if (!slide) return <Center icon={MonitorPlay} title="Look at the screen" />;
  if (!isInteractive(slide.type)) return <Center icon={MonitorPlay} title="Look at the screen" text={slide.question} />;

  const answered = view.myAnswer ?? pending;

  if (view.phase === 'revealed' || view.phase === 'correct') {
    if (view.result) return <ResultCard result={view.result} slide={slide} answered={answered !== null} me={view.me} />;
    return <Center icon={BarChart3} title="Results are on the screen" text={answered !== null ? describe(slide, answered) : undefined} />;
  }

  if (answered !== null)
    return (
      <Center icon={Check} tone="good" title="Answer received" text={describe(slide, answered)}
        extra={left !== null ? <TimerRing left={left} total={slide.timer} size={64} /> : null} />
    );

  if (view.phase === 'closed') return <Center icon={Lock} title="Voting closed" text="Wait for the results on the screen." />;

  const submit = (value: AnswerValue) => {
    if (pending !== null || !socket) return;
    setPending(value);
    socket.emit('player:answer', { index: view.index, value }, (r: { ok: boolean; error?: string }) => {
      if (!r.ok) {
        setPending(null);
        setErr(r.error ?? 'Could not send your answer');
      }
    });
  };

  return (
    <div className="flex flex-1 flex-col py-4">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          {isQuiz(slide.type) && <p className="eyebrow mb-1">Quiz</p>}
          <h2 className="text-xl font-semibold leading-snug tracking-tight">{slide.question}</h2>
        </div>
        {left !== null && <TimerRing left={left} total={slide.timer} size={52} />}
      </div>
      {isChoice(slide.type) && <ChoiceInput slide={slide} onSubmit={submit} />}
      {slide.type === 'scale' && <ScaleInput slide={slide} onSubmit={submit} />}
      {slide.type === 'rank' && <RankInput slide={slide} onSubmit={submit} />}
      {slide.type === 'type' && <TypeInput onSubmit={submit} />}
      {err && <p className="mt-3 text-center text-sm text-red-600">{err}</p>}
    </div>
  );
}

function ChoiceInput({ slide, onSubmit }: { slide: PublicSlide; onSubmit: (v: number) => void }) {
  const big = slide.options.length <= 3;
  return (
    <div className="grid content-start gap-3">
      {slide.options.map((o, i) => (
        <button key={i} onClick={() => onSubmit(i)}
          className={`flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3.5 text-left text-lg font-medium shadow-xs transition active:scale-[0.99] active:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 ${big ? 'min-h-20' : 'min-h-16'}`}>
          <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-lg font-semibold text-white" style={{ background: OPTION_COLORS[i % 8] }}>{letter(i)}</span>
          <span className="py-3">{o}</span>
        </button>
      ))}
    </div>
  );
}

function ScaleInput({ slide, onSubmit }: { slide: PublicSlide; onSubmit: (v: number[]) => void }) {
  const max = slide.scaleMax ?? 5;
  const [ratings, setRatings] = useState<(number | null)[]>(() => slide.options.map(() => null));
  const done = ratings.every((r) => r !== null);
  return (
    <div className="space-y-5">
      {slide.options.map((statement, i) => (
        <fieldset key={i}>
          <legend className="mb-2 font-medium">{statement}</legend>
          <div className="flex gap-1">
            {Array.from({ length: max }, (_, k) => k + 1).map((n) => (
              <button key={n} type="button" onClick={() => setRatings((r) => r.map((x, j) => (j === i ? n : x)))}
                aria-pressed={ratings[i] === n} aria-label={`${statement}: ${n}`}
                className={`num h-11 flex-1 rounded-lg text-sm font-semibold transition ${ratings[i] === n ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-white text-zinc-700 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800'}`}>
                {n}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-zinc-500"><span>{slide.scaleLabels?.[0]}</span><span>{slide.scaleLabels?.[1]}</span></div>
        </fieldset>
      ))}
      <button className="btn-primary w-full py-4 text-base" disabled={!done} onClick={() => onSubmit(ratings as number[])}>Submit</button>
    </div>
  );
}

function RankInput({ slide, onSubmit }: { slide: PublicSlide; onSubmit: (v: number[]) => void }) {
  const [order, setOrder] = useState<number[]>([]);
  const tap = (i: number) => setOrder((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]));
  const done = order.length === slide.options.length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-500">Tap the items in order, favourite first. Tap again to undo.</p>
      {slide.options.map((o, i) => {
        const pos = order.indexOf(i);
        return (
          <button key={i} onClick={() => tap(i)}
            className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-3.5 text-left font-medium transition ${pos >= 0 ? 'border-zinc-900 bg-zinc-50 dark:border-white dark:bg-zinc-900' : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'}`}>
            <span className={`num grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-semibold ${pos >= 0 ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800'}`}>
              {pos >= 0 ? pos + 1 : '–'}
            </span>
            {o}
          </button>
        );
      })}
      <div className="flex gap-2">
        <button className="btn-secondary" onClick={() => setOrder([])} disabled={!order.length}>Reset</button>
        <button className="btn-primary flex-1 py-4 text-base" disabled={!done} onClick={() => onSubmit(order)}>Submit order</button>
      </div>
    </div>
  );
}

function TypeInput({ onSubmit }: { onSubmit: (v: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSubmit(text.trim()); }}>
      <input className="input py-4 text-center text-xl font-medium" maxLength={60} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
        placeholder="Your answer" aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn-primary w-full py-4 text-base" disabled={!text.trim()}>Submit</button>
    </form>
  );
}

function Shell({ children, nickname, score, rank, offline }: { children: React.ReactNode; nickname?: string; score?: number; rank?: number | null; offline?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas px-4 dark:bg-canvas-dark">
      <header className="-mx-4 flex items-center justify-between border-b border-zinc-200/70 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
        <Logo className="text-[15px]" mark={24} />
        {nickname && (
          <span className="flex items-center gap-2 text-sm font-medium">
            {nickname}
            {rank != null && score != null && <span className="num rounded-md bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{score.toLocaleString()}</span>}
          </span>
        )}
      </header>
      {offline && <div className="-mx-4 bg-amber-100 px-4 py-1.5 text-center text-sm font-medium text-amber-800">Reconnecting…</div>}
      {/* Bottom padding keeps answer buttons clear of the hosting badge in the bottom-right corner. */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col pb-20">{children}</main>
    </div>
  );
}

const TONES = {
  neutral: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  good: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400',
  bad: 'bg-rose-50 text-rose-600 dark:bg-rose-950 dark:text-rose-400',
  gold: 'bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400',
};

function Center({ icon: Icon, title, text, extra, tone = 'neutral', spin }: { icon: LucideIcon; title: string; text?: string; extra?: React.ReactNode; tone?: keyof typeof TONES; spin?: boolean }) {
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <span className={`mb-2 grid h-16 w-16 place-items-center rounded-2xl ${TONES[tone]}`}>
        <Icon className={`h-7 w-7 ${spin ? 'animate-spin' : ''}`} strokeWidth={1.75} />
      </span>
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {text && <p className="max-w-xs text-zinc-500">{text}</p>}
      {extra}
    </div>
  );
}

/** After a quiz question: right/wrong, points counting up, answer time and current position. */
function ResultCard({ result, slide, answered, me }: { result: NonNullable<PlayerView['result']>; slide: PublicSlide; answered: boolean; me: PlayerView['me'] }) {
  const { correct, points, ms, correctIndex, accepted } = result;
  const shown = useCountUp(0, points, correct, 900, 250);
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <span className={`mb-2 grid h-20 w-20 place-items-center rounded-full ${correct ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}`}>
        {correct ? <Check className="h-10 w-10" strokeWidth={2.5} /> : <X className="h-10 w-10" strokeWidth={2.5} />}
      </span>
      <h2 className="text-3xl font-semibold tracking-tight">{correct ? 'Correct' : answered ? 'Not quite' : 'Time’s up'}</h2>
      {correct ? (
        <>
          <p className="num text-5xl font-semibold text-emerald-600 dark:text-emerald-400">+{shown}</p>
          {ms != null && <p className="num flex items-center gap-1 text-sm text-zinc-500"><Zap className="h-4 w-4" />answered in {seconds(ms)}</p>}
        </>
      ) : (
        <p className="text-zinc-500">
          Answer: <span className="font-medium text-zinc-900 dark:text-white">{accepted ? accepted.join(' / ') : `${letter(correctIndex ?? 0)} · ${slide.options[correctIndex ?? 0]}`}</span>
        </p>
      )}
      {me.rank && (
        <p className="num mt-4 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium dark:border-zinc-800 dark:bg-zinc-900">
          #{me.rank} · {me.score.toLocaleString()} points
        </p>
      )}
    </div>
  );
}

/** Leaderboard phase on the phone: position, movement and this round's points being added. */
function RankCard({ me }: { me: PlayerView['me'] }) {
  const total = useCountUp(me.score - me.gained, me.score, true, 1000, 300);
  const moved = me.prevRank != null && me.rank != null ? me.prevRank - me.rank : 0;
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
      <p className="eyebrow">Your position</p>
      <p className="num text-7xl font-semibold tracking-tight">{me.rank ? `#${me.rank}` : '–'}</p>
      {moved !== 0 && (
        <p className={`num flex items-center gap-1 font-medium ${moved > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
          {moved > 0 ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
          {Math.abs(moved)} place{Math.abs(moved) === 1 ? '' : 's'}
        </p>
      )}
      <p className="num mt-4 text-2xl font-semibold">{total.toLocaleString()} <span className="text-base font-normal text-zinc-500">points</span></p>
      {me.gained > 0 && <p className="num text-sm text-emerald-600">+{me.gained} this question</p>}
    </div>
  );
}
