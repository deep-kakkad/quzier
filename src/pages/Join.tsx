import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { connectSocket } from '../lib/socket';
import Logo from '../components/Logo';
import TimerRing from '../components/TimerRing';
import { OPTION_COLORS, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { useCountdown } from '../lib/hooks';
import { isQuiz, type JoinErr, type JoinOk, type PlayerView } from '../../shared/types';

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
        <PlayScreen view={view} socket={sock.current} />
      )}
    </Shell>
  );
}

function PlayScreen({ view, socket }: { view: PlayerView; socket: Socket | null }) {
  const [pending, setPending] = useState<number | null>(null);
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
  if (slide.type === 'heading') return <Center emoji="👀" title="Look at the screen" text={slide.question} />;

  const answered = view.myAnswer ?? pending;

  // Results revealed
  if (view.phase === 'revealed') {
    if (view.result) {
      const { correct, points, correctIndex } = view.result;
      return (
        <div className={`animate-pop -mx-4 flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-white ${correct ? 'bg-emerald-500' : 'bg-rose-500'}`}>
          <span className="text-7xl">{correct ? '✓' : '✕'}</span>
          <h2 className="text-3xl font-bold">{correct ? 'Correct!' : answered === null ? "Time's up" : 'Not quite'}</h2>
          {correct ? <p className="text-xl font-semibold">+{points} points</p> : <p className="text-lg">Answer: {letter(correctIndex)} · {slide.options[correctIndex]}</p>}
          {view.me.rank && <p className="mt-4 rounded-full bg-white/20 px-4 py-1.5 font-semibold">#{view.me.rank} · {view.me.score.toLocaleString()} pts</p>}
        </div>
      );
    }
    return <Center emoji="📊" title="Results are on the screen" text={answered !== null ? `You chose ${letter(answered)}: ${slide.options[answered]}` : undefined} />;
  }

  if (answered !== null)
    return (
      <Center
        emoji="✅"
        title="Answer received"
        text={`You chose ${letter(answered)}: ${slide.options[answered]}`}
        extra={left !== null ? <TimerRing left={left} total={slide.timer} size={64} /> : null}
      />
    );

  if (view.phase === 'closed') return <Center emoji="🔒" title="Voting closed" text="Wait for the results on the screen." />;

  const choose = (i: number) => {
    if (pending !== null || !socket) return;
    setPending(i);
    socket.emit('player:answer', { index: view.index, value: i }, (r: { ok: boolean; error?: string }) => {
      if (!r.ok) {
        setPending(null);
        setErr(r.error ?? 'Could not send your answer');
      }
    });
  };

  const big = slide.options.length <= 3;
  return (
    <div className="flex flex-1 flex-col py-4">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          {isQuiz(slide.type) && <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Quiz</p>}
          <h2 className="text-xl font-bold leading-snug">{slide.question}</h2>
        </div>
        {left !== null && <TimerRing left={left} total={slide.timer} size={52} />}
      </div>
      <div className="grid content-start gap-3">
        {slide.options.map((o, i) => (
          <button
            key={i}
            onClick={() => choose(i)}
            disabled={pending !== null}
            className={`flex items-center gap-3 rounded-2xl px-4 text-left text-lg font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-60 ${big ? 'min-h-24' : 'min-h-16'}`}
            style={{ background: OPTION_COLORS[i % 8] }}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/25 font-bold">{letter(i)}</span>
            <span className="py-3">{o}</span>
          </button>
        ))}
      </div>
      {err && <p className="mt-3 text-center text-sm text-red-600">{err}</p>}
    </div>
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
