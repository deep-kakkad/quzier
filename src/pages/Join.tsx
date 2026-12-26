import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import {
  ArrowDown, ArrowRight, ArrowUp, BarChart3, Ban, Check, CircleCheck, CircleHelp, Flag, Hand, Loader2, Lock, MessageSquare, MonitorPlay, Trophy, X, Zap, type LucideIcon,
} from 'lucide-react';
import { connectSocket } from '../lib/socket';
import BuzzPad, { resetBuzzer } from '../components/BuzzPad';
import { Avatar, suggestNickname } from '../lib/avatars';
import { EndCard, LobbyGrid, RevealCards, SketchInput } from '../components/phone';
import { LiveDot, TwoTone } from '../components/ui';
import { Dices } from 'lucide-react';
import Logo from '../components/Logo';
import TimerRing from '../components/TimerRing';
import { optionColor, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { seconds, useCountdown, useCountUp } from '../lib/hooks';
import { displayOrder, REACTIONS, isChoice, isInteractive, isQuiz, isScored, type AnswerValue, type JoinErr, type JoinOk, type JoinStatus, type PlayerView, type PublicSlide } from '../../shared/types';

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
const NAME_KEY = 'classpulse:nickname';
const readName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
const saveName = (n: string) => {
  try {
    localStorage.setItem(NAME_KEY, n);
  } catch {
    /* ignore */
  }
};
const fmtCode = (raw: string) => {
  const d = raw.replace(/\D/g, '').slice(0, 6);
  return d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
};

export default function Join() {
  const params = useParams();
  const nav = useNavigate();
  const [code, setCode] = useState(params.code ?? '');
  const [step, setStep] = useState<'code' | 'name' | 'waiting' | 'play'>(params.code ? 'name' : 'code');
  const [nickname, setNickname] = useState(readName);
  const [waitingFor, setWaitingFor] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<PlayerView | null>(null);
  const [kicked, setKicked] = useState(false);
  const [online, setOnline] = useState(true);
  const sock = useRef<Socket | null>(null);

  // While a deck hasn't started yet, check every few seconds and move on as soon as it goes live.
  useEffect(() => {
    if (step !== 'waiting') return;
    const c = code.replace(/\D/g, '');
    const t = setInterval(async () => {
      const r = await fetch(`/api/join/${c}`).catch(() => null);
      if (!r || !r.ok) return;
      const st = (await r.json()) as JoinStatus;
      if (st.live) {
        const tok = readToken(c);
        if (tok) connect(c, '', tok);
        else setStep('name');
      }
    }, 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, code]);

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
    resetBuzzer();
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
          if (name) saveName(r.nickname);
          setNickname(r.nickname);
          setStep('play');
        } else {
          if (joined) setView(null);
          setError(r.error);
          if (!joined) {
            s.disconnect();
            if (savedToken) setStep('name');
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
    if (!res || !res.ok) return setError(res && res.status === 404 ? 'No session with that code.' : 'Could not reach the server. Try again in a moment.');
    const st = (await res.json()) as JoinStatus;
    setCode(c);
    nav(`/join/${c}`, { replace: true });
    if (!st.live) {
      setWaitingFor(st.title);
      setStep('waiting');
      return;
    }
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
      <Shell door>
        <Center icon={Ban} title="You were removed" text="The teacher removed you from this session." />
      </Shell>
    );

  if (step === 'code')
    return (
      <Shell door>
        <form onSubmit={submitCode} className="animate-fade-up flex flex-1 flex-col pt-10">
          <TwoTone className="text-[50px]" a="Join the class." b="The code is on the big screen." />
          <input
            className="input num mt-10 h-20 rounded-full text-center text-[36px] font-medium tracking-[0.14em]"
            inputMode="numeric" autoComplete="one-time-code" placeholder="000 000" maxLength={7} autoFocus
            aria-label="6-digit code" value={fmtCode(code)} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          {error && <p className="mt-3 text-center text-[13px] text-bad">{error}</p>}
          <button className="btn-primary btn-lg mt-6 w-full" disabled={busy || code.replace(/\D/g, '').length !== 6}>
            {busy ? 'Checking…' : 'Continue'} <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </Shell>
    );

  if (step === 'name')
    return (
      <Shell door>
        <form onSubmit={submitName} className="animate-fade-up flex flex-1 flex-col pt-10">
          <TwoTone className="text-[50px]" a="Who’s playing?" b="Your name shows on the screen." />
          <input
            className="input mt-10 h-16 rounded-full text-center text-[22px] font-semibold" maxLength={20} autoFocus autoComplete="nickname"
            placeholder="Nickname" aria-label="Nickname" value={nickname} onChange={(e) => setNickname(e.target.value)}
          />
          <button type="button" className="btn-ghost mx-auto mt-3 h-10 px-4" onClick={() => setNickname(suggestNickname())}>
            <Dices className="h-4 w-4" /> Suggest a name
          </button>
          {error && <p className="mt-3 text-center text-[13px] text-bad">{error}</p>}
          <button className="btn-primary btn-lg mt-6 w-full" disabled={busy || nickname.trim().length < 2}>
            {busy ? 'Joining…' : 'Join'} <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </Shell>
    );

  if (step === 'waiting')
    return (
      <Shell door>
        <div className="animate-fade-up flex flex-1 flex-col items-center justify-center gap-3 px-4 pb-10 text-center">
          <span className="mb-3 grid h-[72px] w-[72px] place-items-center rounded-full bg-surface"><LiveDot /></span>
          <h2 className="t-title2 text-balance">Not started yet</h2>
          <p className="t-body max-w-xs text-ink-2">“{waitingFor}” hasn’t begun. Keep this page open; you’ll join automatically when the teacher starts.</p>
        </div>
      </Shell>
    );

  return (
    <Shell nickname={view?.me.nickname ?? nickname} avatar={view?.me.avatar} score={view?.me.score} rank={view?.me.rank ?? null} offline={!online} theme={view?.theme}>
      {!view ? <Center icon={Loader2} spin title="Connecting…" text={error} /> : <Live view={view} socket={sock.current} token={readToken(code.replace(/\D/g, ''))} />}
    </Shell>
  );
}

/** Live screen: a compact toolbar (reactions, lost, Q&A) above the current question or the Q&A sheet. */
function Live({ view, socket, token }: { view: PlayerView; socket: Socket | null; token: string | null }) {
  const [qaOpen, setQaOpen] = useState(false);
  const open = view.phase !== 'ended';
  const openQs = view.qa.filter((q) => !q.answered).length;
  const [burstId, setBurstId] = useState<string | null>(null);
  const react = (e: string) => {
    socket?.emit('player:react', e);
    setBurstId(e);
    setTimeout(() => setBurstId(null), 300);
  };
  return (
    <>
      {open && (
        <div className="-mx-4 flex items-center gap-2 px-4 pt-2 pb-3">
          <div className="flex items-center rounded-full bg-surface p-1 shadow-card">
            {REACTIONS.map((e) => (
              <button key={e} onClick={() => react(e)} className={`grid h-9 w-9 place-items-center rounded-full text-[20px] transition-transform duration-200 ${burstId === e ? 'scale-125' : 'active:scale-90'}`} aria-label={`React ${e}`}>
                {e}
              </button>
            ))}
          </div>
          {view.index >= 0 && view.phase !== 'podium' && (
            <button
              onClick={() => socket?.emit('player:confused', !view.confused)}
              aria-pressed={view.confused}
              className={`chip h-11 whitespace-nowrap px-3.5 text-[14px] transition-colors ${view.confused ? 'bg-ink text-ink-inverse' : 'bg-surface text-ink'}`}
            >
              <CircleHelp className="h-4 w-4" /><span className="max-[359px]:sr-only">{view.confused ? 'Confused' : 'I’m lost'}</span>
            </button>
          )}
          <button
            onClick={() => setQaOpen((o) => !o)}
            aria-expanded={qaOpen}
            className={`chip ml-auto h-11 whitespace-nowrap px-3.5 text-[14px] transition-colors ${qaOpen ? 'bg-ink text-ink-inverse' : 'bg-surface text-ink shadow-card'}`}
          >
            <MessageSquare className="h-4 w-4" />Q&amp;A{openQs > 0 && <span className="num">{openQs}</span>}
          </button>
        </div>
      )}
      {qaOpen && open ? <QaSheet view={view} socket={socket} onClose={() => setQaOpen(false)} /> : <PlayScreen view={view} socket={socket} token={token} />}
    </>
  );
}

function QaSheet({ view, socket, onClose }: { view: PlayerView; socket: Socket | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (!socket || text.trim().length < 3) return;
    setBusy(true);
    setErr('');
    socket.emit('player:ask', text, (r: { ok: boolean; error?: string }) => {
      setBusy(false);
      if (r.ok) {
        setText('');
        setSent(true);
        setTimeout(() => setSent(false), 1600);
      } else setErr(r.error ?? 'Could not send');
    });
  };
  return (
    <div className="animate-sheet flex flex-1 flex-col">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="t-title2">Ask the teacher</h2>
        <button className="btn-ghost btn-sm" onClick={onClose}>Back</button>
      </div>
      <form onSubmit={ask} className="card p-4">
        <textarea className="w-full resize-none bg-transparent text-[16px] placeholder:text-ink-3 focus:outline-none" rows={3} maxLength={280} placeholder="Type your question…" aria-label="Your question"
          value={text} onChange={(e) => setText(e.target.value)} />
        <div className="mt-1 flex items-center justify-between">
          <span className="num text-[13px] text-ink-2">{text.length}/280</span>
          {sent && !text ? (
            <span className="btn-done btn-sm animate-done h-10 px-4" role="status"><Check className="h-4 w-4" strokeWidth={2.75} /> Sent</span>
          ) : (
            <button className="btn-primary h-10 px-5" disabled={busy || text.trim().length < 3}>Ask</button>
          )}
        </div>
        {err && <p className="mt-2 text-[13px] text-bad">{err}</p>}
      </form>
      <ul className="mt-5 space-y-2.5">
        {view.qa.length === 0 && <li className="py-6 text-center text-[14px] text-ink-3">No questions yet. Be the first.</li>}
        {view.qa.map((q) => (
          <li key={q.id} className={`card flex items-start gap-3 p-3 ${q.answered ? 'opacity-50' : ''}`}>
            <button
              onClick={() => socket?.emit('player:vote', q.id)}
              disabled={q.mine}
              aria-pressed={q.voted}
              aria-label={q.voted ? 'Remove upvote' : 'Upvote'}
              className={`num flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-2xl text-[14px] font-semibold transition-colors disabled:opacity-50 ${q.voted ? 'bg-ink text-ink-inverse' : 'bg-surface-2 text-ink-2'}`}
            >
              <ArrowUp className="h-3.5 w-3.5" />
              {q.votes}
            </button>
            <p className={`flex-1 py-1 text-[15px] leading-snug ${q.answered ? 'line-through' : ''}`}>
              {q.text}
              {q.mine && <span className="ml-2 text-[12px] text-ink-3">you</span>}
              {q.answered && <span className="ml-2 inline-block rounded-full bg-good-fill px-2 py-0.5 text-[12px] font-semibold text-on-good">answered</span>}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function describe(slide: PublicSlide, a: AnswerValue): string {
  if (typeof a === 'number') return `You chose ${letter(a)} · ${slide.options[a]}`;
  if (slide.multi && Array.isArray(a)) return `You chose ${a.map((i) => letter(i)).join(', ')}`;
  if (typeof a === 'string') return a.startsWith('data:image') ? 'Your sketch is on its way to the screen' : `You answered “${a}”`;
  if (slide.type === 'rank') return a.map((item, i) => `${i + 1}. ${slide.options[item]}`).join('   ');
  return `Your ratings: ${a.join(', ')}`;
}

function PlayScreen({ view, socket, token }: { view: PlayerView; socket: Socket | null; token: string | null }) {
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

  if (view.phase === 'lobby') {
    if (view.lobby && view.lobby.length) return <LobbyGrid me={view.me} people={view.lobby} />;
    return <Center icon={CircleCheck} tone="good" title={`You’re in, ${view.me.nickname}`} text="Waiting for the teacher to start. Keep this page open." />;
  }
  if (view.phase === 'ended' || view.phase === 'podium') {
    if (view.recap) return <EndCard me={view.me} recap={view.recap} podium={view.podium} title={view.title} token={token} />;
    const r = view.me.rank;
    const top = view.podium?.find((p) => p.nickname === view.me.nickname);
    return (
      <Center
        icon={top ? Trophy : view.phase === 'ended' ? Hand : Flag}
        tone={top ? 'gold' : 'neutral'}
        title={view.phase === 'ended' ? 'Thanks for taking part' : top ? 'You made the podium' : 'Quiz finished'}
        text={r ? `You finished #${r} with ${view.me.score.toLocaleString()} points.` : 'Look at the screen.'}
      />
    );
  }
  if (view.phase === 'leaderboard') return <RankCard me={view.me} />;
  if (!slide) return <Center icon={MonitorPlay} title="Look at the screen" />;
  if (!isInteractive(slide.type)) return <Center icon={MonitorPlay} title="Look at the screen" text={slide.question} />;
  if (slide.type === 'buzz' && view.buzz) return <BuzzPad view={view} socket={socket} />;

  const answered = view.myAnswer ?? pending;

  if (view.phase === 'revealed' || view.phase === 'correct') {
    if (view.result && isChoice(slide.type)) return <RevealCards slide={slide} result={view.result} myAnswer={typeof answered === 'number' ? [answered] : Array.isArray(answered) ? answered : null} me={view.me} />;
    if (view.result) return <ResultCard result={view.result} slide={slide} answered={answered !== null} me={view.me} />;
    return <Center icon={BarChart3} title="Results are on the screen" text={answered !== null ? describe(slide, answered) : undefined} />;
  }

  if (answered !== null)
    return (
      <Center icon={DrawnCheck} tone="good" title="Answer received" text={describe(slide, answered)}
        extra={left !== null ? <TimerRing left={left} total={slide.timer} size={64} /> : null} />
    );

  if (view.phase === 'closed')
    return answered === null && slide.timer > 0
      ? <Center icon={Lock} title="Time’s up" text="Voting closed before you answered. Watch the screen for the results." />
      : <Center icon={Lock} title="Voting closed" text={answered !== null ? describe(slide, answered) : 'Wait for the results on the screen.'} />;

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
    <div className="animate-fade-up flex flex-1 flex-col">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          {isScored(slide) && <p className="eyebrow mb-1.5">Quiz</p>}
          <h2 className="text-[27px] font-semibold leading-[1.12] tracking-[-0.03em] text-balance">{slide.question}</h2>
        </div>
        {left !== null && <TimerRing left={left} total={slide.timer} size={52} />}
      </div>
      {isChoice(slide.type) && <ChoiceInput slide={slide} onSubmit={submit} />}
      {slide.type === 'scale' && <ScaleInput slide={slide} onSubmit={submit} />}
      {slide.type === 'rank' && <RankInput slide={slide} onSubmit={submit} />}
      {slide.type === 'type' && <TypeInput onSubmit={submit} />}
      {slide.type === 'draw' && <SketchInput onSubmit={submit} />}
      {err && <p className="mt-3 text-center text-[13px] text-bad">{err}</p>}
    </div>
  );
}

function ChoiceInput({ slide, onSubmit }: { slide: PublicSlide; onSubmit: (v: number | number[]) => void }) {
  const tall = slide.options.length <= 3;
  const multi = !!slide.multi;
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort((a, b) => a - b)));
  return (
    <div className="grid content-start gap-3">
      {multi && <p className="t-footnote -mt-2 text-ink-2">Select all that apply, then submit.</p>}
      {slide.options.map((o, i) => {
        const on = multi && picked.includes(i);
        return (
          <button
            key={i}
            onClick={() => (multi ? toggle(i) : onSubmit(i))}
            aria-pressed={multi ? on : undefined}
            style={{ animation: `fade-up .4s ${i * 50}ms var(--ease-out-quint) both` }}
            className={`answer flex items-center gap-3.5 px-4 text-left text-[19px] font-semibold tracking-[-0.01em] ${tall ? 'min-h-[84px]' : 'min-h-[74px]'} ${on ? 'shadow-[inset_0_0_0_2.5px_var(--cp-ink)]' : ''}`}
          >
            <span className="num grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-[17px] font-semibold text-on-opt" style={{ background: optionColor(i) }}>{letter(i)}</span>
            <span className="py-3">{o}</span>
            {multi && <span className={`ml-auto grid h-7 w-7 shrink-0 place-items-center rounded-full ${on ? 'bg-ink text-ink-inverse' : 'bg-ink/[0.08]'}`}>{on && <Check className="h-4 w-4" strokeWidth={3} />}</span>}
          </button>
        );
      })}
      {multi && (
        <button className="btn-primary mt-1 h-14 text-[17px]" disabled={!picked.length} onClick={() => onSubmit(picked)}>
          Submit {picked.length ? `${picked.length} answer${picked.length === 1 ? '' : 's'}` : 'answers'}
        </button>
      )}
    </div>
  );
}

function ScaleInput({ slide, onSubmit }: { slide: PublicSlide; onSubmit: (v: number[]) => void }) {
  const max = slide.scaleMax ?? 5;
  const [ratings, setRatings] = useState<(number | null)[]>(() => slide.options.map(() => null));
  const done = ratings.every((r) => r !== null);
  return (
    <div className="space-y-4">
      {slide.options.map((statement, i) => (
        <fieldset key={i} className="card p-5">
          <legend className="sr-only">{statement}</legend>
          <p className="mb-4 text-[18px] font-semibold tracking-[-0.01em]">{statement}</p>
          <div className="flex gap-1.5">
            {Array.from({ length: max }, (_, k) => k + 1).map((n) => (
              <button key={n} type="button" onClick={() => setRatings((r) => r.map((x, j) => (j === i ? n : x)))}
                aria-pressed={ratings[i] === n} aria-label={`${statement}: ${n}`}
                className={`num h-12 flex-1 rounded-full text-[16px] font-semibold transition-colors ${ratings[i] === n ? 'bg-ink text-ink-inverse' : 'bg-surface-2 text-ink'}`}>
                {n}
              </button>
            ))}
          </div>
          <div className="mt-2.5 flex justify-between text-[13px] text-ink-2"><span>{slide.scaleLabels?.[0]}</span><span>{slide.scaleLabels?.[1]}</span></div>
        </fieldset>
      ))}
      <button className="btn-primary btn-lg w-full" disabled={!done} onClick={() => onSubmit(ratings as number[])}>Submit</button>
    </div>
  );
}

function RankInput({ slide, onSubmit }: { slide: PublicSlide; onSubmit: (v: number[]) => void }) {
  const [order, setOrder] = useState<number[]>([]);
  // A graded ranking lists the items in the right order, so phones show them shuffled, matching the screen.
  const shown = displayOrder(slide);
  const tap = (i: number) => setOrder((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]));
  const done = order.length === slide.options.length;
  return (
    <div className="space-y-3">
      <p className="t-footnote">{slide.graded ? 'Tap the items in the correct order, first to last. Tap again to undo.' : 'Tap the items in order, favourite first. Tap again to undo.'}</p>
      {shown.map((i) => {
        const o = slide.options[i];
        const pos = order.indexOf(i);
        return (
          <button key={i} onClick={() => tap(i)}
            className={`flex min-h-[68px] w-full items-center gap-3.5 rounded-3xl px-4 text-left text-[18px] font-semibold transition-[background-color,box-shadow] ${pos >= 0 ? 'bg-ink text-ink-inverse' : 'bg-surface shadow-card'}`}>
            <span className={`num grid h-10 w-10 shrink-0 place-items-center rounded-full text-[16px] font-semibold ${pos >= 0 ? 'bg-ink-inverse/15' : 'bg-surface-2 text-ink-3'}`}>
              {pos >= 0 ? pos + 1 : '·'}
            </span>
            {o}
          </button>
        );
      })}
      <div className="flex gap-2 pt-1">
        <button className="btn-secondary btn-lg" onClick={() => setOrder([])} disabled={!order.length}>Reset</button>
        <button className="btn-primary btn-lg flex-1" disabled={!done} onClick={() => onSubmit(order)}>Submit order</button>
      </div>
    </div>
  );
}

function TypeInput({ onSubmit }: { onSubmit: (v: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSubmit(text.trim()); }}>
      <input className="input h-16 rounded-full bg-surface text-center text-[22px] font-semibold" maxLength={60} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
        placeholder="Your answer" aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn-primary btn-lg w-full" disabled={!text.trim()}>Submit</button>
    </form>
  );
}

/** Score in the header: counts up to the new total and flashes once when it changes. */
function ScorePill({ score }: { score: number }) {
  const prev = useRef(score);
  const [from, setFrom] = useState(score);
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (prev.current !== score) {
      setFrom(prev.current);
      setKey((k) => k + 1);
      prev.current = score;
    }
  }, [score]);
  const shown = useCountUp(from, score, true, 900);
  return <span key={key} className={`num rounded-full bg-surface px-3 py-1 text-[14px] font-semibold text-ink ${key ? 'pill-flash' : ''}`}>{shown.toLocaleString()}</span>;
}

function Shell({ children, nickname, avatar, score, rank, offline, theme, door }: { children: ReactNode; nickname?: string; avatar?: number; score?: number; rank?: number | null; offline?: boolean; theme?: string; /** Before joining: the black front door. */ door?: boolean }) {
  return (
    <div className={`theme-bg flex min-h-dvh flex-col overflow-x-clip bg-canvas px-4 text-ink ${door ? 'night' : ''}`} data-slide-theme={theme}>
      <header className="-mx-4 flex h-16 items-center justify-between px-4">
        <Logo className="text-[17px]" mark={26} />
        {nickname && (
          <span className="flex items-center gap-2 text-[14px] font-medium">
            {avatar !== undefined && <Avatar id={avatar} size={24} />}
            {nickname}
            {rank != null && score != null && <ScorePill score={score} />}
          </span>
        )}
      </header>
      {offline && <div className="-mx-4 bg-warn-soft px-4 py-1.5 text-center text-[13px] font-medium text-warn">Reconnecting…</div>}
      {/* Bottom padding keeps buttons clear of the hosting badge in the bottom-right corner. */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col pb-24">{children}</main>
    </div>
  );
}

const TONES = {
  neutral: 'bg-surface text-ink shadow-card',
  good: 'bg-good-fill text-on-good',
  gold: 'bg-accent text-on-accent',
};

/** A check mark that draws itself when an answer is accepted. */
function DrawnCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 12.5l5 5L20 6.5" className="check-draw" />
    </svg>
  );
}

function Center({ icon: Icon, title, text, extra, tone = 'neutral', spin }: { icon: LucideIcon | ((p: { className?: string }) => ReactNode); title: string; text?: string; extra?: ReactNode; tone?: keyof typeof TONES; spin?: boolean }) {
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-3 px-4 pb-10 text-center">
      <span className={`mb-3 grid h-20 w-20 place-items-center rounded-full ${TONES[tone]}`}>
        <Icon className={`h-8 w-8 ${spin ? 'animate-spin' : ''}`} strokeWidth={1.75} />
      </span>
      <h2 className="t-title2 text-balance">{title}</h2>
      {text && <p className="t-body max-w-xs text-ink-2">{text}</p>}
      {extra && <div className="mt-2">{extra}</div>}
    </div>
  );
}

/** After a quiz question: right/wrong, points counting up, answer time and current position. */
function ResultCard({ result, slide, answered, me }: { result: NonNullable<PlayerView['result']>; slide: PublicSlide; answered: boolean; me: PlayerView['me'] }) {
  const { correct, points, ms, correctIndex, accepted, answerText, explanation } = result;
  const shown = useCountUp(0, points, correct, 900, 250);
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-3 px-4 pb-10 text-center">
      <span className={`mb-3 grid h-24 w-24 place-items-center rounded-full ${correct ? 'bg-good-fill text-on-good' : 'bg-bad-soft text-bad'}`}>
        {correct ? <Check className="h-12 w-12" strokeWidth={2.5} /> : <X className="h-12 w-12" strokeWidth={2.5} />}
      </span>
      <h2 className="t-title">{correct ? 'Correct' : answered ? 'Not quite' : 'Time’s up'}</h2>
      {correct ? (
        <>
          <p className="figure text-[84px]">+{shown}</p>
          {ms != null && <p className="num mt-1 flex items-center gap-1.5 text-[13px] text-ink-2"><Zap className="h-3.5 w-3.5" />answered in {seconds(ms)}</p>}
        </>
      ) : (
        <p className="t-body text-ink-2">
          Answer <span className="font-medium text-ink">{answerText ?? (accepted ? accepted.join(' / ') : `${letter(correctIndex ?? 0)} · ${slide.options[correctIndex ?? 0]}`)}</span>
        </p>
      )}
      {explanation && <p className="t-body mt-3 max-w-xs rounded-3xl bg-surface p-5 text-left text-ink-2 shadow-card"><span className="font-medium text-ink">Why: </span>{explanation}</p>}
      {me.rank && <p className="num chip mt-5 h-11 bg-surface px-5 text-[15px]">#{me.rank} · {me.score.toLocaleString()} points</p>}
    </div>
  );
}

/** Leaderboard phase on the phone: position, movement and this round's points being added. */
function RankCard({ me }: { me: PlayerView['me'] }) {
  const total = useCountUp(me.score - me.gained, me.score, true, 1000, 300);
  const moved = me.prevRank != null && me.rank != null ? me.prevRank - me.rank : 0;
  return (
    <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-2 px-4 pb-10 text-center">
      <p className="eyebrow">Your position</p>
      <p className="figure text-[132px]">{me.rank ? `#${me.rank}` : '–'}</p>
      {moved !== 0 && (
        <p className={`num flex items-center gap-1 rounded-full px-3.5 py-1 text-[15px] font-semibold ${moved > 0 ? 'bg-good-fill text-on-good' : 'bg-bad-soft text-bad'}`}>
          {moved > 0 ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
          {Math.abs(moved)} place{Math.abs(moved) === 1 ? '' : 's'}
        </p>
      )}
      <p className="mt-6 text-[17px] text-ink-2"><span className="figure mr-1 text-[44px] text-ink">{total.toLocaleString()}</span> points</p>
      {me.gained > 0 && <p className="num chip mt-2 bg-good-fill text-on-good">+{me.gained} this question</p>}
    </div>
  );
}
