import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronRight, CircleHelp, Crown, EyeOff, Flame, Lock, MessageSquare, Minus, Power, RotateCcw, Trophy, Users, X, Zap,
} from 'lucide-react';
import { connectSocket } from '../lib/socket';
import { api } from '../lib/api';
import ResultView from '../components/ResultView';
import PhotoFinish from '../components/PhotoFinish';
import QR from '../components/QR';
import TimerRing from '../components/TimerRing';
import Logo from '../components/Logo';
import { LiveDot, TwoTone, useDialog } from '../components/ui';
import { Avatar } from '../lib/avatars';
import { optionColor, letter } from '../lib/colors';
import { burst, stopConfetti } from '../lib/confetti';
import { SLIDE_ICONS } from '../lib/slideIcons';
import { seconds, useCountdown, useCountUp } from '../lib/hooks';
import { DEFAULT_POINTS, SLIDE_LABELS, correctSet, displayOrder, isInteractive, isQuiz, isScored, type EndSummary, type HostView, type QaQuestion, type RankEntry, type RoundSummary, type Slide } from '../../shared/types';

const fmtCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;
type Act = (action: string, extra?: Record<string, unknown>) => void;

/** The one button a presenter needs next, given where the session is. */
function primaryFor(view: HostView): { label: string; action: string } {
  const slide = view.slide;
  const interactive = slide && isInteractive(slide.type);
  const quiz = slide && isScored(slide);
  const isLast = view.index === view.total - 1;
  const winners = isLast && view.hasQuiz && view.participants.length > 0;
  if (view.phase === 'lobby') return { label: 'Start', action: 'next' };
  if (view.buzz && view.phase === 'open') return { label: 'Show answer', action: 'reveal' };
  if (view.buzz && view.phase === 'revealed') return { label: 'Leaderboard', action: 'leaderboard' };
  if (interactive && (view.phase === 'open' || view.phase === 'closed')) return { label: 'Reveal results', action: 'reveal' };
  if (view.phase === 'revealed' && quiz) return { label: 'Who got it right', action: 'correct' };
  if (view.phase === 'correct') return { label: 'Leaderboard', action: 'leaderboard' };
  if (view.phase === 'podium') return { label: 'End session', action: 'end' };
  return { label: isLast ? (winners ? 'Show winners' : 'Finish') : 'Next', action: 'next' };
}

export default function Present() {
  const { sessionId } = useParams();
  const nav = useNavigate();
  const dialog = useDialog();
  const [view, setView] = useState<HostView | null>(null);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(true);
  const [floaters, setFloaters] = useState<{ id: string; emoji: string; nickname?: string; x: number }[]>([]);
  const sock = useRef<Socket | null>(null);
  const viewRef = useRef<HostView | null>(null);
  viewRef.current = view;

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
        s.on('host:reaction', (r: { emoji: string; id: string; nickname?: string }) => {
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

  // Keyboard: → / Space / Enter = main action, ← = back, Q = Q&A, Esc closes Q&A.
  // While someone is answering a buzzer question: R = right, W = wrong, S = skip, and a clicker's → does nothing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = viewRef.current;
      if (!v || v.phase === 'ended' || (e.target as HTMLElement)?.closest('input, textarea, [role=dialog]')) return;
      const up = v.phase === 'open' ? v.buzz?.entries.find((x) => x.status === 'up') : undefined;
      if (up && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const verdict = { r: 'buzzRight', w: 'buzzWrong', s: 'buzzSkip' }[e.key.toLowerCase()];
        if (verdict) return act(verdict, { participantId: up.id });
      }
      if (up && (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter')) return;
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        const p = primaryFor(v);
        if (p.action !== 'end') act(p.action);
      } else if (e.key === 'ArrowLeft') act('prev');
      else if (e.key.toLowerCase() === 'q') act('qaToggle');
      else if (e.key === 'Escape' && v.qaOpen) act('qaToggle');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error)
    return (
      <div className="grid h-full place-items-center text-center">
        <div>
          <p className="t-body mb-4">{error}</p>
          <Link to="/" className="btn-primary">Back to dashboard</Link>
        </div>
      </div>
    );
  if (!view) return <div className="grid h-full place-items-center text-ink-3">Connecting…</div>;

  const joinUrl = `${location.origin}/join/${view.code}`;
  const joinHost = `${location.host}/join`;
  const connected = view.participants.filter((p) => p.connected).length;
  const onSlide = view.slide && ['open', 'closed', 'revealed'].includes(view.phase);

  return (
    <div className="desk flex h-dvh flex-col text-ink" data-slide-theme={view.theme}>
      {view.phase !== 'lobby' && view.phase !== 'ended' && (
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-4 text-[13px] whitespace-nowrap text-ink-2 sm:px-8 sm:text-[16px] lg:px-12">
          <span className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="truncate">Join at <span className="font-medium text-ink">{joinHost}</span></span>
            <span className="num rounded-full bg-surface px-2.5 py-1 font-semibold tracking-[0.06em] sm:px-3.5 text-ink">{fmtCode(view.code)}</span>
          </span>
          <span className="flex items-center gap-4 sm:text-[15px]">
            {!online && <span className="chip bg-warn-soft text-warn">Reconnecting…</span>}
            {view.index >= 0 && view.phase !== 'podium' && <span className="num text-ink-2">{view.index + 1} of {view.total}</span>}
          </span>
        </header>
      )}
      {view.index >= 0 && view.phase !== 'podium' && view.phase !== 'ended' && (
        <div className="mx-6 mb-3 h-1.5 shrink-0 overflow-hidden rounded-full bg-ink/10 lg:mx-8" aria-hidden>
          <div className="h-full rounded-full bg-ink transition-[width] duration-500 ease-[var(--ease-out-quint)]" style={{ width: `${((view.index + 1) / view.total) * 100}%` }} />
        </div>
      )}

      <div className="relative min-h-0 flex-1 px-6 pt-1 pb-3 lg:px-8">
      <div
        data-tiles={view.phase === 'lobby' || view.phase === 'podium' || view.phase === 'ended' ? '' : undefined}
        className="theme-bg stage relative h-full overflow-y-auto rounded-[28px] bg-canvas"
        data-slide-theme={view.theme}
        data-state={view.phase === 'open' ? 'open' : view.phase === 'revealed' || view.phase === 'correct' ? 'revealed' : undefined}
      >
      <span className="aurora-2 hidden [[data-slide-theme=sorbet]_&]:block [[data-slide-theme=ocean]_&]:block" aria-hidden />
      <div key={`${view.phase === 'open' || view.phase === 'closed' || (view.buzz && view.phase === 'revealed') ? 'slide' : view.phase}-${view.index}`} className="stage-in h-full">
        {view.phase === 'lobby' && <Lobby view={view} joinUrl={joinUrl} joinHost={joinHost} onKick={(id) => act('kick', { participantId: id })} onReset={(id) => act('resetName', { participantId: id })} />}
        {onSlide && <SlideStage view={view} act={act} />}
        {view.phase === 'correct' && view.round && view.slide && <CorrectBoard round={view.round} slide={view.slide} />}
        {view.phase === 'leaderboard' && view.leaderboard && <Leaderboard entries={view.leaderboard} />}
        {view.phase === 'podium' && view.leaderboard && <Podium entries={view.leaderboard.slice(0, 3)} />}
        {view.qaOpen && view.phase !== 'ended' && <QaPanel qa={view.qa} act={act} />}
        <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
          {floaters.map((f) => (
            <span key={f.id} className="absolute bottom-24 flex flex-col items-center" style={{ left: `${f.x}%`, animation: 'floatUp 2.6s ease-out forwards' }}>
              <span className="text-5xl">{f.emoji}</span>
              {f.nickname && <span className="mt-1 rounded-full bg-surface/90 px-2.5 py-0.5 text-[13px] font-medium text-ink shadow-card">{f.nickname}</span>}
            </span>
          ))}
        </div>
        {view.phase === 'ended' && view.summary && <Wrap summary={view.summary} title={view.title} onResults={() => nav(`/results/${view.sessionId}`)} />}
      </div>
      </div>
      </div>

      {view.phase !== 'ended' && (
        <Controls
          view={view}
          connected={connected}
          act={act}
          onEnd={async () => (await dialog.confirm({ title: 'End this session?', message: 'Students are sent to a closing screen. Every answer stays saved.', confirmLabel: 'End session', destructive: true })) && act('end')}
        />
      )}
    </div>
  );
}

/** End-of-session summary: what the class did, and the questions that stood out. */
function Wrap({ summary, title, onResults }: { summary: EndSummary; title: string; onResults: () => void }) {
  const stats: { label: string; value: string }[] = [{ label: 'joined', value: String(summary.joined) }];
  if (summary.participation !== null) stats.push({ label: 'took part', value: `${summary.participation}%` });
  if (summary.accuracy !== null) stats.push({ label: 'correct on average', value: `${summary.accuracy}%` });
  if (summary.questionsAsked > 0) stats.push({ label: summary.questionsAsked === 1 ? 'question asked' : 'questions asked', value: String(summary.questionsAsked) });
  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center px-8 py-12 lg:px-12">
      <div className="animate-fade-up">
        <p className="eyebrow mb-4">{title}</p>
        <h1 className="t-display">That’s a wrap</h1>
      </div>
      <div className="mt-12 flex flex-wrap gap-x-10 gap-y-8">
        {stats.map((s, i) => (
          <div key={s.label} className="animate-fade-up" style={{ animationDelay: `${120 + i * 80}ms` }}>
            <p className="flex items-baseline gap-2.5"><Big value={s.value} /><span className="text-[17px] text-ink-2">{s.label}</span></p>
          </div>
        ))}
      </div>
      {(summary.hardest || summary.topQuestion) && (
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          {summary.hardest && (
            <div className="animate-fade-up rounded-3xl bg-surface p-7 shadow-card" style={{ animationDelay: '460ms' }}>
              <p className="eyebrow mb-3">Hardest question · <span className="num">{summary.hardest.correctPct}%</span> got it</p>
              <p className="text-[24px] font-semibold leading-snug tracking-[-0.02em] text-balance">{summary.hardest.question}</p>
              {summary.easiest && summary.easiest.question !== summary.hardest.question && (
                <p className="t-footnote mt-4 num">Easiest: {summary.easiest.question} · {summary.easiest.correctPct}%</p>
              )}
            </div>
          )}
          {summary.topQuestion && (
            <div className="animate-fade-up rounded-3xl bg-surface p-7 shadow-card" style={{ animationDelay: '540ms' }}>
              <p className="eyebrow mb-3 flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5" /> Most upvoted · <span className="num">{summary.topQuestion.votes}</span></p>
              <p className="text-[24px] font-semibold leading-snug tracking-[-0.02em] text-balance">{summary.topQuestion.text}</p>
              <p className="t-footnote mt-4">{summary.topQuestion.author}</p>
            </div>
          )}
        </div>
      )}
      <div className="animate-fade-up mt-12 flex gap-2" style={{ animationDelay: '640ms' }}>
        <button className="btn-primary btn-lg" onClick={onResults}>View full results</button>
        <Link to="/" className="btn-secondary btn-lg">Dashboard</Link>
      </div>
    </div>
  );
}

function Big({ value }: { value: string }) {
  const n = parseInt(value, 10);
  const shown = useCountUp(0, Number.isFinite(n) ? n : 0, true, 900, 200);
  return <span className="figure text-[84px]">{Number.isFinite(n) ? value.replace(String(n), String(shown)) : value}</span>;
}

function Lobby({ view, joinUrl, joinHost, onKick, onReset }: { view: HostView; joinUrl: string; joinHost: string; onKick: (id: string) => void; onReset: (id: string) => void }) {
  const n = view.participants.length;
  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-4 md:h-full md:grid-cols-6 md:grid-rows-[auto_1fr] md:p-5 lg:p-6">
      <div className="animate-fade-up flex flex-col justify-between rounded-3xl bg-surface p-6 md:col-span-4 md:p-8 shadow-card lg:p-10">
        <p className="eyebrow">{view.title}</p>
        <div>
          <TwoTone className="mt-1 text-[26px] [overflow-wrap:anywhere] md:text-[30px] lg:text-[38px]" a={<>Go to {joinHost}</>} b="and enter this code" />
          <p data-join-code className="figure mt-3 whitespace-nowrap text-[clamp(3.75rem,12.5vw,10.5rem)] !font-medium">{fmtCode(view.code)}</p>
        </div>
      </div>
      <div className="animate-fade-up flex md:col-span-2 md:row-span-2 flex-col items-center justify-center gap-4 rounded-3xl bg-surface p-6 shadow-card" style={{ animationDelay: '80ms' }}>
        <div className="rounded-2xl bg-white p-3"><QR text={joinUrl} className="h-44 w-44 rounded-md lg:h-56 lg:w-56" /></div>
        <p className="t-body text-center text-ink-2">Point your phone camera here</p>
      </div>
      <div className="animate-fade-up flex min-h-0 md:col-span-3 flex-col rounded-3xl bg-surface p-6 shadow-card" style={{ animationDelay: '160ms' }}>
        <p className="t-body mb-4 flex items-center gap-2.5 text-ink-2">
          {n === 0 ? <><LiveDot /> Waiting for students to join…</> : <><Users className="h-4 w-4" /> Who’s here</>}
        </p>
        <div className="flex flex-wrap content-start gap-2 overflow-y-auto">
          {view.participants.map((p) => (
            <span key={p.id} className={`animate-pop group inline-flex h-12 items-center gap-2.5 rounded-full pl-2 pr-5 text-[18px] font-medium ${p.connected ? 'bg-surface-2' : 'bg-surface-2 text-ink-3'}`}>
              <Avatar id={p.avatar} size={28} />
              {p.nickname}
              <span className="-mr-2.5 ml-0.5 hidden items-center group-hover:flex">
                <button onClick={() => onReset(p.id)} className="rounded-full p-1.5 text-ink-2 hover:bg-surface-3 hover:text-ink" aria-label={`Reset the name of ${p.nickname}`} title="Replace with a neutral name">
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button onClick={() => onKick(p.id)} className="rounded-full p-1.5 text-ink-2 hover:bg-bad-soft hover:text-bad" aria-label={`Remove ${p.nickname}`} title="Remove from session">
                  <X className="h-4 w-4" />
                </button>
              </span>
            </span>
          ))}
        </div>
      </div>
      <div className="animate-fade-up flex flex-col justify-between gap-4 md:col-span-1 rounded-3xl bg-ink p-6 text-ink-inverse shadow-card" style={{ animationDelay: '240ms' }}>
        <Users className="h-5 w-5 opacity-70" />
        <p className="flex flex-wrap items-baseline gap-x-2">
          <Big value={String(n)} />
          <span className="text-[17px] opacity-65">{n === 1 ? 'student' : 'students'}</span>
        </p>
      </div>
    </div>
  );
}

function Row({ i, children }: { i: number; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-5 rounded-3xl bg-surface px-5 py-5 text-[26px] font-semibold tracking-[-0.02em] shadow-card lg:text-[30px]" style={{ animation: `fade-up .5s ${i * 60}ms var(--ease-out-quint) both` }}>
      {children}
    </div>
  );
}

/** Words arrive one after another, blurred then sharp; one motion, then still. */
function Words({ text }: { text: string }) {
  const words = text.split(/(\s+)/);
  let k = 0;
  return (
    <>
      {words.map((w, i) =>
        /^\s+$/.test(w) ? w : <span key={i} className="word" style={{ animationDelay: `${Math.min(k++, 40) * 40}ms` }}>{w}</span>,
      )}
    </>
  );
}

function SlideHeading({ slide, right }: { slide: Slide; right?: React.ReactNode }) {
  const Icon = SLIDE_ICONS[slide.type];
  return (
    <div className="mb-[clamp(20px,4.5vh,40px)] flex items-start justify-between gap-8">
      <div className="animate-fade-up">
        <p className="eyebrow mb-4 flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" /> {isScored(slide) ? 'Quiz' : SLIDE_LABELS[slide.type]}</p>
        <h1 className="t-display text-balance"><Words text={slide.question} /></h1>
      </div>
      {right}
    </div>
  );
}

function SlideStage({ view, act }: { view: HostView; act: Act }) {
  const slide = view.slide!;
  const left = useCountdown(view.timerEndsAt, view.serverNow);

  if (view.buzz) return <PhotoFinish slide={slide} buzz={view.buzz} serverNow={view.serverNow} />;

  if (slide.type === 'heading')
    return (
      <div className="mx-auto flex h-full max-w-5xl flex-col justify-center px-10 py-12">
        <h1 className="t-hero animate-fade-up text-[clamp(3rem,7vw,5.5rem)] text-balance">{slide.question}</h1>
        {slide.body && <p className="animate-fade-up mt-8 max-w-3xl whitespace-pre-line text-[clamp(1.25rem,2.4vw,2rem)] leading-relaxed text-ink-2" style={{ animationDelay: '80ms' }}>{slide.body}</p>}
      </div>
    );

  if (slide.type === 'image')
    return (
      <figure className="flex h-full flex-col items-center justify-center gap-6 p-8">
        {slide.imageUrl && <img src={slide.imageUrl} alt={slide.question || 'Slide image'} className="animate-pop max-h-[74vh] max-w-full rounded-2xl object-contain shadow-float" />}
        {slide.question && <figcaption className="text-center text-[24px] text-ink-2">{slide.question}</figcaption>}
      </figure>
    );

  const revealed = view.phase === 'revealed' && view.result;
  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col px-8 py-10 lg:px-12 lg:py-14">
      <SlideHeading slide={slide} right={left !== null && view.phase === 'open' ? <TimerRing left={left} total={slide.timer} size={88} /> : undefined} />
      <div className="flex flex-1 flex-col justify-center">
        {revealed ? (
          <ResultView slide={slide} result={view.result!} size="xl" onToggleText={(key, hide) => act(hide ? 'hideText' : 'showText', { key })} sketchUrl={(pid) => `/api/sessions/${view.sessionId}/sketch/${slide.id}/${pid}`} />
        ) : slide.type === 'type' ? (
          <div className="animate-fade-up rounded-3xl bg-surface p-16 text-center text-[28px] text-ink-2">
            Type your answer on your phone
          </div>
        ) : slide.type === 'scale' ? (
          <div className="space-y-3">
            {slide.options.map((o, i) => (
              <Row key={i} i={i}>
                <span className="flex-1">{o}</span>
                <span className="num text-lg font-normal text-ink-3">1 – {slide.scaleMax ?? 5}</span>
              </Row>
            ))}
            {slide.scaleLabels?.some(Boolean) && (
              <p className="num pt-2 text-center text-lg text-ink-3">1 = {slide.scaleLabels[0]} · {slide.scaleMax ?? 5} = {slide.scaleLabels[1]}</p>
            )}
          </div>
        ) : (
          <div className={`grid gap-3 ${slide.options.length > 3 && slide.type !== 'rank' ? 'md:grid-cols-2' : ''}`}>
            {displayOrder(slide).map((i, pos) => (
              <Row key={i} i={pos}>
                <span className="num grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-[22px] font-semibold text-on-opt" style={{ background: optionColor(i) }}>
                  {slide.type === 'rank' ? (slide.graded ? '•' : pos + 1) : letter(i)}
                </span>
                {slide.options[i]}
              </Row>
            ))}
            {slide.type === 'rank' && <p className="pt-2 text-center text-lg text-ink-3">{slide.graded ? 'Put these in the correct order on your phone' : 'Put these in order on your phone'}</p>}
          </div>
        )}
      </div>
      {!revealed && view.phase === 'closed' && (
        <p className="mt-10 flex items-center justify-center gap-2 text-[17px] text-ink-2">
          <Lock className="h-4 w-4" /> Voting closed · results stay hidden until you reveal them
        </p>
      )}
    </div>
  );
}

/** Who answered correctly, fastest first, with points filling in by speed. */
function CorrectBoard({ round, slide }: { round: RoundSummary; slide: Slide }) {
  const answer = slide.type === 'type' ? (slide.accepted ?? []).filter(Boolean).join(' / ') : slide.type === 'rank' ? slide.options.join(' → ') : correctSet(slide).map((i) => slide.options[i]).join(' + ');
  const total = round.correct.length + round.wrong + round.missed;
  const shown = round.correct.slice(0, 10);
  const STEP = 260;
  const [hold, setHold] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setHold(true), shown.length * STEP + 500);
    return () => clearTimeout(t);
  }, [shown.length]);
  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col px-8 py-10 lg:px-12 lg:py-14">
      <div className="animate-fade-up">
        <p className="eyebrow mb-4 flex items-center gap-1.5"><Check className="h-4 w-4" /> Correct answers</p>
        <h1 className="t-display">
          <span className="num">{round.correct.length}</span> of <span className="num">{total}</span> got it right
        </h1>
        <p className="mt-4 text-[22px] text-ink-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-good-fill px-5 py-2 font-semibold text-on-good"><Check className="h-5 w-5" strokeWidth={2.75} />{answer}</span>
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="mt-20 text-center text-[26px] text-ink-3">Nobody got this one.</p>
      ) : (
        <ol className="mt-10">
          {shown.map((c, i) => <CorrectRow key={c.id} pos={i + 1} entry={c} delay={i * STEP} speedBonus={round.speedBonus} fastest={hold && i === 0 && round.speedBonus} />)}
        </ol>
      )}
      {round.correct.length > shown.length && <p className="mt-4 text-center text-ink-3">+ {round.correct.length - shown.length} more</p>}
      <p className="num mt-auto pt-10 text-[14px] text-ink-3">
        {round.wrong} wrong, {round.missed} didn’t answer. {round.speedBonus ? `Faster answers earn up to ${(slide.points ?? 1000).toLocaleString()} points.` : `${(slide.points ?? 1000).toLocaleString()} points per correct answer.`}
      </p>
    </div>
  );
}

function CorrectRow({ pos, entry, delay, speedBonus, fastest }: { pos: number; entry: RoundSummary['correct'][number]; delay: number; speedBonus: boolean; fastest: boolean }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGo(true), delay + 200);
    return () => clearTimeout(t);
  }, [delay]);
  const points = useCountUp(0, entry.points, go, 800);
  return (
    <li className={`relative transition-[background-color,box-shadow,transform] duration-500 ${fastest ? 'rounded-3xl bg-surface shadow-float -translate-y-1' : ''}`} style={{ animation: `fade-up .4s ${delay}ms var(--ease-out-quint) both` }}>
      <div className="flex items-center gap-5 px-4 py-3.5 text-[28px]">
        <span className="num w-8 text-right text-[20px] text-ink-3">{pos}</span>
        <Avatar id={entry.avatar} size={40} />
        <span className="flex-1 font-medium">{entry.nickname}{fastest && <span className="ml-3 inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 align-middle text-[15px] font-semibold text-on-accent"><Zap className="h-4 w-4" /> fastest</span>}</span>
        {speedBonus && <span className="num text-lg text-ink-2">{seconds(entry.ms)}</span>}
        <span className="figure w-32 text-right text-[34px]">+{points}</span>
      </div>
      {!fastest && <span className="rule-draw absolute inset-x-4 bottom-0 h-px bg-line-strong" style={{ animationDelay: `${delay + 150}ms` }} />}
    </li>
  );
}

const ROW_H = 68;

/** Top 10: rows start at their previous position and score, then slide to the new order while points are added. */
function Leaderboard({ entries }: { entries: RankEntry[] }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setStage(1), 900);
    return () => clearTimeout(t);
  }, []);
  const before = useMemo(() => {
    const ordered = [...entries].sort((a, b) => (a.prevRank ?? a.rank) - (b.prevRank ?? b.rank) || a.nickname.localeCompare(b.nickname));
    return new Map(ordered.map((e, i) => [e.id, i]));
  }, [entries]);
  const max = Math.max(1, ...entries.map((e) => e.score));
  return (
    <div className="mx-auto flex min-h-full max-w-4xl flex-col px-8 py-10 lg:py-14">
      <div className="animate-fade-up mb-12">
        <p className="eyebrow mb-4 flex items-center gap-1.5"><Trophy className="h-3.5 w-3.5" /> Leaderboard</p>
        <h1 className="t-display">Top {Math.min(10, entries.length)}</h1>
      </div>
      {entries.length === 0 && <p className="text-ink-3">No scores yet.</p>}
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
    <li className="absolute inset-x-0 flex items-center gap-4 transition-[top] duration-700 ease-[var(--ease-out-quint)]" style={{ top, height: ROW_H - 10 }}>
      <span className="figure w-8 text-right text-[32px] text-ink-2">{live ? entry.rank : entry.prevRank ?? entry.rank}</span>
      <span className="flex w-8 justify-center" aria-label={moved > 0 ? `up ${moved}` : moved < 0 ? `down ${-moved}` : 'no change'}>
        {live && moved > 0 && <span className="num animate-pop flex items-center text-[14px] font-semibold text-good"><ArrowUp className="h-4 w-4" />{moved}</span>}
        {live && moved < 0 && <span className="num animate-pop flex items-center text-[14px] font-semibold text-bad"><ArrowDown className="h-4 w-4" />{-moved}</span>}
        {live && moved === 0 && <Minus className="h-4 w-4 text-ink-3" />}
      </span>
      <div className="relative h-full flex-1 overflow-hidden rounded-full bg-surface shadow-card">
        <div className="absolute inset-y-0 left-0 rounded-full bg-ink/[0.07] transition-[width] duration-1000 ease-[var(--ease-out-quint)]" style={{ width: `${(100 * score) / max}%` }} />
        <div className="relative flex h-full items-center justify-between pr-6 pl-3 text-[26px]">
          <span className="flex items-center gap-3 font-medium">
            <Avatar id={entry.avatar} size={34} />
            {entry.nickname}
            {live && entry.rank === 1 && <Crown className="h-5 w-5" />}
            {live && (entry.streak ?? 0) >= 3 && (
              <span className="num animate-pop ml-1 inline-flex items-center gap-0.5 rounded-full bg-warn-soft px-2.5 py-0.5 text-[14px] font-semibold text-warn" title={`${entry.streak} correct in a row`}>
                <Flame className="h-4 w-4" />{entry.streak}
              </span>
            )}
          </span>
          <span className="flex items-center gap-4">
            {gained > 0 && (
              <span className={`chip num bg-good-fill text-on-good transition-opacity duration-500 ${live ? 'opacity-100' : 'opacity-0'}`}>+{gained}</span>
            )}
            <span className="figure w-28 text-right text-[32px]">{score.toLocaleString()}</span>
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
  const delays = [0.5, 1.1, 0];
  const medal = ['Second', 'First', 'Third'];
  return (
    <div className="flex h-full flex-col items-center justify-center p-8">
      <p className="eyebrow mb-4 flex items-center gap-1.5"><Trophy className="h-3.5 w-3.5" /> Final results</p>
      <h1 className="t-display mb-14">Winners</h1>
      <div className="flex items-end gap-5 lg:gap-8">
        {slots.map((e, i) =>
          e ? (
            <div key={e.id} className="flex flex-col items-center" style={{ animation: `pop .5s ${delays[i]}s var(--ease-spring) both` }}>
              <div
                className={`relative flex flex-col items-center rounded-[28px] bg-surface shadow-float ${i === 1 ? 'w-64 px-8 pt-9 pb-7 lg:w-72' : 'w-52 px-6 pt-7 pb-6 lg:w-56'}`}
                style={i === 1 ? { boxShadow: 'var(--cp-shadow-float), 0 0 0 3px var(--cp-accent)' } : undefined}
              >
                {i === 1 && <span className="shimmer pointer-events-none absolute inset-0 rounded-[28px]" aria-hidden />}
                {i === 1 && <Crown className="absolute -top-5 h-9 w-9 fill-accent" />}
                <Avatar id={e.avatar} size={i === 1 ? 112 : 80} />
                <span className={`mt-4 max-w-full truncate font-semibold ${i === 1 ? 'text-[32px]' : 'text-[24px]'}`}>{e.nickname}</span>
                <span className="mt-2 flex items-baseline gap-1.5 text-[17px] text-ink-2"><span className="figure text-[34px] text-ink">{e.score.toLocaleString()}</span> points</span>
                <span className={`eyebrow mt-4 rounded-full px-3 py-1 ${i === 1 ? 'bg-accent !text-on-accent' : 'bg-surface-2'}`}>{medal[i]}</span>
              </div>
            </div>
          ) : (
            <div key={i} className="w-52 lg:w-56" />
          ),
        )}
      </div>
    </div>
  );
}

function QaPanel({ qa, act }: { qa: QaQuestion[]; act: Act }) {
  const visible = qa.filter((q) => !q.hidden);
  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-canvas px-8 py-10 lg:px-12 lg:py-14">
      <div className="mx-auto max-w-5xl">
        <div className="mb-10 flex items-start justify-between gap-4">
          <div className="animate-fade-up">
            <p className="eyebrow mb-4 flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5" /> Q&amp;A</p>
            <h1 className="t-display">Questions from the class</h1>
          </div>
          <button className="btn-secondary" onClick={() => act('qaToggle')}><X className="h-4 w-4" /> Close Q&amp;A</button>
        </div>
        {visible.length === 0 && <p className="text-[22px] text-ink-3">No questions yet. Students can ask from the Q&amp;A button on their phones.</p>}
        <ul className="space-y-3">
          {visible.map((q, i) => (
            <li key={q.id} className={`flex items-start gap-6 rounded-3xl bg-surface p-5 shadow-card `} style={{ animation: `fade-up .4s ${i * 50}ms var(--ease-out-quint) both` }}>
              <span className="flex w-14 shrink-0 flex-col items-center rounded-2xl bg-surface-2 py-2.5">
                <ArrowUp className="h-4 w-4 text-ink-3" />
                <span className="num text-[22px] font-semibold">{q.votes}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-[26px] leading-snug lg:text-[28px] ${q.answered ? 'text-ink-3 line-through' : ''}`}>{q.text}</p>
                <p className="t-footnote mt-1.5">{q.author}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button className={q.answered ? 'btn-done animate-done' : 'btn-ghost'} aria-pressed={q.answered} title={q.answered ? 'Undo' : undefined} onClick={() => act('qaAnswered', { questionId: q.id })}><Check className="h-4 w-4" strokeWidth={q.answered ? 2.75 : 2} /> Answered</button>
                <button className="icon-btn h-12 w-12" onClick={() => act('qaHide', { questionId: q.id })} aria-label="Hide question"><EyeOff className="h-4 w-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Controls({ view, connected, act, onEnd }: { view: HostView; connected: number; act: Act; onEnd: () => void }) {
  const slide = view.slide;
  const interactive = slide && isInteractive(slide.type);
  const isLast = view.index === view.total - 1;
  const winners = isLast && view.hasQuiz && view.participants.length > 0;
  const nextLabel = isLast ? (winners ? 'Show winners' : 'Finish') : 'Next';
  const primary = primaryFor(view);
  const showNext = primary.action !== 'next' && view.phase !== 'podium' && view.phase !== 'lobby';
  const openQs = view.qa.filter((q) => !q.hidden && !q.answered).length;
  const onBuzz = view.buzz && (view.phase === 'open' || view.phase === 'revealed') ? view.buzz : null;
  const up = view.phase === 'open' ? view.buzz?.entries.find((e) => e.status === 'up') : undefined;

  // Right padding keeps buttons clear of the "Powered by Netlify" badge (fixed, 201x64, bottom-right) on free hosting.
  return (
    <div className="mx-4 mb-[76px] flex shrink-0 flex-wrap items-center gap-2 rounded-[32px] bg-surface p-2 sm:mb-4 sm:pr-[190px] lg:mx-8">
      {onBuzz && <p className="w-full truncate px-3 pt-1 text-center text-[15px] text-ink-2 lg:hidden">{buzzLine(onBuzz, slide!)}</p>}
      <button className="btn-ghost max-sm:w-12 max-sm:px-0" onClick={() => act('prev')} disabled={view.phase === 'lobby'}><ArrowLeft className="h-4 w-4" /> <span className="max-sm:sr-only">Back</span></button>

      <div className="flex flex-1 items-center justify-center gap-2">
        {onBuzz ? (
          <span className="mr-2 max-w-[300px] truncate text-[15px] text-ink-2 max-lg:hidden">{buzzLine(onBuzz, slide!)}</span>
        ) : interactive && ['open', 'closed', 'revealed'].includes(view.phase) ? (
          <span className="mr-2 flex items-baseline gap-1.5" aria-live="polite">
            <span className="figure text-[34px]">{view.answered}</span><span className="num text-[15px] whitespace-nowrap text-ink-2">of {connected}<span className="max-sm:sr-only"> answered</span></span>
          </span>
        ) : (
          <span className="mr-2 flex items-baseline gap-1.5"><span className="figure text-[34px]">{connected}</span><span className="text-[15px] text-ink-2">connected</span></span>
        )}
        {interactive && !view.buzz && view.phase === 'open' && <button className="btn-ghost max-sm:w-12 max-sm:px-0" onClick={() => act('close')}><Lock className="h-4 w-4" /> <span className="max-sm:sr-only">Close voting</span></button>}
        {(view.phase === 'leaderboard' || view.phase === 'correct') && <button className="btn-ghost" onClick={() => act('results')}><span><span className="max-sm:hidden">Back to results</span><span className="sm:hidden">Results</span></span></button>}
        {view.confused > 0 && view.phase !== 'lobby' && (
          <span className="chip h-12 bg-warn-soft px-4 text-[15px] text-warn" aria-live="polite"><CircleHelp className="h-4 w-4" /><span className="num">{view.confused}</span> confused</span>
        )}
        <button className={`${view.qaOpen ? 'btn-primary' : 'btn-ghost'} max-sm:px-4`} aria-pressed={view.qaOpen} onClick={() => act('qaToggle')}>
          <MessageSquare className="h-4 w-4" /> <span className="max-sm:sr-only">Q&amp;A</span>{openQs > 0 && <span className="num rounded-full bg-ink/10 px-2 text-[13px]">{openQs}</span>}
        </button>
      </div>

      <button className="btn-ghost max-sm:w-12 max-sm:px-0" onClick={onEnd}><Power className="h-4 w-4" /> <span className="max-sm:sr-only">End</span></button>
      {showNext && !up && <button className="btn-ghost" onClick={() => act('next')}>{nextLabel} <ArrowRight className="h-4 w-4" /></button>}
      {up ? (
        <div className="flex gap-2 max-sm:w-full">
          <button className="btn-ghost max-sm:flex-1" title="Skip (S)" onClick={() => act('buzzSkip', { participantId: up.id })}>Skip</button>
          <button className="btn-primary max-sm:flex-1" title="Wrong (W)" onClick={() => act('buzzWrong', { participantId: up.id })}><X className="h-4 w-4" strokeWidth={2.75} /> Wrong</button>
          <button className="btn-done max-sm:flex-1" title="Right (R)" onClick={() => act('buzzRight', { participantId: up.id })}><Check className="h-4 w-4" strokeWidth={2.75} /> Right</button>
        </div>
      ) : (
        <button className="btn-primary px-5 max-sm:flex-1" onClick={() => act(primary.action)}>{primary.label} <ChevronRight className="h-4 w-4" /></button>
      )}
    </div>
  );
}

/** One line in the control bar saying where a buzzer question stands. */
function buzzLine(b: NonNullable<HostView['buzz']>, slide: Slide): string {
  const front = b.entries[0];
  if (b.over === 'right' && front) return `${front.nickname} gets ${(slide.points ?? DEFAULT_POINTS).toLocaleString()} points`;
  if (b.over) return 'Nobody got it';
  if (front?.status !== 'up') return b.entries.length && b.canBuzz === 0 ? 'Everyone has had a go' : 'Waiting for a buzz';
  if (!front.connected) return `${front.nickname}’s phone lost connection`;
  if (slide.afterWrong === 'again') return 'If it’s wrong, the rest buzz again';
  const next = b.entries.find((e) => e.status === 'line');
  return next ? `Next in line: ${next.nickname}` : 'Nobody else in line yet';
}
