// The certificate picture: a black card, with the dotted seal (completed) or the medal (passed).
import { useRef, useState, type RefObject } from 'react';
import QRCode from 'qrcode';
import { toBlob } from 'html-to-image';
import type { Certificate } from '../../shared/public';

/** Upper case keeps the square simple enough to scan from a small picture. */
export const certUrl = (code: string) => `${location.origin}/c/${code}`;
const qrText = (code: string) => `${location.origin.toUpperCase()}/C/${code}`;
const LIME = '#c8f04b';
const MISS = '#3a3c37';

export const certDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 100 little squares in a sunflower spiral; each stretch, from the middle out, is one question. */
export const spiral = (cx: number, cy: number, step: number): [number, number][] =>
  Array.from({ length: 100 }, (_, i) => {
    const r = step * Math.sqrt(i + 3);
    const a = i * 2.39996;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
export const sealColor = (hits: boolean[], i: number) => (hits[Math.floor((i * hits.length) / 100)] ? LIME : MISS);

export function CodeSquare({ code, size, x, y, className }: { code: string; size?: number; x?: number; y?: number; className?: string }) {
  const m = QRCode.create(qrText(code), { errorCorrectionLevel: 'L' }).modules;
  let d = '';
  for (let row = 0; row < m.size; row++) for (let col = 0; col < m.size; col++) if (m.get(row, col)) d += `M${col} ${row}h1v1h-1z`;
  const box = m.size + 6;
  return (
    <svg viewBox={`-3 -3 ${box} ${box}`} width={size} height={size} x={x} y={y} className={className} role="img" aria-label="Scan to check this certificate">
      <rect x={-3} y={-3} width={box} height={box} rx={1.2} fill="#fff" />
      <path d={d} fill="#111" shapeRendering="crispEdges" />
    </svg>
  );
}

/** Rough text width in ems for tightly set names: capitals, m and w are wide, i and l are thin. */
export const nameEms = (text: string) => [...text].reduce((n, c) => n + (/[MWmw]/.test(c) ? 0.86 : /[iljI.' -]/.test(c) ? 0.27 : c !== c.toLowerCase() ? 0.67 : 0.53), 0);
/** Rough width, good enough to shrink long lines until they fit. */
const fit = (text: string, max: number, size: number, per = 0.5) => Math.min(size, max / Math.max(1, [...text].length * per));
const clip = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('').trimEnd()}…` : s);

/** Splits a name over two lines at the space that keeps them most even. */
export function nameLines(name: string): [string, string] {
  const w = name.split(' ');
  if (w.length < 2) return ['', name];
  let best: [string, string] = [w[0], w.slice(1).join(' ')];
  for (let i = 1; i < w.length; i++) {
    const cut: [string, string] = [w.slice(0, i).join(' '), w.slice(i).join(' ')];
    if (Math.max(cut[0].length, cut[1].length) < Math.max(best[0].length, best[1].length)) best = cut;
  }
  return best;
}

function Seal({ hits }: { hits: boolean[] }) {
  return <>{spiral(676, 196, 21.5).map(([x, y], i) => { const s = 14 + i / 6.2; return <rect key={i} x={(x - s / 2).toFixed(1)} y={(y - s / 2).toFixed(1)} width={s.toFixed(1)} height={s.toFixed(1)} rx={(s / 4).toFixed(1)} fill={sealColor(hits, i)} />; })}</>;
}

const EDGE = 'M' + Array.from({ length: 224 }, (_, i) => {
  const a = (i / 224) * 2 * Math.PI;
  const q = 162 + 12 * Math.abs(Math.sin(a * 14));
  return `${(650 + q * Math.cos(a)).toFixed(1)} ${(250 + q * Math.sin(a)).toFixed(1)}`;
}).join('L') + 'Z';
const PULSE = 'M574 262h34l20-56 36 100 25-72 13 28h24';

function Medal() {
  const line = { fill: 'none', strokeWidth: 19, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <>
      <path d="M560 0H636L690 120H614Z" fill="#fff" /><path d="M740 0H664L610 120H686Z" fill="#c9ccc4" />
      <path d="M585 0H611L665 120H639Z" fill="#111" /><path d="M715 0H689L635 120H661Z" fill="#2b2d29" />
      <path d={EDGE} fill="#7d9c1c" transform="translate(5 9)" /><path d={EDGE} fill={LIME} />
      <circle cx="650" cy="250" r="138" fill="#a7cd2f" /><circle cx="653" cy="254" r="134" fill={LIME} />
      <path d={PULSE} {...line} stroke="#7d9c1c" transform="translate(3 5)" /><path d={PULSE} {...line} stroke="#111" />
    </>
  );
}

export function CertificateCard({ c }: { c: Certificate }) {
  const passed = c.kind === 'passed';
  const [a, b] = nameLines(c.name);
  const size = Math.min(112, 430 / Math.max(1, nameEms(a), nameEms(b)));
  const score = `${c.correct} of ${c.total} right`;
  const line1 = passed ? `${clip(c.title, 40)}, ${score}` : clip(c.title, 56);
  const line2 = passed ? `Taught live by ${clip(c.teacher ?? '', 34)}, pass mark ${c.passMark}` : score;
  return (
    <svg viewBox="0 0 900 600" className="block w-full" role="img" aria-label={`${passed ? 'Passed' : 'Completed'}: ${c.name}, ${c.title}, ${score}`} style={{ fontFamily: 'var(--font-sans)' }}>
      <rect width="900" height="600" fill="#111" />
      {passed ? <Medal /> : <Seal hits={c.hits ?? []} />}
      <g fill="#fff" fontWeight="600">
        <text x="52" y="94" fontSize="38" fill={LIME}>{passed ? 'Passed' : 'Completed'}</text>
        <g fontWeight="550" fontSize={size} letterSpacing="-.045em">
          <text x="47" y={386 - size * 0.9}>{a}</text>
          <text x="47" y="386">{b}</text>
        </g>
        <text x="53" y="456" fontSize={fit(line1, 640, 30, 0.52)}>{line1}</text>
        <text x="53" y="496" fontSize={fit(line2, 640, 25, 0.52)}>{line2}</text>
        <text x="53" y="530" fontSize="25">{certDate(c.day)}</text>
        <g fill="#a9aba4" fontSize="21" textAnchor="end"><text x="700" y="526">Scan to check</text><text x="700" y="554">{c.code}</text></g>
      </g>
      <CodeSquare code={c.code} x={716} y={422} size={140} />
    </svg>
  );
}

/** Save and Share buttons' work: turns the card into a picture. */
export function useCertificatePicture(c: Certificate | null): { ref: RefObject<HTMLDivElement | null>; save: () => Promise<void>; share: () => Promise<void>; busy: boolean; note: string } {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const say = (t: string) => {
    setNote(t);
    setTimeout(() => setNote(''), 2500);
  };
  const picture = async () => {
    const blob = await toBlob(ref.current!, { pixelRatio: 2, width: 900, height: 600 });
    if (!blob) throw new Error('no picture');
    return new File([blob], `deepmeter-${c!.name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.png`, { type: 'image/png' });
  };
  const run = (work: () => Promise<void>) => async () => {
    if (!c || !ref.current || busy) return;
    setBusy(true);
    try {
      await work();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') say('That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const save = run(async () => {
    const url = URL.createObjectURL(await picture());
    const a = document.createElement('a');
    a.href = url;
    a.download = `deepmeter-${c!.code}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    say('Saved');
  });
  const share = run(async () => {
    const link = certUrl(c!.code);
    const text = `${c!.name} ${c!.kind} “${c!.title}”`;
    if (navigator.share) {
      const file = await picture();
      const data = { text: `${text} ${link}`, files: [file] };
      await navigator.share(navigator.canShare?.(data) ? data : { text, url: link });
    } else {
      await navigator.clipboard.writeText(link);
      say('Link copied');
    }
  });
  return { ref, save, share, busy, note };
}

/** The card at full size, out of sight, for making the picture. */
export function PictureSource({ c, source }: { c: Certificate; source: RefObject<HTMLDivElement | null> }) {
  return (
    <div className="pointer-events-none fixed top-0 left-0 -z-10 h-0 w-0 overflow-hidden" aria-hidden>
      <div ref={source} style={{ width: 900, height: 600 }}><CertificateCard c={c} /></div>
    </div>
  );
}
