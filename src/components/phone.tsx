// Student-phone pieces: the lobby playground, the on-phone reveal, the sketch pad and the end card.
import { useEffect, useRef, useState } from 'react';
import { Check, Download, Eraser, Trophy, Undo2, X, Zap } from 'lucide-react';
import { toPng } from 'html-to-image';
import { Avatar } from '../lib/avatars';
import { Fact, TwoTone } from './ui';
import { optionColor, letter } from '../lib/colors';
import { seconds, useCountUp } from '../lib/hooks';
import { api } from '../lib/api';
import type { PlayerView, PublicSlide, RecapItem } from '../../shared/types';

// ---------- 11. Lobby playground ----------
export function LobbyGrid({ me, people }: { me: PlayerView['me']; people: NonNullable<PlayerView['lobby']> }) {
  const [bounce, setBounce] = useState(0);
  const mine = people.find((p) => p.nickname === me.nickname);
  const others = people.filter((p) => p !== mine);
  return (
    <div className="animate-fade-up flex flex-1 flex-col pt-4">
      <TwoTone className="text-[46px]" a="You’re in." b={<><span className="num">{people.length}</span> {people.length === 1 ? 'person' : 'people'} here so far</>} />
      <p className="t-body mt-4 text-ink-2">Waiting for the teacher to start. Tap your avatar.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {mine && (
          <button
            onClick={() => setBounce((b) => b + 1)}
            className="flex flex-col items-center gap-1.5"
            aria-label="Your avatar"
            key={`me-${bounce}`}
            style={{ animation: bounce ? 'pop .45s var(--ease-spring) both' : undefined }}
          >
            <Avatar id={mine.avatar} size={60} className="ring-4 ring-accent" />
            <span className="max-w-16 truncate text-[13px] font-semibold">You</span>
          </button>
        )}
        {others.map((p, i) => (
          <div key={p.id} className="flex flex-col items-center gap-1.5" style={{ animation: `pop .4s ${Math.min(i, 20) * 40}ms var(--ease-out-quint) both` }}>
            <Avatar id={p.avatar} size={60} />
            <span className="max-w-16 truncate text-[13px] text-ink-2">{p.nickname}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- 4. Reveal on the phone ----------
export function RevealCards({ slide, result, myAnswer, me }: { slide: PublicSlide; result: NonNullable<PlayerView['result']>; myAnswer: number[] | null; me: PlayerView['me'] }) {
  const { correct, points, ms, explanation, fastest } = result;
  const right = result.correctIndexes ?? (typeof result.correctIndex === 'number' && result.correctIndex >= 0 ? [result.correctIndex] : []);
  const mine = myAnswer ?? [];
  const [stage, setStage] = useState(0); // 0 settle, 1 highlight, 2 show points
  useEffect(() => {
    try {
      if (correct) navigator.vibrate?.(fastest ? [40, 60, 40, 60, 80] : [40, 60, 40]);
      else navigator.vibrate?.(70);
    } catch {
      /* no haptics */
    }
    const a = setTimeout(() => setStage(1), 250);
    const b = setTimeout(() => setStage(2), 900);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  const shown = useCountUp(0, points, stage >= 2 && correct, 900);
  const order = slide.options.map((_, i) => i).sort((a, b) => Number(right.includes(b)) - Number(right.includes(a)) || a - b);
  return (
    <div className="animate-fade-up flex flex-1 flex-col">
      {correct && <div className={`pointer-events-none fixed inset-0 z-30 ${fastest ? 'flash-fast' : 'flash-good'}`} aria-hidden />}
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="eyebrow mb-1.5">{correct ? (fastest ? 'Fastest in the room' : 'Correct') : myAnswer === null ? 'Time’s up' : 'Not quite'}</p>
          <h2 className="text-[27px] font-semibold leading-[1.12] tracking-[-0.03em] text-balance">{slide.question}</h2>
        </div>
        <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full transition-transform duration-500 ${stage ? 'scale-100' : 'scale-0'} ${correct ? 'bg-good-fill text-on-good' : 'bg-bad-soft text-bad'}`}>
          {correct ? <Check className="h-6 w-6" strokeWidth={2.5} /> : <X className="h-6 w-6" strokeWidth={2.5} />}
        </span>
      </div>
      <div className="grid gap-2">
        {order.map((i, pos) => {
          const isCorrect = right.includes(i);
          const isMine = mine.includes(i);
          const faded = stage >= 1 && !isCorrect && !isMine;
          return (
            <div
              key={i}
              className={`answer relative flex min-h-[56px] items-center gap-3 px-3 text-[18px] font-semibold tracking-[-0.01em] transition-all duration-500 ease-[var(--ease-out-quint)] ${
                isCorrect ? '!bg-good-fill text-on-good' : isMine ? '!bg-bad-soft' : ''
              } ${faded ? 'scale-[0.97] opacity-40' : ''} ${stage >= 1 && isCorrect ? '-translate-y-0.5' : ''}`}
              style={{ transitionDelay: `${pos * 60}ms` }}
            >
              <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[15px] font-semibold text-on-opt" style={{ background: optionColor(i), boxShadow: isCorrect ? 'inset 0 0 0 2px color-mix(in srgb, var(--cp-on-good) 45%, transparent)' : undefined }}>{letter(i)}</span>
              <span className="py-2.5">{slide.options[i]}</span>
              {isCorrect && <Check className="ml-auto h-6 w-6" strokeWidth={2.75} />}
              {isCorrect && slide.multi && !isMine && mine.length > 0 && <span className="text-[13px] font-semibold opacity-70">missed</span>}
              {isMine && !isCorrect && <span className="ml-auto text-[13px] font-semibold text-bad">your pick</span>}
            </div>
          );
        })}
      </div>
      {explanation && (
        <p className={`t-body mt-3 rounded-3xl bg-surface px-5 py-3.5 text-ink-2 shadow-card transition-opacity duration-500 ${stage >= 1 ? 'opacity-100' : 'opacity-0'}`}>
          <span className="font-medium text-ink">Why: </span>{explanation}
        </p>
      )}
      <div className={`mt-auto flex items-end justify-between pt-3 transition-opacity duration-500 ${stage >= 2 ? 'opacity-100' : 'opacity-0'}`}>
        <p className="flex items-baseline gap-2">
          <span className="figure text-[56px]">{correct ? `+${shown}` : '0'}</span>
          <span className="text-[16px] text-ink-2">points</span>
        </p>
        <div className="flex gap-6 pb-1">
          {correct && ms != null && <Fact label="Time" size="lg">{seconds(ms)}</Fact>}
          {me.rank && <Fact label="Place" size="lg">#{me.rank}</Fact>}
        </div>
      </div>
    </div>
  );
}

// ---------- 14. Sketch pad ----------
const INK = ['#111111', '#2563eb'];
export function SketchInput({ onSubmit }: { onSubmit: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ color: string; pts: [number, number][] }[]>([]);
  const current = useRef<{ color: string; pts: [number, number][] } | null>(null);
  const [color, setColor] = useState(INK[0]);
  const [, tick] = useState(0);
  const W = 640, H = 480;

  const redraw = () => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 5;
    for (const s of [...strokes.current, ...(current.current ? [current.current] : [])]) {
      g.strokeStyle = s.color;
      g.beginPath();
      s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (s.pts.length === 1) g.lineTo(s.pts[0][0] + 0.1, s.pts[0][1]);
      g.stroke();
    }
  };
  useEffect(redraw, []);
  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    current.current = { color, pts: [pos(e)] };
    redraw();
  };
  const move = (e: React.PointerEvent) => {
    if (!current.current) return;
    current.current.pts.push(pos(e));
    redraw();
  };
  const up = () => {
    if (!current.current) return;
    strokes.current.push(current.current);
    current.current = null;
    redraw();
    tick((n) => n + 1);
  };
  const undo = () => {
    strokes.current.pop();
    redraw();
    tick((n) => n + 1);
  };
  const clear = () => {
    strokes.current = [];
    redraw();
    tick((n) => n + 1);
  };
  const submit = () => {
    // Downscale for transport; strokes are redrawn at the smaller size for crisp lines.
    const small = document.createElement('canvas');
    small.width = 480;
    small.height = 360;
    const g = small.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 480, 360);
    g.scale(0.75, 0.75);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 5;
    for (const s of strokes.current) {
      g.strokeStyle = s.color;
      g.beginPath();
      s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
    onSubmit(small.toDataURL('image/png'));
  };
  return (
    <div className="flex flex-1 flex-col gap-3">
      <canvas
        ref={ref}
        width={W}
        height={H}
        className="w-full touch-none rounded-3xl bg-white shadow-card"
        style={{ aspectRatio: '4 / 3' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-label="Drawing area"
      />
      <div className="flex items-center gap-2">
        {INK.map((c) => (
          <button key={c} onClick={() => setColor(c)} aria-label={c === INK[0] ? 'Black pen' : 'Blue pen'} aria-pressed={color === c}
            className={`h-9 w-9 rounded-full ring-offset-2 ring-offset-canvas transition ${color === c ? 'ring-2 ring-ink' : ''}`} style={{ background: c }} />
        ))}
        <button className="btn-ghost h-11 px-4 ml-auto" onClick={undo} disabled={!strokes.current.length}><Undo2 className="h-4 w-4" /> Undo</button>
        <button className="btn-ghost h-11 px-4" onClick={clear} disabled={!strokes.current.length}><Eraser className="h-4 w-4" /> Clear</button>
      </div>
      <button className="btn-primary btn-lg w-full" disabled={!strokes.current.length} onClick={submit}>Send sketch</button>
    </div>
  );
}

// ---------- 20. End card ----------
export function EndCard({ me, recap, podium, title, token }: { /** This phone's own secret from joining, to ask for its certificate. */ token: string | null; me: PlayerView['me']; recap: RecapItem[]; podium: PlayerView['podium']; title: string }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [cert, setCert] = useState<string | null>(null);
  // The teacher may give certificates a while after class, so the phone keeps asking while this page is open.
  useEffect(() => {
    if (!token || cert) return;
    const ask = () => document.visibilityState === 'visible' && api<{ code: string | null }>('/my-certificate', { body: { token } }).then((r) => setCert(r.code)).catch(() => {});
    ask();
    const t = setInterval(ask, 20_000);
    document.addEventListener('visibilitychange', ask);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [token, cert]);
  const top = podium?.find((p) => p.nickname === me.nickname);
  const answered = recap.filter((r) => r.correct !== null);
  const right = answered.filter((r) => r.correct).length;
  const fastest = recap.filter((r) => r.fastest);
  const quickest = recap.filter((r) => r.correct && r.ms != null).sort((a, b) => a.ms! - b.ms!)[0];
  const missed = recap.filter((r) => r.correct === false || r.correct === null);
  const best = fastest.length
    ? `Fastest in the room on ${fastest.length === 1 ? 'one question' : `${fastest.length} questions`}`
    : quickest
      ? `Quickest correct answer: ${seconds(quickest.ms!)}`
      : top
        ? 'On the podium'
        : null;

  const save = async () => {
    if (!cardRef.current) return;
    setSaving(true);
    try {
      const png = await toPng(cardRef.current, { pixelRatio: 2, cacheBust: true });
      const a = document.createElement('a');
      a.href = png;
      a.download = `deepmeter-${me.nickname.replace(/\s+/g, '-').toLowerCase()}.png`;
      a.click();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="animate-fade-up flex flex-1 flex-col gap-4 pt-2">
      {cert && (
        <a href={`/c/${cert}`} className="animate-pop flex items-center gap-4 rounded-3xl bg-accent p-5 text-on-accent">
          <Trophy className="h-7 w-7 shrink-0" />
          <span><span className="block text-[22px] font-semibold leading-tight tracking-[-0.03em]">You passed</span><span className="mt-0.5 block text-[15px] font-medium">Open your certificate</span></span>
        </a>
      )}
      <div ref={cardRef} className="rounded-3xl bg-surface p-6">
        <p className="eyebrow truncate">{title}</p>
        <div className="mt-4 flex items-center gap-4">
          <Avatar id={me.avatar} size={64} className={top ? 'ring-4 ring-accent' : ''} />
          <div className="min-w-0">
            <p className="truncate text-[28px] font-semibold leading-tight tracking-[-0.03em]">{me.nickname}</p>
            {me.rank ? (
              <p className="num t-footnote mt-0.5">#{me.rank} · {me.score.toLocaleString()} points</p>
            ) : (
              <p className="t-footnote mt-0.5">Thanks for taking part</p>
            )}
          </div>
          {top && <Trophy className="ml-auto h-7 w-7 shrink-0" />}
        </div>
        {recap.length > 0 && (
          <div className="mt-5 grid grid-cols-2 gap-3">
            <Stat label="correct" value={`${right}/${recap.length}`} />
            <Stat label="best time" value={quickest ? seconds(quickest.ms!) : '–'} />
          </div>
        )}
        {best && <p className="mt-4 flex items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-[14px] font-semibold text-on-accent"><Zap className="h-4 w-4" />{best}</p>}
      </div>

      {missed.length > 0 && (
        <div>
          <p className="eyebrow mb-2">To look at again</p>
          <ul className="space-y-2">
            {missed.map((r, i) => (
              <li key={i} className="rounded-3xl bg-surface p-5">
                <p className="text-[18px] font-semibold leading-snug tracking-[-0.01em]">{r.question}</p>
                <p className="t-footnote mt-1.5">
                  {r.myAnswer ? <>You said <span className="text-bad">{r.myAnswer}</span> · </> : r.buzzed ? 'You buzzed · ' : 'No answer · '}
                  Answer <span className="font-medium text-good">{r.correctAnswer}</span>
                </p>
                {r.explanation && <p className="t-body mt-2 text-ink-2">{r.explanation}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <button className={`btn-lg mt-2 w-full ${saved ? 'btn-done btn-lg animate-done' : 'btn-primary btn-lg'}`} onClick={save} disabled={saving}>
        {saved ? <><Check className="h-5 w-5" strokeWidth={2.75} /> Saved</> : <><Download className="h-4 w-4" /> {saving ? 'Saving…' : 'Save my card'}</>}
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 rounded-2xl bg-surface-2 px-4 py-3.5">
      <span className="figure text-[38px]">{value}</span>
      <span className="text-[14px] text-ink-2">{label}</span>
    </p>
  );
}
