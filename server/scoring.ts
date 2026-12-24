// Quiz scoring and ranking. Pure functions so they are easy to test.

/** Seconds used for the speed bonus when a quiz question has no timer. */
export const NO_TIMER_WINDOW_S = 30;

/**
 * Points for one answer: `max` for an instant correct answer, falling linearly
 * to half at the end of the timer (or after 30 s without a timer). Wrong = 0.
 */
export function scorePoints(correct: boolean | null, ms: number, timerSec: number, speedBonus = true, max = 1000): number {
  if (!correct) return 0;
  if (!speedBonus) return max;
  const windowMs = (timerSec > 0 ? timerSec : NO_TIMER_WINDOW_S) * 1000;
  const frac = Math.min(Math.max(ms / windowMs, 0), 1);
  return Math.round(max - (max / 2) * frac);
}

export interface Rankable {
  id: string;
  nickname: string;
  score: number;
}

/** Sort by score (desc), then nickname. Equal scores share a rank (1, 2, 2, 4). */
export function rank<T extends Rankable>(people: T[]): (T & { rank: number })[] {
  const sorted = [...people].sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
  let lastScore = Number.NaN;
  let lastRank = 0;
  return sorted.map((p, i) => {
    if (p.score !== lastScore) {
      lastRank = i + 1;
      lastScore = p.score;
    }
    return { ...p, rank: lastRank };
  });
}
