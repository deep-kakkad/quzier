import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import type { Socket } from 'socket.io-client';
import { useCountdown } from '../lib/hooks';
import { buzzTime, signed } from './PhotoFinish';
import type { PlayerView } from '../../shared/types';

// When this phone's buzzer lit up. Kept outside the component so opening the Q&A sheet doesn't restart it.
let lit = { key: '', at: 0 };
export const resetBuzzer = () => { lit = { key: '', at: 0 }; };

const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'));

function Card({ tone, big, thin, children }: { tone: 'lit' | 'line' | 'good' | 'grey'; big: ReactNode; thin?: boolean; children: ReactNode }) {
  const text = typeof big === 'string' ? big : '';
  return (
    <div className={`bz bz-${tone}`}>
      <b className={thin ? 'bz-thin' : ''} style={text.length > 7 ? { fontSize: `${Math.max(30, Math.min(76, 520 / text.length))}px`, lineHeight: 1.02 } : undefined}>{big}</b>
      <span>{children}</span>
    </div>
  );
}

/** A buzzer question on the student's phone. */
export default function BuzzPad({ view, socket }: { view: PlayerView; socket: Socket | null }) {
  const b = view.buzz!;
  const slide = view.slide!;
  const key = `${slide.id}:${b.round}`;
  const left = useCountdown(b.upEndsAt, view.serverNow);
  const [pressed, setPressed] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');

  useLayoutEffect(() => {
    if (lit.key !== key) lit = { key, at: performance.now() };
    setPressed(null);
    setErr('');
  }, [key]);
  useEffect(() => {
    if (b.me !== 'up') return;
    setText('');
    setSending(false);
    setErr('');
    navigator.vibrate?.([80, 40, 80]); // their turn; many will be looking at the big screen
  }, [b.me]);

  const press = () => {
    if (pressed !== null || b.me !== 'ready' || !socket?.connected) return;
    const ms = performance.now() - lit.at;
    setPressed(ms);
    setErr('');
    socket.emit('player:buzz', { index: view.index, round: b.round, ms }, (r: { ok: boolean; error?: string }) => {
      if (r.ok) return;
      setPressed(null);
      setErr(r.error ?? 'That didn’t go through. Try again.');
    });
  };
  const send = () => {
    const value = text.trim();
    if (!value || sending || !socket) return;
    setSending(true);
    setErr('');
    socket.emit('player:answer', { index: view.index, value }, (r: { ok: boolean; error?: string }) => {
      setSending(false);
      if (!r.ok) setErr(r.error ?? 'Could not send your answer');
    });
  };

  const answer = view.result?.accepted?.[0] ?? '';
  let body: ReactNode;
  let hint = '';
  if (b.me === 'right') {
    body = <Card tone="good" big={signed(b.points)}>{answer ? `Right, it’s ${answer}` : 'Right'}</Card>;
    hint = 'Nice one';
  } else if (b.me === 'wrong') {
    body = <Card tone="grey" big="Not it">{b.points ? `${signed(b.points)} points` : 'No points lost'}</Card>;
    hint = b.over ? (answer ? `The answer is ${answer}` : 'Next question coming up') : 'You’re out for this question';
  } else if (b.over) {
    body = <Card tone="grey" big={answer || (b.winner ? b.winner : 'Over')}>{b.winner ? (answer ? `${b.winner} got it` : 'got it') : answer ? 'The answer' : 'Nobody got it'}</Card>;
    hint = 'Next question coming up';
  } else if (b.me === 'skipped') {
    body = <Card tone="grey" big="Skipped">No points lost</Card>;
    hint = 'On to the next student';
  } else if (b.me === 'sitout') {
    body = <Card tone="grey" big="Sit this one out">You won the last buzzer question</Card>;
    hint = 'You’re back for the next one';
  } else if (b.me === 'up' && b.typed) {
    body = (
      <form className="bz bz-lit bz-type" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <b className="bz-thin num">{left ?? ''}</b>
        <span>You’re up. Type your answer</span>
        <input className="h-16 w-full rounded-full border-0 bg-ink-inverse px-5 text-center text-[22px] font-semibold text-ink outline-none placeholder:text-ink-2" maxLength={60} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
          placeholder="Your answer" aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn h-14 w-full bg-good-fill text-[17px] text-on-good" disabled={!text.trim() || sending}>{sending ? 'Sending…' : 'Send'}</button>
      </form>
    );
    hint = 'You get one try';
  } else if (b.me === 'up') {
    body = <Card tone="lit" thin big={<span className="num">{left ?? ''}</span>}>You’re up.<br />Say your answer out loud</Card>;
    hint = left === 0 ? 'Time’s up. Your teacher decides' : 'Your teacher marks it';
  } else if (b.me === 'line' || pressed !== null) {
    const ms = b.ms ?? pressed ?? 0;
    body = <Card tone="line" big={b.pos ? ordinal(b.pos) : 'You’re in'}><span className="num">{buzzTime(ms)}{b.behind ? `, ${buzzTime(b.behind)} behind` : ''}</span></Card>;
    hint = b.up ? `${b.up} is answering. Be ready.` : 'Checking who was first';
  } else {
    body = (
      <button type="button" className="bz bz-lit bz-press" onPointerDown={press} onClick={press} disabled={!socket}>
        <span className="bz-dome"><b>Buzz</b></span>
        <span>Buzz only if you know the answer</span>
      </button>
    );
    hint = b.up ? `${b.up} is answering. You can still get in line.` : 'First to buzz answers first';
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <h2 className="text-[27px] font-semibold leading-[1.12] tracking-[-0.03em] text-balance">{slide.question}</h2>
      {body}
      <p className={`text-center text-[15px] ${err ? 'text-bad' : 'text-ink-2'}`} aria-live="polite">{err || hint}</p>
      {b.over && view.result?.explanation && <p className="t-body rounded-3xl bg-surface p-5 text-ink-2"><span className="font-medium text-ink">Why: </span>{view.result.explanation}</p>}
    </div>
  );
}
