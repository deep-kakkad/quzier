// Public quizzes and certificates: rules and types shared by the server and the browser.
import { correctSet, displayOrder, isMulti, isScored, type Slide } from './types.ts';

/** Percentages stay hidden until this many real players have answered. */
export const CROWD_MIN = 30;
export const MAX_CERT_NAME = 50;
/** No 0/O, 1/I/L or U, so a code can be read off a picture and typed. */
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 8;
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

const filled = (o: string) => o.trim() !== '';

/** Slides that work without a teacher: complete questions with a right answer. Buzzers become "type the answer". */
export function isPlayable(s: Slide): boolean {
  if (!isScored(s) || !filled(s.question)) return false;
  if (s.type === 'type' || s.type === 'buzz') return (s.accepted ?? []).some(filled);
  if (s.type === 'rank') return s.options.length >= 2 && s.options.every(filled);
  const right = correctSet(s);
  return s.options.filter(filled).length >= 2 && right.length > 0 && right.every((i) => filled(s.options[i] ?? ''));
}

export interface PublicQuestion {
  id: string;
  kind: 'choice' | 'multi' | 'order' | 'text';
  question: string;
  /** For 'order' these arrive shuffled, so the right order never reaches the browser. Blank options are skipped when shown. */
  options: string[];
  timer: number;
}

/** A question as players get it: nothing in here gives the answer away. */
export function publicQuestion(s: Slide): PublicQuestion {
  const kind = s.type === 'rank' ? 'order' : s.type === 'type' || s.type === 'buzz' ? 'text' : isMulti(s) ? 'multi' : 'choice';
  const options = kind === 'order' ? displayOrder(s).map((i) => s.options[i]) : kind === 'text' ? [] : s.options;
  return { id: s.id, kind, question: s.question, options, timer: s.timer };
}

/** An order given in shuffled positions, turned back into the deck's own item numbers. */
export const unshuffle = (s: Slide, value: unknown): unknown => {
  if (s.type !== 'rank' || !Array.isArray(value)) return value;
  const order = displayOrder(s);
  return value.map((k) => order[Number(k)] ?? -1);
};

export function answerText(s: Slide): string {
  if (s.type === 'type' || s.type === 'buzz') return (s.accepted ?? []).find(filled) ?? '';
  if (s.type === 'rank') return s.options.join(', ');
  return correctSet(s).map((i) => s.options[i]).join(', ');
}

/** Splits `dots` dots in proportion to the counts, so they always add up. Up to `dots` players, one dot is one person. */
export function spreadDots(counts: number[], dots = 100): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= dots) return [...counts];
  const raw = counts.map((c) => (c * dots) / total);
  const out = raw.map(Math.floor);
  const byRest = raw.map((r, i) => [r - out[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0, left = dots - out.reduce((a, b) => a + b, 0); k < left; k++) out[byRest[k][1]]++;
  return out;
}

/** Share of earlier players with a lower score, 0 to 100. */
export function beatShare(dist: number[], score: number): number {
  const total = dist.reduce((a, b) => a + b, 0);
  return total ? Math.floor((100 * dist.slice(0, score).reduce((a, b) => a + b, 0)) / total) : 0;
}

export interface PublicQuizInfo {
  title: string;
  questions: number;
  /** People who finished their first try. */
  players: number;
}

export interface Reveal {
  correct: boolean;
  /** Right option numbers for 'choice' and 'multi'. */
  right: number[];
  answer: string;
  explanation?: string;
  /** Earlier players' first tries: picks per option ('choice'), or [right, wrong]. */
  crowd: number[];
}

export interface PlayState {
  id: string;
  title: string;
  questions: PublicQuestion[];
  answers: { id: string; correct: boolean }[];
  finished: boolean;
  score: number;
  total: number;
  tryNo: number;
  /** How many earlier players got each score, once finished. */
  dist: number[] | null;
  certificate: Certificate | null;
}

export interface Certificate {
  code: string;
  kind: 'completed' | 'passed';
  name: string;
  title: string;
  correct: number;
  total: number;
  /** Completed: right or wrong for each question, in order. */
  hits: boolean[] | null;
  /** Completed: which go this was, on that device. */
  tryNo: number | null;
  passMark: number | null;
  teacher: string | null;
  /** YYYY-MM-DD */
  day: string;
}
export type CertificateLookup = { withdrawn: false; certificate: Certificate } | { withdrawn: true };

export interface PublicSettings {
  on: boolean;
  publicId: string | null;
  playable: number;
  slides: number;
  untitled: boolean;
  players: number;
  /** Average share right over first tries. */
  average: number | null;
}

export interface SessionCertificates {
  /** Last teacher name used, to save typing it again. */
  teacher: string;
  issued: { participantId: string; withdrawn: boolean; certificate: Certificate }[];
}
