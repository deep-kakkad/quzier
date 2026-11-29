import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { connectSocket } from '../lib/socket';
import Logo from '../components/Logo';
import TimerRing from '../components/TimerRing';
import { OPTION_COLORS, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { useCountdown } from '../lib/hooks';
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
        <Center emoji="🚫" title="You were removed" text="The teacher removed you from this session." />
      </Shell>
    );

  if (step === 'code')
    return (
      <Shell>
        <form onSubmit={submitCode} className="mx-auto w-full max-w-sm space-y-4 pt-10">
          <h1 className="text-center text-2xl font-bold">Join a session</h1>
          <input
            className="input py-4 text-center text-3xl font-bold tracking-[0.3em]"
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
          <h1 className="text-center text-2xl font-bold">What's your name?</h1>
          <p className="text-center text-sm text-slate-500">It appears on the leaderboard.</p>
          <input
            className="input py-4 text-center text-xl font-semibold" maxLength={20} autoFocus autoComplete="nickname"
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
        <Center emoji="⏳" title="Connecting…" text={error} />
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
        <div className="-mx-4 flex items-center gap-1 border-b border-slate-100 px-3 py-1.5 dark:border-slate-800">
          {REACTIONS.map((e) => (
            <button key={e} onClick={() => socket?.emit('player:react', e)} className="grid h-10 w-10 place-items-center rounded-full text-xl transition active:scale-90 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`React ${e}`}>
              {e}
            </button>
          ))}
          {view.index >= 0 && view.phase !== 'podium' && (
            <button
              onClick={() => socket?.emit('player:confused', !view.confused)}
              aria-pressed={view.confused}
              className={`ml-1 rounded-full px-3 py-1.5 text-sm font-semibold transition ${view.confused ? 'bg-amber-400 text-amber-950' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
            >
              😕 {view.confused ? 'Confused' : 'I’m lost'}
            </button>
          )}
          <button
            onClick={() => setQaOpen((o) => !o)}
            aria-expanded={qaOpen}
            className={`ml-auto rounded-full px-3 py-1.5 text-sm font-semibold ${qaOpen ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100'}`}
          >
            💬 Q&amp;A{openQs > 0 && ` ${openQs}`}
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
        <h2 className="text-xl font-bold">Ask the teacher</h2>
        <button className="btn-ghost px-3" onClick={onClose}>Back</button>
      </div>
      <form onSubmit={ask} className="space-y-2">
        <textarea className="input resize-none" rows={3} maxLength={280} placeholder="Type your question…" aria-label="Your question"
          value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-400">{text.length}/280</span>
          <button className="btn-primary" disabled={busy || text.trim().length < 3}>Ask</button>
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
      </form>
      <ul className="mt-5 space-y-2">
        {view.qa.length === 0 && <li className="text-center text-sm text-slate-500">No questions yet. Be the first!</li>}
        {view.qa.map((q) => (
          <li key={q.id} className={`flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800 ${q.answered ? 'opacity-50' : ''}`}>
            <button
              onClick={() => socket?.emit('player:vote', q.id)}
              disabled={q.mine}
              aria-pressed={q.voted}
              aria-label={q.voted ? 'Remove upvote' : 'Upvote'}
              className={`flex w-11 shrink-0 flex-col items-center rounded-lg py-1 text-sm font-bold tabular-nums ${q.voted ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'} disabled:opacity-60`}
            >
              <span className="text-xs">▲</span>
              {q.votes}
            </button>
            <p className={`flex-1 text-sm ${q.answered ? 'line-through' : ''}`}>
              {q.text}
              {q.mine && <span className="ml-2 text-xs text-slate-400">(you)</span>}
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
    return <Center emoji="🎉" title={`You're in, ${view.me.nickname}!`} text="Waiting for the teacher to start. Keep this page open." />;
  if (view.phase === 'ended' || view.phase === 'podium') {
    const r = view.me.rank;
    const top = view.podium?.find((p) => p.nickname === view.me.nickname);
    return (
      <Center
        emoji={top ? ['🥇', '🥈', '🥉'][top.rank - 1] ?? '🏆' : view.phase === 'ended' ? '👋' : '🏁'}
        title={view.phase === 'ended' ? 'Thanks for taking part!' : top ? 'You made the podium!' : 'Quiz finished'}
        text={r ? `You finished #${r} with ${view.me.score.toLocaleString()} points.` : 'Look at the screen.'}
      />
    );
  }
  if (view.phase === 'leaderboard')
    return <Center emoji="📊" title={view.me.rank ? `You're #${view.me.rank}` : 'Leaderboard'} text={`${view.me.score.toLocaleString()} points so far`} />;
  if (!slide) return <Center emoji="👀" title="Look at the screen" />;
  if (!isInteractive(slide.type)) return <Center emoji="👀" title="Look at the screen" text={slide.question} />;

  const answered = view.myAnswer ?? pending;

  if (view.phase === 'revealed') {
    if (view.result) {
      const { correct, points, correctIndex, accepted } = view.result;
      return (
        <div className={`animate-pop -mx-4 flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-white ${correct ? 'bg-emerald-500' : 'bg-rose-500'}`}>
          <span className="text-7xl">{correct ? '✓' : '✕'}</span>
          <h2 className="text-3xl font-bold">{correct ? 'Correct!' : answered === null ? "Time's up" : 'Not quite'}</h2>
          {correct ? (
            <p className="text-xl font-semibold">+{points} points</p>
          ) : (
            <p className="text-lg">Answer: {accepted ? accepted.join(' / ') : `${letter(correctIndex ?? 0)} · ${slide.options[correctIndex ?? 0]}`}</p>
          )}
          {view.me.rank && <p className="mt-4 rounded-full bg-white/20 px-4 py-1.5 font-semibold">#{view.me.rank} · {view.me.score.toLocaleString()} pts</p>}
        </div>
      );
    }
    return <Center emoji="📊" title="Results are on the screen" text={answered !== null ? describe(slide, answered) : undefined} />;
  }

  if (answered !== null)
    return (
      <Center emoji="✅" title="Answer received" text={describe(slide, answered)}
        extra={left !== null ? <TimerRing left={left} total={slide.timer} size={64} /> : null} />
    );

  if (view.phase === 'closed') return <Center emoji="🔒" title="Voting closed" text="Wait for the results on the screen." />;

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
          {isQuiz(slide.type) && <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Quiz</p>}
          <h2 className="text-xl font-bold leading-snug">{slide.question}</h2>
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
          className={`flex items-center gap-3 rounded-2xl px-4 text-left text-lg font-semibold text-white shadow-sm transition active:scale-[0.98] ${big ? 'min-h-24' : 'min-h-16'}`}
          style={{ background: OPTION_COLORS[i % 8] }}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/25 font-bold">{letter(i)}</span>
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
          <legend className="mb-2 font-semibold">{statement}</legend>
          <div className="flex gap-1">
            {Array.from({ length: max }, (_, k) => k + 1).map((n) => (
              <button key={n} type="button" onClick={() => setRatings((r) => r.map((x, j) => (j === i ? n : x)))}
                aria-pressed={ratings[i] === n} aria-label={`${statement}: ${n}`}
                className={`h-11 flex-1 rounded-lg text-sm font-bold transition ${ratings[i] === n ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>
                {n}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate-500"><span>{slide.scaleLabels?.[0]}</span><span>{slide.scaleLabels?.[1]}</span></div>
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
      <p className="text-sm text-slate-500">Tap the items in order, favourite first. Tap again to undo.</p>
      {slide.options.map((o, i) => {
        const pos = order.indexOf(i);
        return (
          <button key={i} onClick={() => tap(i)}
            className={`flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 px-4 text-left font-semibold transition ${pos >= 0 ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${pos >= 0 ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-400 dark:bg-slate-800'}`}>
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
      <input className="input py-4 text-center text-xl font-semibold" maxLength={60} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
        placeholder="Your answer" aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn-primary w-full py-4 text-base" disabled={!text.trim()}>Submit</button>
    </form>
  );
}

function Shell({ children, nickname, score, rank, offline }: { children: React.ReactNode; nickname?: string; score?: number; rank?: number | null; offline?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white px-4 dark:bg-slate-950">
      <header className="-mx-4 flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <Logo className="text-base" />
        {nickname && (
          <span className="text-sm font-semibold">
            {nickname}
            {rank != null && score != null && <span className="ml-2 text-slate-500 tabular-nums">{score.toLocaleString()} pts</span>}
          </span>
        )}
      </header>
      {offline && <div className="-mx-4 bg-amber-100 px-4 py-1.5 text-center text-sm font-medium text-amber-800">Reconnecting…</div>}
      {/* Bottom padding keeps answer buttons clear of the hosting badge in the bottom-right corner. */}
      <main className="flex flex-1 flex-col pb-20">{children}</main>
    </div>
  );
}

function Center({ emoji, title, text, extra }: { emoji: string; title: string; text?: string; extra?: React.ReactNode }) {
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <span className="text-6xl">{emoji}</span>
      <h2 className="text-2xl font-bold">{title}</h2>
      {text && <p className="max-w-xs text-slate-500">{text}</p>}
      {extra}
    </div>
  );
}
