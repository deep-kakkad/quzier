// Buzzer questions: who buzzed, whose turn it is, and what a right or wrong answer does.
// Pure functions over a plain object, so the state can be stored with the session and tested on its own.
import { DEFAULT_POINTS, type BuzzEntry, type BuzzStatus, type Slide } from './types.ts';

export const BUZZ_SECONDS = [5, 10, 15, 20, 30];
export const DEFAULT_BUZZ_SECONDS = 10;
/**
 * After the first signal the server waits this long before naming anyone, so a quicker
 * student on slower Wi-Fi still gets their place.
 */
export const BUZZ_SETTLE_MS = 400;
/** The most network delay a phone is given credit for when it reports its own reaction time. */
export const BUZZ_MAX_LAG_MS = 1500;

export interface BuzzRec {
  pid: string;
  /** Time between this student's buzzer lighting up and their press. */
  ms: number;
  status: BuzzStatus;
  /** Points won, or lost as a negative number. */
  points: number;
  /** What they typed, when answers are typed on the phone. */
  said?: string;
}

export interface BuzzState {
  /** When the buzzers last lit up (server clock). */
  litAt: number;
  /** Goes up each time the buzzers light again after a wrong answer. */
  round: number;
  /** Everyone who has buzzed, in the order their turns came or will come. */
  recs: BuzzRec[];
  upEndsAt: number | null;
  /** 'right' = someone got it, 'answer' = the teacher showed the answer. */
  over: 'right' | 'answer' | null;
  /** The last buzzer question's winner, when they sit this one out. */
  sitOut?: string;
}

export const newBuzz = (now: number, sitOut?: string): BuzzState => ({ litAt: now, round: 1, recs: [], upEndsAt: null, over: null, ...(sitOut && { sitOut }) });

export const buzzSeconds = (s: Pick<Slide, 'answerTime'>) => s.answerTime ?? DEFAULT_BUZZ_SECONDS;
export const buzzUp = (b: BuzzState) => b.recs.find((r) => r.status === 'up');
export const buzzWinner = (b: BuzzState | undefined) => b?.recs.find((r) => r.status === 'right')?.pid;
/** What a wrong answer takes off, as a positive number. */
export const buzzCost = (s: Pick<Slide, 'wrongCost' | 'points'>) => {
  const p = s.points ?? DEFAULT_POINTS;
  return s.wrongCost === 'all' ? p : s.wrongCost === 'half' ? Math.round(p / 2) : 0;
};

/**
 * The reaction time to record. Phones report their own, which cancels out most of the network delay;
 * the server only accepts it within what the delay could reasonably have been.
 */
export function reactionTime(reported: unknown, elapsed: number): number {
  const max = Math.max(0, elapsed);
  const r = typeof reported === 'number' && Number.isFinite(reported) ? reported : max;
  return Math.round(Math.min(max, Math.max(r, max - BUZZ_MAX_LAG_MS, 0)));
}

export function canBuzz(b: BuzzState, pid: string): boolean {
  return !b.over && b.sitOut !== pid && !b.recs.some((r) => r.pid === pid);
}

const PLACE: Record<BuzzStatus, number> = { right: 0, up: 0, line: 1, wrong: 2, skipped: 2 };
/** Whoever is up first, then the line by time, then those who are out in the order they were called. */
export function buzzOrder(b: BuzzState): BuzzRec[] {
  return [...b.recs].sort((x, y) => PLACE[x.status] - PLACE[y.status] || (x.status === 'line' ? x.ms - y.ms : 0));
}

export function press(b: BuzzState, pid: string, ms: number): boolean {
  if (!canBuzz(b, pid)) return false;
  b.recs.push({ pid, ms, status: 'line', points: 0 });
  return true;
}

/** Gives the turn to the quickest student in line, if nobody has it. */
export function callNext(b: BuzzState, slide: Slide, now: number): BuzzRec | null {
  b.upEndsAt = null;
  if (b.over || buzzUp(b)) return null;
  const next = b.recs.filter((r) => r.status === 'line').sort((x, y) => x.ms - y.ms)[0];
  if (!next) return null;
  next.status = 'up';
  b.upEndsAt = now + buzzSeconds(slide) * 1000;
  // Keep the record in the order turns were given.
  b.recs = [...b.recs.filter((r) => r !== next && r.status !== 'line'), next, ...b.recs.filter((r) => r !== next && r.status === 'line')];
  return next;
}

/** Marks whoever is up, then moves the turn on. Returns the marked record, or null if nobody was up. */
export function mark(b: BuzzState, slide: Slide, verdict: 'right' | 'wrong' | 'skipped', now: number, said?: string): BuzzRec | null {
  const r = buzzUp(b);
  if (!r || b.over) return null;
  r.status = verdict;
  if (said) r.said = said;
  b.upEndsAt = null;
  if (verdict === 'right') {
    r.points = slide.points ?? DEFAULT_POINTS;
    b.over = 'right';
    return r;
  }
  if (verdict === 'wrong') {
    r.points = -buzzCost(slide) || 0;
    if (slide.afterWrong === 'again') {
      b.recs = b.recs.filter((x) => x.status !== 'line');
      b.round++;
      b.litAt = now;
      return r;
    }
  }
  callNext(b, slide, now);
  return r;
}

/** Takes a removed student out of the running. Returns true if it was their turn. */
export function dropBuzz(b: BuzzState, pid: string, slide: Slide, now: number): boolean {
  const was = buzzUp(b)?.pid === pid;
  if (b.over) return false;
  b.recs = b.recs.filter((r) => r.pid !== pid || r.status === 'wrong' || r.status === 'skipped');
  if (was) callNext(b, slide, now);
  return was;
}

/** For the results page: in the order turns were given, then whoever was still waiting, quickest first. */
export const turnOrder = (b: BuzzState): BuzzRec[] => {
  const waiting = b.recs.filter((r) => r.status === 'line').sort((x, y) => x.ms - y.ms);
  return [...b.recs.filter((r) => r.status !== 'line'), ...waiting];
};

/** Records with names, for the screen and the results page. People who were removed are left out. */
export function buzzEntries(b: BuzzState | undefined, who: (pid: string) => { nickname: string; avatar: number; connected?: boolean } | undefined, order = buzzOrder): BuzzEntry[] {
  if (!b) return [];
  return order(b).flatMap((r) => {
    const p = who(r.pid);
    return p ? [{ id: r.pid, nickname: p.nickname, avatar: p.avatar, ms: r.ms, status: r.status, points: r.points, said: r.said, connected: p.connected ?? true }] : [];
  });
}
