import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { connectSocket } from '../lib/socket';
import { api } from '../lib/api';
import ResultView from '../components/ResultView';
import QR from '../components/QR';
import TimerRing from '../components/TimerRing';
import Logo from '../components/Logo';
import { OPTION_COLORS, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { useCountdown } from '../lib/hooks';
import { isInteractive, isQuiz, type HostView, type QaQuestion, type RankEntry } from '../../shared/types';

const fmtCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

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
        wire(s);
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
      s?.disconnect();
    };
  }, [sessionId]);

  function wire(s: Socket) {
    const attach = () =>
      s.emit('host:attach', sessionId, (r: { ok: boolean; error?: string }) => {
        if (!r.ok) setError(r.error ?? 'Could not open session');
      });
    s.on('connect', () => {
      setOnline(true);
      attach();
    });
    s.on('disconnect', () => setOnline(false));
    s.on('host:view', (v: HostView) => setView(v));
    s.on('host:reaction', (r: { emoji: string; id: string }) => {
      const f = { ...r, x: 8 + Math.random() * 74 };
      setFloaters((list) => [...list.slice(-30), f]);
      setTimeout(() => setFloaters((list) => list.filter((x) => x.id !== f.id)), 2600);
    });
  }

  const act = (action: string, extra: Record<string, unknown> = {}) => sock.current?.emit('host:action', { action, ...extra });

  if (error)
    return (
      <div className="grid h-full place-items-center text-center">
        <div>
          <p className="mb-4 text-lg">{error}</p>
          <Link to="/" className="btn-primary">Back to dashboard</Link>
        </div>
      </div>
    );
  if (!view) return <div className="grid h-full place-items-center text-slate-400">Connecting…</div>;

  const joinUrl = `${location.origin}/join/${view.code}`;
  const joinHost = `${location.host}/join`;
  const connected = view.participants.filter((p) => p.connected).length;

  return (
    <div className="flex h-dvh flex-col bg-white dark:bg-slate-950">
      {/* Join strip (hidden in the lobby, which shows it big) */}
      {view.phase !== 'lobby' && view.phase !== 'ended' && (
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-2.5 text-slate-500 dark:border-slate-800 lg:text-lg">
          <span>
            Join at <b className="text-slate-900 dark:text-white">{joinHost}</b> · code{' '}
            <b className="tracking-wider text-slate-900 dark:text-white">{fmtCode(view.code)}</b>
          </span>
          <span className="flex items-center gap-3">
            {!online && <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">Reconnecting…</span>}
            <span className="text-sm">{view.index >= 0 && view.phase !== 'podium' ? `${view.index + 1} / ${view.total}` : ''}</span>
          </span>
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {view.phase === 'lobby' && <Lobby view={view} joinUrl={joinUrl} joinHost={joinHost} onKick={(id) => act('kick', { participantId: id })} />}
        {view.slide && (view.phase === 'open' || view.phase === 'closed' || view.phase === 'revealed') && <SlideStage view={view} act={act} />}
        {view.phase === 'leaderboard' && view.leaderboard && <Leaderboard entries={view.leaderboard} />}
        {view.phase === 'podium' && view.leaderboard && <Podium entries={view.leaderboard.slice(0, 3)} />}
        {view.qaOpen && view.phase !== 'ended' && <QaPanel qa={view.qa} act={act} />}
        {/* Live emoji reactions float up the screen. */}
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
              <Logo className="mb-6 text-2xl" />
              <h1 className="text-4xl font-bold">Session ended</h1>
              <p className="mt-3 text-slate-500">{view.participants.length} students took part. All answers are saved.</p>
              <div className="mt-8 flex justify-center gap-3">
                <button className="btn-primary" onClick={() => nav(`/results/${view.sessionId}`)}>View results</button>
                <Link to="/" className="btn-secondary">Dashboard</Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Controls */}
      {view.phase !== 'ended' && (
        <Controls view={view} connected={connected} act={act} />
      )}
    </div>
  );
}

function Lobby({ view, joinUrl, joinHost, onKick }: { view: HostView; joinUrl: string; joinHost: string; onKick: (id: string) => void }) {
  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col justify-center gap-10 p-8">
      <div className="flex flex-col items-center gap-10 md:flex-row md:justify-between">
        <div className="text-center md:text-left">
          <p className="text-xl text-slate-500 lg:text-2xl">{view.title}</p>
          <p className="mt-6 text-2xl lg:text-3xl">
            Go to <b>{joinHost}</b> and enter
          </p>
          <p className="mt-2 text-7xl font-extrabold tracking-[0.12em] text-brand-600 tabular-nums lg:text-9xl">{fmtCode(view.code)}</p>
          <p className="mt-4 text-lg text-slate-500">or scan the QR code with your phone camera</p>
        </div>
        <QR text={joinUrl} className="h-56 w-56 shadow-lg ring-1 ring-slate-200 lg:h-72 lg:w-72" />
      </div>
      <div>
        <p className="mb-3 text-lg font-semibold">
          {view.participants.length === 0 ? 'Waiting for students to join…' : `${view.participants.length} joined`}
        </p>
        <div className="flex flex-wrap gap-2">
          {view.participants.map((p) => (
            <span key={p.id} className={`animate-pop group inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-lg font-semibold ${p.connected ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100' : 'bg-slate-100 text-slate-400 dark:bg-slate-800'}`}>
              {p.nickname}
              <button
                onClick={() => confirm(`Remove ${p.nickname} from this session?`) && onKick(p.id)}
                className="ml-1 hidden h-6 w-6 place-items-center rounded-full text-base text-slate-400 hover:bg-red-100 hover:text-red-600 group-hover:grid"
                aria-label={`Remove ${p.nickname}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function SlideStage({ view, act }: { view: HostView; act: (a: string, x?: Record<string, unknown>) => void }) {
  const slide = view.slide!;
  const left = useCountdown(view.timerEndsAt, view.serverNow);

  if (slide.type === 'heading')
    return (
      <div className="grid h-full place-items-center p-10 text-center">
        <div className="max-w-5xl">
          <h1 className="text-5xl font-bold leading-tight lg:text-7xl">{slide.question}</h1>
          {slide.body && <p className="mt-8 whitespace-pre-line text-2xl text-slate-500 lg:text-3xl">{slide.body}</p>}
        </div>
      </div>
    );

  if (slide.type === 'image')
    return (
      <figure className="flex h-full flex-col items-center justify-center gap-5 p-8">
        {slide.imageUrl && <img src={slide.imageUrl} alt={slide.question || 'Slide image'} className="max-h-[75vh] max-w-full rounded-2xl object-contain shadow-sm" />}
        {slide.question && <figcaption className="text-center text-2xl text-slate-600 dark:text-slate-300 lg:text-3xl">{slide.question}</figcaption>}
      </figure>
    );

  const revealed = view.phase === 'revealed' && view.result;
  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col p-8 lg:p-12">
      <div className="mb-8 flex items-start justify-between gap-6">
        <div>
          {isQuiz(slide.type) && <p className="mb-2 text-sm font-semibold uppercase tracking-widest text-brand-600">Quiz</p>}
          <h1 className="text-4xl font-bold leading-tight lg:text-5xl">{slide.question}</h1>
        </div>
        {left !== null && view.phase === 'open' && <TimerRing left={left} total={slide.timer} size={96} />}
      </div>
      <div className="flex flex-1 flex-col justify-center">
        {revealed ? (
          <ResultView slide={slide} result={view.result!} size="xl" onToggleText={(key, hide) => act(hide ? 'hideText' : 'showText', { key })} />
        ) : slide.type === 'type' ? (
          <div className="rounded-3xl border-4 border-dashed border-slate-200 p-12 text-center text-3xl font-semibold text-slate-400 dark:border-slate-800">
            ⌨️ Type your answer on your phone
          </div>
        ) : slide.type === 'scale' ? (
          <div className="space-y-6">
            {slide.options.map((o, i) => (
              <div key={i} className="flex items-center justify-between gap-6 rounded-2xl border-2 border-slate-100 px-6 py-5 text-2xl font-semibold dark:border-slate-800 lg:text-3xl">
                <span>{o}</span>
                <span className="shrink-0 text-lg font-normal text-slate-500">1 – {slide.scaleMax ?? 5}</span>
              </div>
            ))}
            {slide.scaleLabels?.some(Boolean) && (
              <p className="text-center text-lg text-slate-500">1 = {slide.scaleLabels[0]} · {slide.scaleMax ?? 5} = {slide.scaleLabels[1]}</p>
            )}
          </div>
        ) : (
          <div className={`grid gap-4 ${slide.options.length > 3 && slide.type !== 'rank' ? 'md:grid-cols-2' : ''}`}>
            {slide.options.map((o, i) => (
              <div key={i} className="flex items-center gap-4 rounded-2xl border-2 border-slate-100 px-5 py-4 text-2xl font-semibold dark:border-slate-800 lg:text-3xl">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl text-xl text-white" style={{ background: OPTION_COLORS[i % 8] }}>
                  {slide.type === 'rank' ? '•' : letter(i)}
                </span>
                {o}
              </div>
            ))}
            {slide.type === 'rank' && <p className="text-center text-lg text-slate-500">Put these in order on your phone</p>}
          </div>
        )}
      </div>
      {!revealed && view.phase === 'closed' && (
        <p className="mt-8 text-center text-xl font-semibold text-slate-500">Voting closed · results hidden until you reveal them</p>
      )}
    </div>
  );
}

function QaPanel({ qa, act }: { qa: QaQuestion[]; act: (a: string, x?: Record<string, unknown>) => void }) {
  const visible = qa.filter((q) => !q.hidden);
  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-white p-8 dark:bg-slate-950 lg:p-12">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8 flex items-center justify-between gap-4">
          <h1 className="text-4xl font-bold lg:text-5xl">Questions from the class</h1>
          <button className="btn-secondary" onClick={() => act('qaToggle')}>Close Q&amp;A</button>
        </div>
        {visible.length === 0 && <p className="text-2xl text-slate-500">No questions yet. Students can ask from the Q&amp;A button on their phones.</p>}
        <ul className="space-y-3">
          {visible.map((q) => (
            <li key={q.id} className={`animate-pop flex items-start gap-5 rounded-2xl border-2 p-5 ${q.answered ? 'border-slate-100 opacity-50 dark:border-slate-800' : 'border-slate-200 dark:border-slate-700'}`}>
              <span className="flex w-14 shrink-0 flex-col items-center rounded-xl bg-brand-50 py-2 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100">
                <span className="text-sm">▲</span>
                <span className="text-2xl font-bold tabular-nums">{q.votes}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-2xl font-medium leading-snug lg:text-3xl ${q.answered ? 'line-through' : ''}`}>{q.text}</p>
                <p className="mt-1 text-sm text-slate-500">{q.author}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button className="btn-ghost" onClick={() => act('qaAnswered', { questionId: q.id })}>{q.answered ? 'Undo' : '✓ Answered'}</button>
                <button className="btn-danger" onClick={() => act('qaHide', { questionId: q.id })} aria-label="Hide question">Hide</button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Leaderboard({ entries }: { entries: RankEntry[] }) {
  const max = Math.max(1, ...entries.map((e) => e.score));
  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col justify-center p-8">
      <h1 className="mb-10 text-center text-5xl font-bold">Leaderboard</h1>
      {entries.length === 0 && <p className="text-center text-slate-500">No scores yet.</p>}
      <ol className="space-y-4">
        {entries.map((e, i) => (
          <li key={e.id} className="animate-pop flex items-center gap-5" style={{ animationDelay: `${i * 80}ms` }}>
            <span className="w-10 text-right text-3xl font-bold text-slate-400 tabular-nums">{e.rank}</span>
            <div className="relative h-16 flex-1 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800">
              <div className="absolute inset-y-0 left-0 rounded-2xl bg-brand-500/20 transition-[width] duration-700" style={{ width: `${(100 * e.score) / max}%` }} />
              <div className="relative flex h-full items-center justify-between px-6 text-2xl font-semibold">
                <span>{e.nickname}</span>
                <span className="tabular-nums">{e.score.toLocaleString()}</span>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Podium({ entries }: { entries: RankEntry[] }) {
  useEffect(() => {
    if (entries.length) burst();
    return stopConfetti;
  }, [entries.length]);
  // Order on stage: 2nd, 1st, 3rd.
  const slots = [entries[1], entries[0], entries[2]];
  const heights = ['h-40', 'h-56', 'h-28'];
  const medal = ['🥈', '🥇', '🥉'];
  return (
    <div className="flex h-full flex-col items-center justify-center p-8">
      <h1 className="mb-12 text-5xl font-bold">🏆 Winners</h1>
      <div className="flex items-end gap-4 lg:gap-8">
        {slots.map((e, i) =>
          e ? (
            <div key={e.id} className="flex w-40 flex-col items-center lg:w-56" style={{ animation: `pop .4s ${[0.6, 1.2, 0][i]}s both` }}>
              <span className="text-5xl">{medal[i]}</span>
              <span className="mt-2 max-w-full truncate text-2xl font-bold lg:text-3xl">{e.nickname}</span>
              <span className="mb-3 text-lg text-slate-500 tabular-nums">{e.score.toLocaleString()} pts</span>
              <div
                className={`animate-rise w-full rounded-t-2xl ${heights[i]} ${i === 1 ? 'bg-brand-600' : 'bg-brand-500/40'} grid place-items-start justify-center pt-4 text-4xl font-extrabold text-white`}
                style={{ animationDelay: `${[0.6, 1.2, 0][i]}s` }}
              >
                {e.rank}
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

function Controls({ view, connected, act }: { view: HostView; connected: number; act: (a: string, x?: Record<string, unknown>) => void }) {
  const slide = view.slide;
  const interactive = slide && isInteractive(slide.type);
  const quiz = slide && isQuiz(slide.type);
  const isLast = view.index === view.total - 1;

  let primary: { label: string; action: string } = { label: 'Next →', action: 'next' };
  if (view.phase === 'lobby') primary = { label: 'Start ▶', action: 'next' };
  else if (interactive && (view.phase === 'open' || view.phase === 'closed')) primary = { label: 'Reveal results', action: 'reveal' };
  else if (view.phase === 'revealed' && quiz) primary = { label: 'Show leaderboard', action: 'leaderboard' };
  else if (view.phase === 'podium') primary = { label: 'End session', action: 'end' };
  else if (isLast && view.hasQuiz && view.participants.length > 0) primary = { label: 'Show winners 🏆', action: 'next' };
  else if (isLast) primary = { label: 'Finish', action: 'next' };

  const showNext = primary.action !== 'next' && view.phase !== 'podium';

  // Right/bottom padding keeps buttons clear of the "Powered by Netlify" badge (fixed, 201x64, bottom-right) on free hosting.
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-4 pt-3 pb-[76px] dark:border-slate-800 dark:bg-slate-900 sm:pb-3 sm:pl-6 sm:pr-[220px]">
      <button className="btn-ghost" onClick={() => act('prev')} disabled={view.phase === 'lobby'}>← Back</button>

      <div className="flex flex-1 items-center justify-center gap-4 text-sm sm:text-base">
        {interactive && (view.phase === 'open' || view.phase === 'closed' || view.phase === 'revealed') ? (
          <span className="rounded-full bg-white px-4 py-1.5 font-semibold tabular-nums shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700" aria-live="polite">
            {view.answered} / {connected} answered
          </span>
        ) : (
          <span className="text-slate-500">{connected} connected</span>
        )}
        {interactive && view.phase === 'open' && (
          <button className="btn-ghost" onClick={() => act('close')}>Close voting</button>
        )}
        {view.phase === 'leaderboard' && <button className="btn-ghost" onClick={() => act('results')}>Back to results</button>}
        {view.confused > 0 && view.phase !== 'lobby' && (
          <span className="rounded-full bg-amber-100 px-3 py-1.5 font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200" aria-live="polite">
            😕 {view.confused} confused
          </span>
        )}
        <button className={`btn ${view.qaOpen ? 'bg-brand-600 text-white' : 'btn-ghost'}`} onClick={() => act('qaToggle')}>
          💬 Q&amp;A{view.qa.filter((q) => !q.hidden && !q.answered).length > 0 && ` (${view.qa.filter((q) => !q.hidden && !q.answered).length})`}
        </button>
      </div>

      <button
        className="btn-ghost text-slate-500"
        onClick={() => confirm('End this session for everyone? Results are saved.') && act('end')}
      >
        End
      </button>
      {showNext && <button className="btn-secondary" onClick={() => act('next')}>{isLast ? (view.hasQuiz && view.participants.length ? 'Winners →' : 'Finish') : 'Next →'}</button>}
      <button className="btn-primary px-6" onClick={() => act(primary.action)}>{primary.label}</button>
    </div>
  );
}
