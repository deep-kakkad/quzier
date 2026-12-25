import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useCountdown } from '../lib/hooks';
import { DEFAULT_POINTS, type BuzzEntry, type HostView, type Slide } from '../../shared/types';

export const buzzTime = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
export const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n).toLocaleString()}`;
export const buzzAnswer = (slide: Pick<Slide, 'accepted'>) => (slide.accepted ?? []).find((a) => a.trim())?.trim() ?? '';

/** Heights in stage units (1u is about 1% of the stage's width). */
const UP_H = 13.6;
const ROW_H = 6.3;
const OUT_TOP = 19;

function Tick() {
  return (
    <svg className="pf-tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 13l5.5 5.5L20 6.5" />
    </svg>
  );
}

const qSize = (text: string, idle: boolean) => {
  const n = text.length;
  return idle ? (n < 60 ? 6.6 : n < 110 ? 5 : n < 190 ? 3.9 : 3.1) : n < 80 ? 4 : n < 150 ? 3.2 : 2.5;
};
/** Size that lets the longest word sit on one line and the whole text in about three. */
const fitAnswer = (text: string, max: number, width: number) => {
  const word = Math.max(...text.split(/\s+/).map((w) => w.length), 1);
  return Math.max(2, Math.min(max, width / (word * 0.6), (width * 3) / (text.length * 0.6)));
};

/**
 * The big screen for a buzzer question: everyone who buzzed runs at a chequered line, spaced by the
 * real gap between their presses. Whoever is answering touches the line; wrong answers go past it.
 */
export default function PhotoFinish({ slide, buzz, serverNow }: { slide: Slide; buzz: NonNullable<HostView['buzz']>; serverNow: number }) {
  const left = useCountdown(buzz.upEndsAt, serverNow);
  const track = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ h: 40, narrow: false });

  // How much room the track has, in stage units; decides how many names fit.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const u = el.querySelector<HTMLElement>('.pf-probe')!.getBoundingClientRect().width / 10 || 1;
      setFit({ h: el.clientHeight / u, narrow: el.parentElement!.parentElement!.clientWidth <= 600 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const front = buzz.entries.find((e) => e.status === 'up' || e.status === 'right');
  // For the instant between the first press and the first name, nobody is shown yet.
  const settling = !front && !buzz.over;
  const line = settling ? [] : buzz.entries.filter((e) => e.status === 'line');
  const out = buzz.entries.filter((e) => e.status === 'wrong' || e.status === 'skipped');
  const idle = !front && !out.length && !buzz.over;
  const answer = buzzAnswer(slide);

  const { rows, more, moreTop } = useMemo(() => {
    const rows = new Map<string, { top: number; gap: number; side: boolean }>();
    const ref = front?.ms ?? line[0]?.ms ?? 0;
    const span = Math.max(1600, ...line.map((e) => e.ms - ref));
    let y = 0;
    if (front) {
      rows.set(front.id, { top: 0, gap: 0, side: false });
      y = UP_H;
    } else if (fit.narrow || !buzz.over) y = ROW_H; // leave room for the "still on" line
    // On a narrow stage the countdown sits under the list and those who are out join the list.
    const floor = fit.h - (fit.narrow ? 17 : 0);
    const queue: BuzzEntry[] = fit.narrow ? [...line, ...out] : line;
    const room = Math.max(1, Math.floor((floor - y) / ROW_H));
    const shown = queue.length > room ? queue.slice(0, Math.max(1, room - 1)) : queue;
    for (const e of shown) {
      rows.set(e.id, { top: y, gap: e.status === 'line' ? Math.min(34, (Math.max(0, e.ms - ref) / span) * 34) + 1 : 1, side: false });
      y += ROW_H;
    }
    if (!fit.narrow) {
      const outRoom = Math.max(1, Math.floor((fit.h - OUT_TOP) / ROW_H));
      out.slice(-outRoom).forEach((e, i) => rows.set(e.id, { top: OUT_TOP + i * ROW_H, gap: 0, side: true }));
    }
    return { rows, more: queue.length - shown.length, moreTop: y };
  }, [front, line, out, buzz.over, fit]);

  const drawn = buzz.entries.filter((e) => rows.has(e.id)).sort((a, b) => a.id.localeCompare(b.id)); // stable order keeps the slides smooth
  const wait = front || buzz.over ? '' : idle ? 'Buzzers are on. Who gets here first?' : buzz.canBuzz === 0 && !buzz.entries.some((e) => e.status === 'line') ? 'Nobody left to buzz' : 'Buzzers are still on';
  const points = slide.points ?? DEFAULT_POINTS;
  const status = (e: BuzzEntry) => (e.status === 'wrong' ? (e.said ? `“${e.said}”` : 'Wrong') : e.status === 'skipped' ? 'Skipped' : buzzTime(e.ms));

  return (
    <div className="pf">
      <div className="pf-in">
        <h1 className="pf-q" style={{ fontSize: `calc(${qSize(slide.question, idle)} * var(--u))` }}>{slide.question}</h1>
        <p className="sr-only" aria-live="polite">{front ? (buzz.over ? `${front.nickname} got it right` : `${front.nickname} is answering`) : wait}</p>
        <div ref={track} className="pf-track">
          <span className="pf-probe" aria-hidden />
          <div className="pf-line" aria-hidden />
          {wait && <p className="pf-wait">{wait}</p>}
          <div className="pf-side">
            {buzz.over === 'right' ? (
              <><b style={{ fontSize: 'calc(7 * var(--u))' }}>+{points.toLocaleString()}</b>{answer && <span style={{ fontSize: `calc(${fitAnswer(answer, 3.2, 20)} * var(--u))`, color: 'var(--cp-ink)', fontWeight: 600 }}>{answer}</span>}</>
            ) : buzz.over ? (
              answer ? <><b style={{ fontSize: `calc(${fitAnswer(answer, 6, 20)} * var(--u))`, letterSpacing: '-.04em', overflowWrap: 'anywhere' }}>{answer}</b>The answer</> : <span>Nobody got it</span>
            ) : front ? (
              <><b className="num">{left ?? ''}</b>{left === 0 ? 'Time’s up' : slide.answerBy === 'phone' ? 'seconds to type it' : 'seconds to answer'}</>
            ) : null}
          </div>
          {drawn.map((e) => {
            const r = rows.get(e.id)!;
            const isFront = e === front;
            const isOut = e.status === 'wrong' || e.status === 'skipped';
            const style = {
              top: `calc(${r.top} * var(--u))`,
              transform: r.side ? 'translateX(calc(100% + 4.5 * var(--u)))' : `translateX(calc(${-r.gap} * var(--u)))`,
              maxWidth: r.side ? 'calc(var(--side) - 1 * var(--u))' : `calc(var(--at) - ${r.gap + 1} * var(--u))`,
              ...(isFront && { fontSize: `calc(${Math.min(7.4, (fit.narrow ? 36 : 56) / (e.nickname.length * 0.56))} * var(--u))` }),
              '--s': Math.max(3, 26 - r.gap * 0.6),
            } as CSSProperties;
            return (
              <div key={e.id} data-buzz={e.status} className={`pf-run ${isFront ? (e.status === 'right' ? 'is-up is-right' : 'is-up') : ''} ${isOut ? 'is-out' : ''}`} style={style}>
                <span className="pf-name">{e.nickname}</span>
                {e.status === 'right' ? <Tick /> : <em>{status(e)}</em>}
              </div>
            );
          })}
          {more > 0 && <p className="pf-more num" style={{ top: `calc(${moreTop} * var(--u))` }}>+{more} more</p>}
        </div>
      </div>
    </div>
  );
}
