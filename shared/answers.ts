// Answer validation, correctness and aggregation for every slide type.
// Shared by the live server, the results API and (for display) the browser.
import { MAX_SKETCH_CHARS, correctSet, isChoice, isMulti, type AnswerValue, type Slide, type SlideResult, type TextGroup } from './types.ts';

export const MAX_TEXT_ANSWER = 60;

/** Normalises typed answers: case, accents, punctuation and extra spaces are ignored. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const isPerm = (v: number[], n: number) =>
  v.length === n && v.every((x) => Number.isInteger(x) && x >= 0 && x < n) && new Set(v).size === n;

/** Checks a submitted answer against the slide. Returns the cleaned value, or null if invalid. */
export function validateAnswer(slide: Slide, raw: unknown): AnswerValue | null {
  if (isMulti(slide)) {
    if (!Array.isArray(raw)) return null;
    const v = [...new Set(raw.map(Number))].sort((a, b) => a - b);
    return v.length && v.every((x) => Number.isInteger(x) && x >= 0 && x < slide.options.length) ? v : null;
  }
  if (isChoice(slide.type)) {
    const v = Number(raw);
    return Number.isInteger(v) && v >= 0 && v < slide.options.length ? v : null;
  }
  if (slide.type === 'scale') {
    const max = slide.scaleMax ?? 5;
    if (!Array.isArray(raw) || raw.length !== slide.options.length) return null;
    const v = raw.map(Number);
    return v.every((x) => Number.isInteger(x) && x >= 1 && x <= max) ? v : null;
  }
  if (slide.type === 'rank') {
    if (!Array.isArray(raw)) return null;
    const v = raw.map(Number);
    return isPerm(v, slide.options.length) ? v : null;
  }
  if (slide.type === 'type' || slide.type === 'buzz') {
    if (typeof raw !== 'string') return null;
    const v = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_ANSWER);
    return normalizeText(v) ? v : null;
  }
  if (slide.type === 'draw') {
    if (typeof raw !== 'string' || raw.length > MAX_SKETCH_CHARS) return null;
    return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw) ? raw : null;
  }
  return null;
}

/** true/false for scored slides, null for polls. */
export function isCorrect(slide: Slide, value: AnswerValue): boolean | null {
  if (isMulti(slide)) {
    const want = correctSet(slide);
    return Array.isArray(value) && value.length === want.length && want.every((i) => value.includes(i));
  }
  if (slide.type === 'quiz' || slide.type === 'tf' || (slide.type === 'mcq' && typeof slide.correct === 'number')) return value === slide.correct;
  if (slide.type === 'rank' && slide.graded) return Array.isArray(value) && value.every((item, pos) => item === pos);
  if (slide.type === 'type' || slide.type === 'buzz') {
    const n = normalizeText(String(value));
    return (slide.accepted ?? []).some((a) => normalizeText(a) === n && n !== '');
  }
  return null;
}

/** Aggregates all answers to one slide. `hiddenKeys` are typed answers the teacher hid. */
export function aggregate(slide: Slide, values: AnswerValue[], hiddenKeys: Iterable<string> = [], who: { id: string; nickname: string; avatar: number }[] = []): SlideResult {
  if (slide.type === 'draw') return { kind: 'draw', items: who };
  // Buzzer results come from the session's own record of who pressed when (see buzzer.ts).
  if (slide.type === 'buzz') return { kind: 'buzz', entries: [] };
  if (slide.type === 'scale') {
    const max = slide.scaleMax ?? 5;
    const dist = slide.options.map(() => Array.from({ length: max }, () => 0));
    const sums = slide.options.map(() => 0);
    let n = 0;
    for (const v of values) {
      if (!Array.isArray(v) || v.length !== slide.options.length) continue;
      n++;
      v.forEach((r, i) => {
        if (r >= 1 && r <= max) {
          dist[i][r - 1]++;
          sums[i] += r;
        }
      });
    }
    return { kind: 'scale', max, averages: sums.map((s) => (n ? Math.round((s / n) * 10) / 10 : null)), dist };
  }
  if (slide.type === 'rank') {
    const sums = slide.options.map(() => 0);
    let n = 0;
    for (const v of values) {
      if (!Array.isArray(v) || v.length !== slide.options.length) continue;
      n++;
      v.forEach((item, pos) => {
        if (sums[item] !== undefined) sums[item] += pos + 1;
      });
    }
    const avgRank = sums.map((s) => (n ? Math.round((s / n) * 10) / 10 : null));
    const order = slide.options.map((_, i) => i).sort((a, b) => (avgRank[a] ?? 99) - (avgRank[b] ?? 99) || a - b);
    return { kind: 'rank', avgRank, order };
  }
  if (slide.type === 'type') {
    const hidden = new Set(hiddenKeys);
    const groups = new Map<string, { spellings: Map<string, number>; count: number; correct: boolean }>();
    let correctCount = 0;
    for (const v of values) {
      const text = String(v);
      const key = normalizeText(text);
      if (!key) continue;
      const correct = !!isCorrect(slide, text);
      if (correct) correctCount++;
      const g = groups.get(key) ?? { spellings: new Map(), count: 0, correct };
      g.count++;
      g.spellings.set(text, (g.spellings.get(text) ?? 0) + 1);
      groups.set(key, g);
    }
    const list: TextGroup[] = [...groups.entries()]
      .map(([key, g]) => ({
        key,
        text: [...g.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
        count: g.count,
        correct: g.correct,
        hidden: hidden.has(key),
      }))
      .sort((a, b) => Number(b.correct) - Number(a.correct) || b.count - a.count || a.text.localeCompare(b.text));
    return { kind: 'text', correctCount, total: values.length, groups: list };
  }
  const counts = slide.options.map(() => 0);
  for (const v of values) {
    if (typeof v === 'number' && counts[v] !== undefined) counts[v]++;
    else if (Array.isArray(v)) for (const i of v) if (counts[i] !== undefined) counts[i]++;
  }
  return { kind: 'choice', counts };
}
