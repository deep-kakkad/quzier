// A public quiz, played alone. Every dot is a real person who played before: they wait while you think,
// run to the answers they chose, stack up by score, and end as the seal on your certificate.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { optionColor } from '../lib/colors';
import Logo from '../components/Logo';
import { CodeSquare, PictureSource, certDate, sealColor, spiral, today, useCertificatePicture } from '../components/Certificate';
import { CROWD_MIN, MAX_CERT_NAME, beatShare, spreadDots, type Certificate, type PlayState, type PublicQuestion, type PublicQuizInfo, type Reveal } from '../../shared/public';

type Stage = 'start' | 'q' | 'result' | 'cert';

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
/** A random number for this browser, so a second go can be told from a first. It says nothing about the person. */
function playerId(): string {
  const had = store.get('dm-player');
  if (had) return had;
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  store.set('dm-player', id);
  return id;
}

const jitter = (i: number) => { const v = Math.sin(i * 127.1 + 3) * 43758.5; return v - Math.floor(v) - 0.5; };
const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`;
const titleSize = (s: string, sizes: [number, number, number, number]) => sizes[s.length <= 34 ? 0 : s.length <= 70 ? 1 : s.length <= 130 ? 2 : 3];

/** Where 100 dots stand to draw a question mark, four abreast, around (0, 0). */
let mark: [number, number][] | null = null;
function questionMark() {
  if (mark) return mark;
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M-80-62C-80-158 84-158 84-58C84 12 0 6 0 78');
  const len = p.getTotalLength();
  mark = Array.from({ length: 100 }, (_, i) => {
    const t = (Math.floor(i / 4) / 24) * len;
    const off = ((i % 4) - 1.5) * 12.5;
    const at = p.getPointAtLength(t), a = p.getPointAtLength(Math.max(0, t - 1)), b = p.getPointAtLength(Math.min(len, t + 1));
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return [at.x - ((b.y - a.y) / d) * off, at.y + ((b.x - a.x) / d) * off] as [number, number];
  });
  return mark;
}

/** Score columns for the result chart; long quizzes group scores so the columns stay readable. */
function columns(dist: number[], score: number) {
  const size = dist.length <= 11 ? 1 : Math.ceil(dist.length / 8);
  const cols: { label: string; n: number; mine: boolean }[] = [];
  for (let from = 0; from < dist.length; from += size) {
    const to = Math.min(dist.length - 1, from + size - 1);
    cols.push({ label: from === to ? `${from}` : `${from}–${to}`, n: dist.slice(from, to + 1).reduce((a, b) => a + b, 0), mine: score >= from && score <= to });
  }
  return cols;
}

export default function PublicQuiz() {
  const pid = useParams().pid!.toLowerCase();
  const key = `dm-play-${pid}`;
  const [info, setInfo] = useState<PublicQuizInfo | null>(null);
  const [play, setPlay] = useState<PlayState | null>(null);
  const [stage, setStage] = useState<Stage>('start');
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [mine, setMine] = useState<number | number[] | string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [cert, setCert] = useState<Certificate | null>(null);
  const [name, setName] = useState('');
  const pic = useCertificatePicture(cert);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  const q: PublicQuestion | undefined = play?.questions[0];
  const hits = play?.answers.map((a) => a.correct) ?? [];
  const players = info?.players ?? 0;
  const title = info?.title ?? play?.title ?? '';

  const adopt = useCallback((p: PlayState) => {
    setPlay(p);
    setReveal(null);
    setMine(null);
    setCert(p.certificate);
    if (p.certificate) setName(p.certificate.name);
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      const saved = store.get(key);
      const [i, p] = await Promise.all([
        api<PublicQuizInfo>(`/public/quiz/${encodeURIComponent(pid)}`).catch((e: Error) => e),
        saved ? api<PlayState>(`/public/plays/${encodeURIComponent(saved)}`).catch((e: Error) => { if (e instanceof ApiError && e.status === 404) store.del(key); return null; }) : null,
      ]);
      if (off) return;
      if (i instanceof Error) { if (!p?.finished) return setGone(i instanceof ApiError && i.status === 404 ? 'This quiz isn’t public right now.' : 'The quiz didn’t load. Check your internet and reload.'); }
      else setInfo(i);
      // A reload in the middle carries on where it stopped.
      if (p) { adopt(p); setStage(p.finished ? 'result' : p.answers.length ? 'q' : 'start'); }
    })();
    return () => { off = true; };
  }, [pid, key, adopt]);

  useEffect(() => {
    document.title = title ? `${title} · DeepMeter` : 'DeepMeter';
    return () => { document.title = 'DeepMeter'; };
  }, [title]);

  const attempt = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await work(); } catch (e) { setError(e instanceof ApiError ? e.message : 'No connection. Try again.'); } finally { setBusy(false); }
  };

  const start = (fresh = false) => attempt(async () => {
    let p = play;
    if (fresh || !p || p.finished) {
      p = await api<PlayState>(`/public/quiz/${encodeURIComponent(pid)}/plays`, { body: { player: playerId() } });
      store.set(key, p.id);
      adopt(p);
      setName('');
    }
    setStage('q');
    window.scrollTo(0, 0);
  });

  const answer = useCallback(async (value: number | number[] | string | null) => {
    if (!play || !q || busy || reveal) return;
    setBusy(true);
    setError('');
    setMine(value);
    try {
      setReveal(await api<Reveal>(`/public/plays/${play.id}/answers`, { body: { slideId: q.id, value } }));
    } catch (e) {
      setMine(null);
      if (e instanceof ApiError && e.status === 410) adopt(await api<PlayState>(`/public/plays/${play.id}`));
      else setError(e instanceof ApiError ? e.message : 'No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }, [play, q, busy, reveal, adopt]);

  const next = () => attempt(async () => {
    if (!play || !q || !reveal) return;
    if (play.questions.length > 1) {
      setPlay({ ...play, questions: play.questions.slice(1), answers: [...play.answers, { id: q.id, correct: reveal.correct }] });
      setReveal(null);
      setMine(null);
    } else {
      const p = await api<PlayState>(`/public/plays/${play.id}`);
      adopt(p);
      setStage(p.finished ? 'result' : 'q');
    }
    window.scrollTo(0, 0);
  });

  const make = (e: FormEvent) => {
    e.preventDefault();
    attempt(async () => {
      const c = await api<Certificate>(`/public/plays/${play!.id}/certificate`, { body: { name, day: today() } });
      setCert(c);
      setName(c.name);
    });
  };

  const shareScore = async () => {
    const text = `I got ${play!.score} of ${play!.total} on “${title}”. Can you beat me?`;
    const url = `${location.origin}/q/${pid}`;
    try {
      if (navigator.share) await navigator.share({ text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setNote('Copied'); setTimeout(() => setNote(''), 2000); }
    } catch { /* closed the share sheet */ }
  };

  // ---------- The crowd ----------
  const split = q && q.kind !== 'choice';
  const picked = split ? (reveal?.correct ? 0 : 1) : typeof mine === 'number' ? mine : -1;
  const cols = play?.finished && play.dist ? columns(play.dist, play.score) : null;

  const place = () => {
    const el = root.current, dots = layer.current?.children as HTMLCollectionOf<HTMLElement> | undefined;
    if (!el || !dots?.length) return;
    const base = el.getBoundingClientRect();
    const box = (n: Element) => { const r = n.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }; };
    const set = (i: number, x: number, y: number, s = 1, bg = '') => { dots[i].style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${s})`; dots[i].style.background = bg; };
    const slotEl = el.querySelector('[data-slot]');
    const b = slotEl ? box(slotEl) : { x: 0, y: 0, w: base.width, h: 0 };
    const cx = b.x + b.w / 2;
    const you = dots[100];
    you.style.boxShadow = '';
    const hide = (from: number) => { for (let i = from; i < 100; i++) set((i * 37) % 100, cx, b.y + b.h / 2, 0); };

    if (stage === 'start') {
      const k = Math.min(1, b.h / 350);
      const cy = b.y + 172 * k;
      questionMark().forEach(([x, y], i) => set(i, cx + x * k, cy + y * k, k));
      set(100, cx, cy + 128 * k, 5 * k);
    } else if (stage === 'q' && !reveal) {
      const n = Math.min(100, players);
      for (let i = 0; i < n; i++) set((i * 37) % 100, cx + ((i % 25) - (Math.min(n, 25) - 1) / 2) * Math.min(12.6, b.w / 26) + jitter(i * 7 + 1) * 11, b.y + 10 + Math.floor(i / 25) * 12.5 + jitter(i + 200) * 8, 0.85 + jitter(i + 400) * 0.35, '#111');
      hide(n);
      set(100, cx, b.y + b.h, 0);
    } else if (stage === 'q' && reveal) {
      const rows = [...el.querySelectorAll<HTMLElement>('[data-dots]')];
      const counts = spreadDots(reveal.crowd);
      const per = Math.max(1, Math.floor((rows[0]?.offsetWidth ?? 300) / 10.8));
      rows.forEach((r) => { const j = Number(r.dataset.dots); r.style.height = `${Math.max(1, Math.ceil((counts[j] + (j === picked ? 2 : 0)) / per)) * 11.5}px`; });
      let k = 0;
      rows.forEach((r) => {
        const j = Number(r.dataset.dots), o = box(r), good = split ? j === 0 : reveal.right.includes(j);
        for (let i = 0; i < counts[j]; i++, k++) set((k * 37) % 100, o.x + 4 + (i % per) * 10.8, o.y + 5 + Math.floor(i / per) * 11.5, 1, good ? '#111' : '#83857e');
        if (j === picked) { const c = counts[j] + (counts[j] ? 1 : 0); set(100, o.x + 4 + (c % per) * 10.8, o.y + 5 + Math.floor(c / per) * 11.5, 1.7, reveal.correct ? '#111' : '#c8402a'); }
      });
      hide(k);
      if (picked < 0) set(100, cx, base.height, 0);
    } else if (stage === 'result' && cols) {
      const counts = spreadDots(cols.map((c) => c.n));
      const w = b.w / cols.length;
      const wide = Math.max(1, Math.min(3, Math.floor(w / 15)));
      const step = Math.min(14, (b.h - 62) / Math.max(1, Math.ceil(Math.max(...counts) / wide) + 1));
      const floor = b.y + b.h - 38;
      let k = 0;
      cols.forEach((c, j) => {
        const x = b.x + (j + 0.5) * w;
        for (let i = 0; i < counts[j]; i++, k++) set((k * 37) % 100, x + ((i % wide) - (wide - 1) / 2) * 14, floor - Math.floor(i / wide) * step, Math.min(1.35, step / 9.5), '#111');
        if (c.mine) set(100, x, floor - Math.ceil(counts[j] / wide) * step - (counts[j] ? 9 : 4), 2.8, '#fff');
      });
      hide(k);
      you.style.boxShadow = '0 0 0 1.4px #111';
    } else if (stage === 'cert') {
      spiral(cx, b.y + b.h / 2, Math.min(11.4, b.h / 21.5)).forEach(([x, y], i) => set(i, x, y, 1.25 + i / 75, sealColor(hits, i)));
      set(100, cx, b.y + b.h / 2, 0);
    }
  };
  const latest = useRef(place);
  latest.current = place;

  useLayoutEffect(() => latest.current());
  useEffect(() => {
    if (!root.current) return;
    const seen = new ResizeObserver(() => latest.current());
    seen.observe(root.current);
    document.fonts?.ready.then(() => latest.current());
    return () => seen.disconnect();
  }, [stage, !!info, !!play]);

  // Bring the result and the Next button into view under a long question.
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reveal) foot.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [reveal]);

  if (gone) return (
    <div className="pq" data-s="start"><div className="pq-page"><Logo className="pq-logo" />
      <div className="pq-foot"><h1 className="pq-big">{gone}</h1><p>Ask whoever sent you the link.</p></div></div></div>
  );
  if (!info && !play) return <div className="pq" data-s="start"><div className="pq-page"><Logo className="pq-logo" /><p className="m-auto text-[17px]" role="status">Opening the quiz…</p></div></div>;

  const n = reveal ? reveal.crowd.reduce((a, b) => a + b, 0) : 0;
  const rightPct = reveal && n >= CROWD_MIN ? Math.round((100 * (split ? reveal.crowd[0] : reveal.right.reduce((a, i) => a + reveal.crowd[i], 0))) / n) : null;
  const wrongPct = rightPct === null ? null : 100 - rightPct;
  const finishers = play?.dist?.reduce((a, b) => a + b, 0) ?? 0;
  const beat = play?.dist ? beatShare(play.dist, play.score) : 0;
  const at = (play?.answers.length ?? 0) + 1;
  const count = (play?.answers.length ?? 0) + (play?.questions.length ?? 0);

  return (
    <div className="pq" data-s={stage}>
      <div className="pq-page" ref={root}>
        <div className="flex h-8 items-center justify-between text-[16px] font-semibold"><Logo className="pq-logo" />{stage === 'q' && <span className="num">{at} of {count}</span>}</div>

        {stage === 'start' && (
          <>
            <div data-slot className="pq-mark" />
            <div className="pq-foot">
              <h1 className="pq-big" style={{ fontSize: titleSize(title, [58, 44, 34, 28]) }}>{title}</h1>
              <p className="mb-2 text-[18px]">{info?.questions === 1 ? 'One question.' : `${info?.questions} questions.`} {players >= CROWD_MIN ? `${people(players)} played before you.` : 'See how you compare with everyone who played.'}</p>
              {error && <p role="alert">{error}</p>}
              <button className="pq-pill pq-white" onClick={() => start()} disabled={busy}>{busy ? 'Starting…' : 'Start'}</button>
              <p className="pq-wait">About {Math.max(1, Math.round((info?.questions ?? 1) / 5)) === 1 ? 'a minute' : `${Math.round(info!.questions / 5)} minutes`}. No sign-up.</p>
            </div>
          </>
        )}

        {stage === 'q' && q && (
          <>
            <Timer key={q.id} seconds={q.timer} running={!reveal && !busy} onEnd={() => answer(null)} done={!!reveal} />
            <h1 className="pq-q" style={{ fontSize: titleSize(q.question, [44, 34, 27, 22]) }}>{q.question}</h1>
            <Answers key={`a-${q.id}`} q={q} reveal={reveal} mine={mine} busy={busy} onAnswer={answer} showPct={n >= CROWD_MIN} />
            <div className="pq-foot" ref={foot}>
              {error && <p role="alert" className="font-semibold text-[#c8402a]">{error}</p>}
              {reveal ? (
                <>
                  <div aria-live="polite" className="grid gap-2">
                    <h2>{reveal.correct
                      ? wrongPct ? `You got it. ${wrongPct}% didn’t.` : 'You got it.'
                      : mine === null ? (wrongPct ? `Time’s up. ${wrongPct}% missed it.` : 'Time’s up.') : wrongPct ? `${wrongPct}% got this wrong too.` : 'Not this time.'}</h2>
                    {(split && !reveal.correct) && <p>{q.kind === 'order' ? 'Right order' : 'Answer'}: <b>{reveal.answer}</b></p>}
                    {reveal.explanation && <p>{reveal.explanation}</p>}
                  </div>
                  <button className="pq-pill" onClick={next} disabled={busy} autoFocus>{play!.questions.length > 1 ? 'Next' : 'See my score'}</button>
                </>
              ) : (
                <><div data-slot className="h-[62px]" /><p className="pq-wait">{players ? `${people(players)} played before you. Your turn.` : 'You’re the first to play this.'}</p></>
              )}
            </div>
          </>
        )}

        {stage === 'result' && play && cols && (
          <>
            <h1 className="pq-score" aria-label={`${play.score} of ${play.total}`}>{play.score}<small> of {play.total}</small></h1>
            <div data-slot className="pq-hist" aria-hidden>{cols.map((c, i) => <span key={c.label} style={{ left: `${((i + 0.5) * 100) / cols.length}%` }}>{c.label}</span>)}</div>
            <div className="pq-foot">
              <h2>{finishers === 0 ? 'You’re the first to finish. Send it to someone.'
                : finishers < CROWD_MIN ? `You’re one of the first ${finishers + 1} players.`
                : beat ? `You beat ${beat}% of players.` : 'Tough one. Have another go.'}</h2>
              {play.tryNo > 1 && <p>This was go number {play.tryNo}. Only first goes join the crowd.</p>}
              {error && <p role="alert">{error}</p>}
              <button className="pq-pill" onClick={() => { setStage('cert'); window.scrollTo(0, 0); }}>{cert ? 'See my certificate' : 'Get my certificate'}</button>
              <div className="pq-pair">
                <button className="pq-pill pq-white" onClick={() => start(true)} disabled={busy || !info}>Try again</button>
                <button className="pq-pill pq-white" onClick={shareScore}>{note || 'Share score'}</button>
              </div>
            </div>
          </>
        )}

        {stage === 'cert' && play && (
          <form onSubmit={make} className="flex flex-1 flex-col">
            <label className="mt-3.5 text-[15px] font-semibold" htmlFor="cert-name">Name on the certificate</label>
            <input id="cert-name" className="pq-name" maxLength={MAX_CERT_NAME} autoComplete="name" placeholder="Your full name" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="pq-cert">
              <div data-slot className="h-[250px] flex-none" />
              <p className="pq-cert-name" style={{ fontSize: `min(42px, calc((min(100vw, 460px) - 82px) / ${(0.57 * Math.max(4, ...(name || 'Your name').split(/\s+/).map((w) => w.length))).toFixed(2)}))` }}>{name || 'Your name'}</p>
              <p className="mt-2.5 text-[16px] leading-[1.35]">completed <b>{title}</b> with {play.score} of {play.total} right.</p>
              <div className="pq-cert-foot">
                <span>{cert ? <>{certDate(cert.day)}<br />Scan to check<br />{cert.code}</> : 'Your check code appears here once you make it.'}</span>
                {cert && <CodeSquare code={cert.code} className="w-24 flex-none" />}
              </div>
            </div>
            {(error || pic.note) && <p className="mb-3 text-center text-[15px] font-semibold" role="status">{error || pic.note}</p>}
            {cert && cert.name === name.trim() ? (
              <div className="pq-pair">
                <button type="button" className="pq-pill pq-white" onClick={pic.save} disabled={pic.busy}>{pic.busy ? 'One moment…' : 'Save picture'}</button>
                <button type="button" className="pq-pill" onClick={pic.share} disabled={pic.busy}>Share</button>
              </div>
            ) : (
              <button className="pq-pill" disabled={busy || name.trim().length < 2}>{busy ? 'One moment…' : cert ? 'Change the name' : 'Make my certificate'}</button>
            )}
            <button type="button" className="mt-3 h-11 text-[15px] font-semibold" onClick={() => setStage('result')}>Back to my score</button>
          </form>
        )}

        <div ref={layer} className="pq-dots" aria-hidden>{Array.from({ length: 101 }, (_, i) => <i key={i} className={i === 100 ? 'you' : ''} style={{ transitionDelay: `${((i * 37) % 100) * 4}ms` }} />)}</div>
      </div>
      {cert && <PictureSource c={cert} source={pic.ref} />}
    </div>
  );
}

function Timer({ seconds, running, done, onEnd }: { seconds: number; running: boolean; done: boolean; onEnd: () => void }) {
  const [left, setLeft] = useState(seconds * 1000);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (!seconds || !running || left <= 0) return;
    const from = Date.now(), had = left;
    const t = setInterval(() => {
      const now = Math.max(0, had - (Date.now() - from));
      setLeft(now);
      if (!now) { clearInterval(t); end.current(); }
    }, 200);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, running]);
  if (!seconds) return <div className="h-4" />;
  return (
    <div className="mt-2 flex h-5 items-center gap-3" role="timer" aria-label={`${Math.ceil(left / 1000)} seconds left`}>
      <div className="h-[5px] flex-1 overflow-hidden rounded-full bg-[#dfe1dc]"><div className="h-full origin-left rounded-full bg-[#111]" style={{ transform: `scaleX(${done ? 0 : left / (seconds * 1000)})`, transition: 'transform .2s linear' }} /></div>
      <span className="num w-6 text-right text-[14px] font-semibold" aria-hidden>{done ? '' : Math.ceil(left / 1000)}</span>
    </div>
  );
}

function Answers({ q, reveal, mine, busy, showPct, onAnswer }: { q: PublicQuestion; reveal: Reveal | null; mine: number | number[] | string | null; busy: boolean; showPct: boolean; onAnswer: (v: number | number[] | string) => void }) {
  const [picks, setPicks] = useState<number[]>([]);
  const [text, setText] = useState('');
  const total = reveal ? reveal.crowd.reduce((a, b) => a + b, 0) : 0;
  const pct = (n: number) => `${Math.round((100 * n) / Math.max(1, total))}%`;
  const shown = q.options.map((o, i) => [o, i] as const).filter(([o]) => o.trim());

  if (q.kind === 'choice') return (
    <div className={`pq-opts ${reveal ? 'open' : ''}`}>
      {shown.map(([o, i]) => (
        <button key={i} className={`pq-opt ${reveal?.right.includes(i) ? 'ok' : ''} ${mine === i ? 'mine' : ''}`} style={{ background: reveal ? undefined : optionColor(i) }} disabled={busy || !!reveal} onClick={() => onAnswer(i)}
          aria-label={reveal ? `${o}${reveal.right.includes(i) ? ', right answer' : ''}${mine === i ? ', your answer' : ''}${showPct ? `, ${pct(reveal.crowd[i])}` : ''}` : o}>
          <span className="flex items-start justify-between gap-3"><b>{o}</b>{reveal && showPct && <em className="num">{pct(reveal.crowd[i])}</em>}</span>
          <span data-dots={i} className="pq-lane" />
        </button>
      ))}
    </div>
  );

  if (reveal) return (
    <div className="pq-opts open">
      {q.kind === 'multi' && shown.map(([o, i]) => {
        const right = reveal.right.includes(i), chose = Array.isArray(mine) && mine.includes(i);
        return <div key={`o${i}`} className={`pq-chip ${right ? 'ok' : ''} ${chose ? 'mine' : ''}`}><b>{o}</b>{chose && <span>your pick</span>}{right && !chose && <span>missed</span>}</div>;
      })}
      {['Got it right', 'Missed it'].map((t, j) => (
        <div key={t} className={`pq-opt ${j === 0 ? 'ok' : ''} ${(j === 0) === reveal.correct ? 'mine' : ''}`}>
          <span className="flex items-start justify-between gap-3"><b>{t}</b>{showPct && <em className="num">{pct(reveal.crowd[j])}</em>}</span>
          <span data-dots={j} className="pq-lane" />
        </div>
      ))}
    </div>
  );

  if (q.kind === 'text') return (
    <form className="mt-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAnswer(text.trim()); }}>
      <input className="pq-type" maxLength={60} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Your answer" aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="pq-pill" disabled={busy || !text.trim()}>Answer</button>
    </form>
  );

  const order = q.kind === 'order';
  const ready = order ? picks.length === q.options.length : picks.length > 0;
  return (
    <div className="pq-opts">
      <p className="text-[16px]">{order ? 'Tap them in the right order, first to last.' : 'Pick every one that applies.'}</p>
      {shown.map(([o, i]) => {
        const at = picks.indexOf(i);
        return (
          <button key={i} className={`pq-chip tap ${at >= 0 ? 'mine' : ''}`} style={{ background: optionColor(i) }} aria-pressed={at >= 0} disabled={busy}
            onClick={() => setPicks((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))}>
            <b>{o}</b><span className={`num pq-tick ${at >= 0 ? 'on' : ''}`}>{at < 0 ? '' : order ? at + 1 : '✓'}</span>
          </button>
        );
      })}
      <button className="pq-pill" disabled={busy || !ready} onClick={() => onAnswer(order ? picks : [...picks].sort((a, b) => a - b))}>Answer</button>
    </div>
  );
}
