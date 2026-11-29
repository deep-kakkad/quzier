import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronRight, CircleHelp, Crown, EyeOff, Lock, MessageSquare, Minus, Power, Trophy, Users, X, Zap,
} from 'lucide-react';
import { connectSocket } from '../lib/socket';
import { api } from '../lib/api';
import ResultView from '../components/ResultView';
import QR from '../components/QR';
import TimerRing from '../components/TimerRing';
import Logo from '../components/Logo';
import { OPTION_COLORS, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { seconds, useCountdown, useCountUp } from '../lib/hooks';
import { SLIDE_LABELS, isInteractive, isQuiz, type HostView, type QaQuestion, type RankEntry, type RoundSummary, type Slide } from '../../shared/types';

const fmtCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;
type Act = (action: string, extra?: Record<string, unknown>) => void;

export default function Present() {
  const { sessionId } = useParams();
  const nav = useNavigate();
  const [view, setView] = useState<HostView | null>(null);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(true);
  const [floaters, setFloaters] = useState<{ id: string; emoji: string; x: number }[]>([]);
  const sock = useRef<Socket | null>(null);

  useEffect(() => {
    let s: Socket | null = null;
    let cancelled = false;
    api<{ token: string }>('/socket-token')
      .then(({ token }) => {
        if (cancelled) return;
        s = connectSocket({ token });
        sock.current = s;
        s.on('connect', () => {
          setOnline(true);
          s!.emit('host:attach', sessionId, (r: { ok: boolean; error?: string }) => {
            if (!r.ok) setError(r.error ?? 'Could not open session');
          });
        });
        s.on('disconnect', () => setOnline(false));
        s.on('host:view', (v: HostView) => setView(v));
        s.on('host:reaction', (r: { emoji: string; id: string }) => {
          const f = { ...r, x: 6 + Math.random() * 70 };
          setFloaters((list) => [...list.slice(-30), f]);
          setTimeout(() => setFloaters((list) => list.filter((x) => x.id !== f.id)), 2600);
        });
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
      s?.disconnect();
    };
  }, [sessionId]);

  const act: Act = (action, extra = {}) => sock.current?.emit('host:action', { action, ...extra });

  if (error)
    return (
      <div className="grid h-full place-items-center text-center">
        <div>
          <p className="mb-4 text-lg">{error}</p>
          <Link to="/" className="btn-primary">Back to dashboard</Link>
        </div>
      </div>
    );
  if (!view) return <div className="grid h-full place-items-center text-zinc-400">Connecting…</div>;

  const joinUrl = `${location.origin}/join/${view.code}`;
  const joinHost = `${location.host}/join`;
  const connected = view.participants.filter((p) => p.connected).length;
  const onSlide = view.slide && ['open', 'closed', 'revealed'].includes(view.phase);

  return (
    <div className="flex h-dvh flex-col bg-white dark:bg-zinc-950">
      {view.phase !== 'lobby' && view.phase !== 'ended' && (
        <header className="flex items-center justify-between gap-4 border-b border-zinc-100 px-6 py-3 text-zinc-500 dark:border-zinc-900 lg:px-10 lg:text-lg">
          <span className="flex items-center gap-3">
            <span>Join at <b className="font-semibold text-zinc-900 dark:text-white">{joinHost}</b></span>
            <span className="code rounded-md bg-zinc-100 px-2 py-0.5 font-semibold tracking-wider text-zinc-900 dark:bg-zinc-800 dark:text-white">{fmtCode(view.code)}</span>
          </span>
          <span className="flex items-center gap-3 text-sm">
            {!online && <span className="rounded-full bg-amber-100 px-3 py-1 font-medium text-amber-800">Reconnecting…</span>}
            {view.index >= 0 && view.phase !== 'podium' && (
              <span className="num">{view.index + 1} / {view.total}</span>
            )}
          </span>
        </header>
      )}
      {view.index >= 0 && view.phase !== 'podium' && view.phase !== 'ended' && (
        <div className="h-0.5 bg-zinc-100 dark:bg-zinc-900" aria-hidden>
          <div className="h-full bg-zinc-900 transition-[width] duration-500 dark:bg-white" style={{ width: `${((view.index + 1) / view.total) * 100}%` }} />
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {view.phase === 'lobby' && <Lobby view={view} joinUrl={joinUrl} joinHost={joinHost} onKick={(id) => act('kick', { participantId: id })} />}
        {onSlide && <SlideStage view={view} act={act} />}
        {view.phase === 'correct' && view.round && view.slide && <CorrectBoard round={view.round} slide={view.slide} />}
        {view.phase === 'leaderboard' && view.leaderboard && <Leaderboard entries={view.leaderboard} />}
        {view.phase === 'podium' && view.leaderboard && <Podium entries={view.leaderboard.slice(0, 3)} />}
        {view.qaOpen && view.phase !== 'ended' && <QaPanel qa={view.qa} act={act} />}
        <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
          {floaters.map((f) => (
            <span key={f.id} className="absolute bottom-24 text-5xl" style={{ left: `${f.x}%`, animation: 'floatUp 2.6s ease-out forwards' }}>
              {f.emoji}
            </span>
          ))}
        </div>
        {view.phase === 'ended' && (
          <div className="grid h-full place-items-center p-8 text-center">
            <div>
              <Logo className="mb-8 text-xl" />
              <h1 className="text-4xl font-semibold tracking-tight">Session ended</h1>
              <p className="mt-3 text-zinc-500">{view.participants.length} students took part. All answers are saved.</p>
              <div className="mt-8 flex justify-center gap-3">
                <button className="btn-primary" onClick={() => nav(`/results/${view.sessionId}`)}>View results</button>
                <Link to="/" className="btn-secondary">Dashboard</Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {view.phase !== 'ended' && <Controls view={view} connected={connected} act={act} />}
    </div>
  );
}

function Lobby({ view, joinUrl, joinHost, onKick }: { view: HostView; joinUrl: string; joinHost: string; onKick: (id: string) => void }) {
  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col justify-center gap-12 px-8 py-10 lg:px-12">
      <div className="flex flex-col items-center gap-12 md:flex-row md:items-center md:justify-between">
        <div className="text-center md:text-left">
          <p className="eyebrow">{view.title}</p>
          <p className="mt-6 text-2xl text-zinc-600 dark:text-zinc-300 lg:text-3xl">
            Join at <span className="font-semibold text-zinc-900 dark:text-white">{joinHost}</span>
          </p>
          <p className="code mt-3 text-7xl font-semibold tracking-[0.04em] lg:text-[8.5rem] lg:leading-none">{fmtCode(view.code)}</p>
          <p className="mt-5 text-zinc-500">or scan the code with your phone camera</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800">
          <QR text={joinUrl} className="h-52 w-52 lg:h-64 lg:w-64" />
        </div>
      </div>
      <div className="border-t border-zinc-100 pt-8 dark:border-zinc-900">
        <p className="mb-4 flex items-center gap-2 text-zinc-500">
          <Users className="h-4 w-4" />
          {view.participants.length === 0 ? 'Waiting for students to join…' : <span><b className="num text-zinc-900 dark:text-white">{view.participants.length}</b> joined</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          {view.participants.map((p) => (
            <span key={p.id} className={`animate-pop group inline-flex items-center gap-1 rounded-lg border px-3.5 py-1.5 text-lg font-medium ${p.connected ? 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900' : 'border-dashed border-zinc-200 text-zinc-400 dark:border-zinc-800'}`}>
              {p.nickname}
              <button
                onClick={() => confirm(`Remove ${p.nickname} from this session?`) && onKick(p.id)}
                className="-mr-1 ml-1 hidden rounded p-0.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 group-hover:block"
                aria-label={`Remove ${p.nickname}`}
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function SlideHeading({ slide, right }: { slide: Slide; right?: React.ReactNode }) {
  const Icon = SLIDE_ICONS[slide.type];
  return (
    <div className="mb-10 flex items-start justify-between gap-8">
      <div>
        <p className="eyebrow mb-3 flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5" /> {isQuiz(slide.type) ? 'Quiz' : SLIDE_LABELS[slide.type]}
        </p>
        <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-balance lg:text-[3.25rem]">{slide.question}</h1>
      </div>
      {right}
    </div>
  );
}

function SlideStage({ view, act }: { view: HostView; act: Act }) {
  const slide = view.slide!;
  const left = useCountdown(view.timerEndsAt, view.serverNow);

  if (slide.type === 'heading')
    return (
      <div className="mx-auto flex h-full max-w-5xl flex-col justify-center px-10 py-12">
        <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight text-balance lg:text-7xl">{slide.question}</h1>
        {slide.body && <p className="mt-8 max-w-3xl whitespace-pre-line text-2xl leading-relaxed text-zinc-500 lg:text-3xl">{slide.body}</p>}
      </div>
    );

  if (slide.type === 'image')
    return (
      <figure className="flex h-full flex-col items-center justify-center gap-5 p-8">
        {slide.imageUrl && <img src={slide.imageUrl} alt={slide.question || 'Slide image'} className="max-h-[75vh] max-w-full rounded-xl object-contain" />}
        {slide.question && <figcaption className="text-center text-2xl text-zinc-600 dark:text-zinc-300">{slide.question}</figcaption>}
      </figure>
    );

  const revealed = view.phase === 'revealed' && view.result;
  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col px-8 py-10 lg:px-12 lg:py-14">
      <SlideHeading slide={slide} right={left !== null && view.phase === 'open' ? <TimerRing left={left} total={slide.timer} size={88} /> : undefined} />
      <div className="flex flex-1 flex-col justify-center">
        {revealed ? (
          <ResultView slide={slide} result={view.result!} size="xl" onToggleText={(key, hide) => act(hide ? 'hideText' : 'showText', { key })} />
        ) : slide.type === 'type' ? (
          <div className="rounded-2xl border-2 border-dashed border-zinc-200 p-14 text-center text-2xl text-zinc-400 dark:border-zinc-800">
            Type your answer on your phone
          </div>
        ) : slide.type === 'scale' ? (
          <div className="divide-y divide-zinc-100 border-y border-zinc-100 dark:divide-zinc-900 dark:border-zinc-900">
            {slide.options.map((o, i) => (
              <div key={i} className="flex items-center justify-between gap-6 py-5 text-2xl font-medium lg:text-3xl">
                <span>{o}</span>
                <span className="num shrink-0 text-lg font-normal text-zinc-400">1 – {slide.scaleMax ?? 5}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className={`grid gap-3 ${slide.options.length > 3 && slide.type !== 'rank' ? 'md:grid-cols-2' : ''}`}>
            {slide.options.map((o, i) => (
              <div key={i} className="flex items-center gap-4 rounded-xl border border-zinc-200 px-5 py-4 text-2xl font-medium dark:border-zinc-800 lg:text-[1.75rem]">
                <span className="num grid h-10 w-10 shrink-0 place-items-center rounded-lg text-lg font-semibold text-white" style={{ background: OPTION_COLORS[i % 8] }}>
                  {slide.type === 'rank' ? i + 1 : letter(i)}
                </span>
                {o}
              </div>
            ))}
          </div>
        )}
      </div>
      {!revealed && view.phase === 'closed' && (
        <p className="mt-10 flex items-center justify-center gap-2 text-lg text-zinc-500">
          <Lock className="h-4 w-4" /> Voting closed — results hidden until you reveal them
        </p>
      )}
    </div>
  );
}

/** Who answered correctly, fastest first, with points filling in by speed. */
function CorrectBoard({ round, slide }: { round: RoundSummary; slide: Slide }) {
  const answer =
    slide.type === 'type' ? (slide.accepted ?? []).filter(Boolean).join(' / ') : slide.options[slide.correct ?? 0];
  const total = round.correct.length + round.wrong + round.missed;
  const shown = round.correct.slice(0, 10);
  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col px-8 py-10 lg:px-12 lg:py-14">
      <p className="eyebrow mb-3 flex items-center gap-1.5"><Check className="h-3.5 w-3.5" /> Correct answers</p>
      <h1 className="text-4xl font-semibold tracking-tight lg:text-5xl">
        <span className="num">{round.correct.length}</span> of <span className="num">{total}</span> got it right
      </h1>
      <p className="mt-3 text-xl text-zinc-500">
        Answer: <span className="font-medium text-emerald-600 dark:text-emerald-400">{answer}</span>
        {round.speedBonus && round.correct.length > 0 && <> · fastest <b className="font-medium text-zinc-900 dark:text-white">{round.correct[0].nickname}</b> in <span className="num">{seconds(round.correct[0].ms)}</span></>}
      </p>

      {shown.length === 0 ? (
        <p className="mt-16 text-center text-2xl text-zinc-400">Nobody got this one.</p>
      ) : (
        <ol className="mt-10 space-y-2.5">
          {shown.map((c, i) => <CorrectRow key={c.id} pos={i + 1} entry={c} delay={i * 140} speedBonus={round.speedBonus} />)}
        </ol>
      )}
      {round.correct.length > shown.length && (
        <p className="mt-4 text-center text-zinc-500">+ {round.correct.length - shown.length} more</p>
      )}
      <p className="mt-auto pt-8 text-sm text-zinc-400">
        <span className="num">{round.wrong}</span> wrong · <span className="num">{round.missed}</span> didn’t answer
        {round.speedBonus ? ' · faster answers earn up to 1000 points' : ' · 1000 points for every correct answer'}
      </p>
    </div>
  );
}

function CorrectRow({ pos, entry, delay, speedBonus }: { pos: number; entry: RoundSummary['correct'][number]; delay: number; speedBonus: boolean }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGo(true), delay + 150);
    return () => clearTimeout(t);
  }, [delay]);
  const points = useCountUp(0, entry.points, go, 900);
  return (
    <li className="flex items-center gap-5" style={{ animation: `slideIn .35s ${delay}ms ease-out both` }}>
      <span className="num w-8 text-right text-xl text-zinc-400">{pos}</span>
      <div className="relative h-14 flex-1 overflow-hidden rounded-lg bg-zinc-50 dark:bg-zinc-900">
        <div className="absolute inset-y-0 left-0 bg-emerald-500/15 transition-[width] duration-[900ms] ease-out dark:bg-emerald-400/15"
          style={{ width: go ? `${(entry.points / 1000) * 100}%` : '0%' }} />
        <div className="relative flex h-full items-center justify-between px-5 text-2xl">
          <span className="font-medium">{entry.nickname}</span>
          <span className="flex items-center gap-5">
            {speedBonus && (
              <span className="num flex items-center gap-1 text-lg text-zinc-500"><Zap className="h-4 w-4" />{seconds(entry.ms)}</span>
            )}
            <span className="num w-24 text-right font-semibold text-emerald-700 dark:text-emerald-400">+{points}</span>
          </span>
        </div>
      </div>
    </li>
  );
}

const ROW_H = 64; // px, leaderboard row pitch

/** Top 10: rows start at their previous position and score, then slide to the new order while the points are added. */
function Leaderboard({ entries }: { entries: RankEntry[] }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setStage(1), 900);
    return () => clearTimeout(t);
  }, []);
  const before = useMemo(() => {
    // Previous order among the people shown; anyone new to the top 10 enters from below.
    const ordered = [...entries].sort((a, b) => (a.prevRank ?? a.rank) - (b.prevRank ?? b.rank) || a.nickname.localeCompare(b.nickname));
    return new Map(ordered.map((e, i) => [e.id, i]));
  }, [entries]);
  const max = Math.max(1, ...entries.map((e) => e.score));
  return (
    <div className="mx-auto flex min-h-full max-w-4xl flex-col px-8 py-10 lg:py-14">
      <p className="eyebrow mb-3 flex items-center gap-1.5"><Trophy className="h-3.5 w-3.5" /> Leaderboard</p>
      <h1 className="mb-10 text-4xl font-semibold tracking-tight lg:text-5xl">Top {Math.min(10, entries.length)}</h1>
      {entries.length === 0 && <p className="text-zinc-500">No scores yet.</p>}
      <ol className="relative" style={{ height: entries.length * ROW_H }}>
        {entries.map((e, i) => (
          <LeaderRow key={e.id} entry={e} max={max} top={(stage ? i : (before.get(e.id) ?? i)) * ROW_H} live={stage === 1} />
        ))}
      </ol>
    </div>
  );
}

function LeaderRow({ entry, max, top, live }: { entry: RankEntry; max: number; top: number; live: boolean }) {
  const gained = entry.gained ?? 0;
  const score = useCountUp(entry.score - gained, entry.score, live, 1000);
  const moved = (entry.prevRank ?? entry.rank) - entry.rank;
  return (
    <li className="absolute inset-x-0 flex items-center gap-4 transition-[top] duration-700 ease-[cubic-bezier(.2,.8,.2,1)]" style={{ top, height: ROW_H - 10 }}>
      <span className="num w-8 text-right text-2xl font-semibold text-zinc-400">{live ? entry.rank : entry.prevRank ?? entry.rank}</span>
      <span className="flex w-8 justify-center" aria-label={moved > 0 ? `up ${moved}` : moved < 0 ? `down ${-moved}` : 'no change'}>
        {live && moved > 0 && <span className="num flex items-center text-sm font-semibold text-emerald-600 animate-pop"><ArrowUp className="h-4 w-4" />{moved}</span>}
        {live && moved < 0 && <span className="num flex items-center text-sm font-semibold text-red-500 animate-pop"><ArrowDown className="h-4 w-4" />{-moved}</span>}
        {live && moved === 0 && <Minus className="h-4 w-4 text-zinc-300 dark:text-zinc-700" />}
      </span>
      <div className="relative h-full flex-1 overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="absolute inset-y-0 left-0 bg-zinc-100 transition-[width] duration-1000 ease-out dark:bg-zinc-800" style={{ width: `${(100 * score) / max}%` }} />
        <div className="relative flex h-full items-center justify-between px-5 text-2xl">
          <span className="flex items-center gap-2 font-medium">
            {live && entry.rank === 1 && <Crown className="h-5 w-5 text-amber-500" />}
            {entry.nickname}
          </span>
          <span className="flex items-center gap-4">
            {gained > 0 && (
              <span className={`num rounded-md bg-emerald-50 px-2 py-0.5 text-base font-semibold text-emerald-700 transition-opacity duration-500 dark:bg-emerald-950 dark:text-emerald-300 ${live ? 'opacity-100' : 'opacity-0'}`}>
                +{gained}
              </span>
            )}
            <span className="num w-28 text-right font-semibold">{score.toLocaleString()}</span>
          </span>
        </div>
      </div>
    </li>
  );
}

function Podium({ entries }: { entries: RankEntry[] }) {
  useEffect(() => {
    if (entries.length) burst();
    return stopConfetti;
  }, [entries.length]);
  const slots = [entries[1], entries[0], entries[2]];
  const heights = ['h-40', 'h-56', 'h-28'];
  const delays = [0.6, 1.2, 0];
  return (
    <div className="flex h-full flex-col items-center justify-center p-8">
      <p className="eyebrow mb-3 flex items-center gap-1.5"><Trophy className="h-3.5 w-3.5" /> Final results</p>
      <h1 className="mb-14 text-5xl font-semibold tracking-tight">Winners</h1>
      <div className="flex items-end gap-4 lg:gap-6">
        {slots.map((e, i) =>
          e ? (
            <div key={e.id} className="flex w-40 flex-col items-center lg:w-56" style={{ animation: `pop .4s ${delays[i]}s both` }}>
              {i === 1 && <Crown className="mb-2 h-8 w-8 text-amber-500" />}
              <span className="max-w-full truncate text-2xl font-semibold lg:text-3xl">{e.nickname}</span>
              <span className="num mb-4 text-lg text-zinc-500">{e.score.toLocaleString()}</span>
              <div className={`animate-rise flex w-full items-start justify-center rounded-t-xl pt-4 ${heights[i]} ${i === 1 ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'}`}
                style={{ animationDelay: `${delays[i]}s` }}>
                <span className="num text-4xl font-semibold">{e.rank}</span>
              </div>
            </div>
          ) : (
            <div key={i} className="w-40 lg:w-56" />
          ),
        )}
      </div>
    </div>
  );
}

function QaPanel({ qa, act }: { qa: QaQuestion[]; act: Act }) {
  const visible = qa.filter((q) => !q.hidden);
  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-white px-8 py-10 dark:bg-zinc-950 lg:px-12 lg:py-14">
      <div className="mx-auto max-w-5xl">
        <div className="mb-10 flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow mb-3 flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5" /> Q&amp;A</p>
            <h1 className="text-4xl font-semibold tracking-tight lg:text-5xl">Questions from the class</h1>
          </div>
          <button className="btn-secondary" onClick={() => act('qaToggle')}><X className="h-4 w-4" /> Close Q&amp;A</button>
        </div>
        {visible.length === 0 && <p className="text-xl text-zinc-500">No questions yet. Students can ask from the Q&amp;A button on their phones.</p>}
        <ul className="divide-y divide-zinc-100 border-y border-zinc-100 dark:divide-zinc-900 dark:border-zinc-900">
          {visible.map((q) => (
            <li key={q.id} className={`animate-pop flex items-start gap-6 py-5 ${q.answered ? 'opacity-45' : ''}`}>
              <span className="flex w-14 shrink-0 flex-col items-center rounded-lg border border-zinc-200 py-1.5 dark:border-zinc-800">
                <ArrowUp className="h-4 w-4 text-zinc-400" />
                <span className="num text-xl font-semibold">{q.votes}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-2xl leading-snug lg:text-[1.75rem] ${q.answered ? 'line-through' : ''}`}>{q.text}</p>
                <p className="mt-1.5 text-sm text-zinc-500">{q.author}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button className="btn-ghost" onClick={() => act('qaAnswered', { questionId: q.id })}>
                  <Check className="h-4 w-4" /> {q.answered ? 'Undo' : 'Answered'}
                </button>
                <button className="btn-ghost text-zinc-500" onClick={() => act('qaHide', { questionId: q.id })} aria-label="Hide question">
                  <EyeOff className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Controls({ view, connected, act }: { view: HostView; connected: number; act: Act }) {
  const slide = view.slide;
  const interactive = slide && isInteractive(slide.type);
  const quiz = slide && isQuiz(slide.type);
  const isLast = view.index === view.total - 1;
  const winners = isLast && view.hasQuiz && view.participants.length > 0;
  const nextLabel = isLast ? (winners ? 'Show winners' : 'Finish') : 'Next';

  let primary: { label: string; action: string } = { label: nextLabel, action: 'next' };
  if (view.phase === 'lobby') primary = { label: 'Start', action: 'next' };
  else if (interactive && (view.phase === 'open' || view.phase === 'closed')) primary = { label: 'Reveal results', action: 'reveal' };
  else if (view.phase === 'revealed' && quiz) primary = { label: 'Who got it right', action: 'correct' };
  else if (view.phase === 'correct') primary = { label: 'Leaderboard', action: 'leaderboard' };
  else if (view.phase === 'podium') primary = { label: 'End session', action: 'end' };

  const showNext = primary.action !== 'next' && view.phase !== 'podium' && view.phase !== 'lobby';
  const openQs = view.qa.filter((q) => !q.hidden && !q.answered).length;

  // Right padding keeps buttons clear of the "Powered by Netlify" badge (fixed, 201x64, bottom-right) on free hosting.
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 bg-zinc-50/80 px-4 pt-3 pb-[76px] dark:border-zinc-800 dark:bg-zinc-900/60 sm:pb-3 sm:pl-6 sm:pr-[220px]">
      <button className="btn-ghost" onClick={() => act('prev')} disabled={view.phase === 'lobby'}>
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      <div className="flex flex-1 items-center justify-center gap-2 text-sm">
        {interactive && ['open', 'closed', 'revealed'].includes(view.phase) ? (
          <span className="num rounded-md border border-zinc-200 bg-white px-3 py-1.5 font-medium dark:border-zinc-700 dark:bg-zinc-800" aria-live="polite">
            {view.answered} / {connected} answered
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-zinc-500"><Users className="h-4 w-4" /><span className="num">{connected}</span> connected</span>
        )}
        {interactive && view.phase === 'open' && (
          <button className="btn-ghost" onClick={() => act('close')}><Lock className="h-4 w-4" /> Close voting</button>
        )}
        {(view.phase === 'leaderboard' || view.phase === 'correct') && (
          <button className="btn-ghost" onClick={() => act('results')}>Back to results</button>
        )}
        {view.confused > 0 && view.phase !== 'lobby' && (
          <span className="flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 font-medium text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-900" aria-live="polite">
            <CircleHelp className="h-4 w-4" /><span className="num">{view.confused}</span> confused
          </span>
        )}
        <button className={view.qaOpen ? 'btn-primary' : 'btn-ghost'} aria-pressed={view.qaOpen} onClick={() => act('qaToggle')}>
          <MessageSquare className="h-4 w-4" /> Q&amp;A{openQs > 0 && <span className="num">({openQs})</span>}
        </button>
      </div>

      <button className="btn-ghost text-zinc-500" onClick={() => confirm('End this session for everyone? Results are saved.') && act('end')}>
        <Power className="h-4 w-4" /> End
      </button>
      {showNext && (
        <button className="btn-secondary" onClick={() => act('next')}>
          {nextLabel} <ArrowRight className="h-4 w-4" />
        </button>
      )}
      <button className="btn-primary px-5" onClick={() => act(primary.action)}>
        {primary.label} <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
