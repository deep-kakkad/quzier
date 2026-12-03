// Turn pasted text (questions, options, answers) into slides.
// With ANTHROPIC_API_KEY set, Claude does the reading; otherwise a plain-text parser handles the common layouts.
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Slide } from '../shared/types.ts';

export const MAX_IMPORT_CHARS = 60_000;

export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
// Haiku keeps a typical import well inside Netlify's ~26 s proxy limit on /api; override with ANTHROPIC_MODEL.
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';

const SlideOut = z.object({
  type: z.enum(['quiz', 'tf', 'type', 'mcq', 'ynm', 'scale', 'rank', 'heading']),
  question: z.string(),
  options: z.array(z.string()),
  /** Index into options for quiz/tf/graded mcq; -1 when there is no correct answer. */
  correct: z.number().int(),
  /** Every correct index when a quiz question has more than one correct option ("select all that apply"); otherwise empty. */
  corrects: z.array(z.number().int()),
  /** Accepted answers for 'type' questions. */
  accepted: z.array(z.string()),
  explanation: z.string(),
  /** Heading body text. */
  body: z.string(),
  /** rank only: true when the text gives the correct order (options must then be listed in that order). */
  graded: z.boolean(),
});
const DeckOut = z.object({ title: z.string(), slides: z.array(SlideOut) });

const SYSTEM = `You convert a teacher's pasted text into slides for a live classroom quiz app called ClassPulse.

Slide types:
- quiz: one correct option among 2-8 options (the default for any question with options and a known answer). If several options are correct ("select all that apply", several marked answers), list all of them in corrects and put the first in correct.
- tf: a true/false statement; options are exactly ["True","False"]; correct is 0 for true, 1 for false.
- type: a short typed answer with no options; put the accepted spellings in accepted.
- mcq: an opinion poll with options and no correct answer (correct = -1). Use only when the text clearly has no right answer.
- ynm: Yes / No / Maybe poll (options exactly ["Yes","No","Maybe"], correct = -1).
- scale: a rating statement, options = statements to rate (correct = -1).
- rank: items to put in order, options = items (correct = -1). If the text gives the right order, list the options in that order and set graded = true; otherwise graded = false.
- heading: a section title; body holds any subtitle text.

Rules: keep the teacher's wording and order; strip numbering and option letters from the text; the answer may be given as a letter, the option text, an asterisk, a check mark, or "Answer:" lines. If an answer key is given at the end, match it to the questions by number. Put any explanation or rationale for a question in explanation (one or two sentences, may be empty). If the text has a title, use it; otherwise write a short title from the subject. Unused fields are empty strings, empty arrays, or -1.`;

export async function importWithAi(text: string): Promise<{ title: string; slides: Slide[] }> {
  const client = new Anthropic();
  // Streamed so long decks never trip the SDK's non-streaming time limit; the final message is parsed once complete.
  const message = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { format: zodOutputFormat(DeckOut) },
      system: SYSTEM,
      messages: [{ role: 'user', content: text }],
    })
    .finalMessage();
  if (message.stop_reason === 'refusal') throw new Error('The text could not be processed');
  if (message.stop_reason === 'max_tokens') throw new Error('That is too long for one import; paste it in smaller parts');
  const json = message.content.find((c) => c.type === 'text')?.text;
  if (!json) throw new Error('Could not read a quiz from that text');
  const out = DeckOut.parse(JSON.parse(json));
  return { title: out.title, slides: out.slides.map(toSlide).filter((s): s is Slide => !!s) };
}

function toSlide(s: z.infer<typeof SlideOut>): Slide | null {
  const id = crypto.randomUUID();
  const options = s.options.map((o) => o.trim()).filter(Boolean);
  const base = { id, question: s.question.trim(), timer: 0 } as const;
  switch (s.type) {
    case 'heading':
      return { ...base, type: 'heading', options: [], body: s.body.trim() };
    case 'tf':
      return { ...base, type: 'tf', options: ['True', 'False'], correct: s.correct === 1 ? 1 : 0, timer: 20, chart: 'bars', ...(s.explanation.trim() && { explanation: s.explanation.trim() }) };
    case 'type': {
      const accepted = s.accepted.map((a) => a.trim()).filter(Boolean);
      if (!accepted.length) return null;
      return { ...base, type: 'type', options: [], accepted, timer: 30, ...(s.explanation.trim() && { explanation: s.explanation.trim() }) };
    }
    case 'quiz':
      if (options.length < 2) return null;
      {
        const corrects = [...new Set(s.corrects.filter((c) => c >= 0 && c < options.length))].sort((a, b) => a - b);
        const explanation = s.explanation.trim() ? { explanation: s.explanation.trim() } : {};
        if (corrects.length > 1) return { ...base, type: 'quiz', options, multi: true, corrects, correct: corrects[0], timer: 20, chart: 'bars', ...explanation };
        return { ...base, type: 'quiz', options, correct: s.correct >= 0 && s.correct < options.length ? s.correct : corrects[0] ?? 0, timer: 20, chart: 'bars', ...explanation };
      }
    case 'mcq':
      if (options.length < 2) return null;
      return { ...base, type: 'mcq', options, timer: 0, chart: 'bars', ...(s.correct >= 0 && s.correct < options.length && { correct: s.correct }) };
    case 'ynm':
      return { ...base, type: 'ynm', options: ['Yes', 'No', 'Maybe'], chart: 'bars' };
    case 'scale':
      return { ...base, type: 'scale', options: options.length ? options : [base.question], scaleMax: 5, scaleLabels: ['Strongly disagree', 'Strongly agree'] };
    case 'rank':
      if (options.length < 2) return null;
      return { ...base, type: 'rank', options, ...(s.graded && { graded: true, timer: 30, ...(s.explanation.trim() && { explanation: s.explanation.trim() }) }) };
  }
}

// ---------- Plain-text parser (no API key) ----------

const OPTION = /^\s*(?:[([]?([A-Ha-h]|[1-8])[)\].:-]|[-*•])\s*(.+?)\s*$/;
const ANSWER = /^\s*(?:answer|ans|correct(?: answer)?|key)\s*[:=-]\s*(.+?)\s*$/i;
const QUESTION_NUM = /^\s*(?:q(?:uestion)?\s*)?(\d{1,3})\s*[).:-]\s*(.+)$/i;
const EXPLAIN = /^\s*(?:explanation|why|because|note)\s*[:=-]\s*(.+?)\s*$/i;

export function importPlain(text: string): { title: string; slides: Slide[] } {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: string[][] = [];
  let cur: string[] = [];
  let lastNum = 0;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      if (cur.length) blocks.push(cur), (cur = []);
      continue;
    }
    // A new numbered question starts a block even without a blank line: either a lettered-question style
    // ("Q3", "Question 3") or the next number in sequence (so "2. 4" inside a numeric option list is left alone).
    const q = line.match(QUESTION_NUM);
    if (q && cur.length) {
      const n = Number(q[1]);
      if (/^\s*q/i.test(line) || n === lastNum + 1 || !OPTION.test(line)) blocks.push(cur), (cur = []);
    }
    if (q && !cur.length) lastNum = Number(q[1]);
    cur.push(line);
  }
  if (cur.length) blocks.push(cur);

  // A trailing answer key such as "1. B  2. A" or one "n. x" per line.
  const key = new Map<number, string>();
  const last = blocks[blocks.length - 1];
  if (blocks.length > 1 && last.every((l) => /^\s*(answers?|answer key|key)\s*:?\s*$/i.test(l) || /^\s*\d{1,3}\s*[).:-]\s*\S{1,40}\s*$/.test(l) || /\d{1,3}\s*[).:-]\s*[A-Ha-h]\b/.test(l))) {
    for (const l of last) for (const m of l.matchAll(/(\d{1,3})\s*[).:-]\s*([^\s,;]+)/g)) key.set(Number(m[1]), m[2]);
    blocks.pop();
  }

  let title = '';
  const slides: Slide[] = [];
  let qn = 0;
  for (const block of blocks) {
    if (block.length === 1 && !QUESTION_NUM.test(block[0]) && !slides.length && !title) {
      title = block[0].trim().slice(0, 120);
      continue;
    }
    let question = '';
    let num: number | null = null;
    const options: string[] = [];
    const picks: number[] = [];
    let answerText: string | null = null;
    let explanation = '';
    for (const line of block) {
      const a = line.match(ANSWER);
      if (a) {
        answerText = a[1];
        continue;
      }
      const e = line.match(EXPLAIN);
      if (e) {
        explanation = e[1];
        continue;
      }
      if (question && !options.length && /^\s*true\s*(?:\/|or|,)\s*false\s*$/i.test(line)) {
        options.push('True', 'False');
        continue;
      }
      const o = question ? line.match(OPTION) : null;
      if (o) {
        let text = o[2];
        const marked = /^\*|\*$|✓|✔|\(correct\)/i.test(text);
        text = text.replace(/^\*\s*|\s*\*$|✓|✔|\(correct\)/gi, '').trim();
        if (marked) picks.push(options.length);
        options.push(text);
        continue;
      }
      const q = line.match(QUESTION_NUM);
      if (!question) {
        if (q) {
          num = Number(q[1]);
          question = q[2].trim();
        } else question = line.trim().replace(/^q\s*[:.]\s*/i, '');
      } else if (!options.length) question += ' ' + line.trim();
    }
    if (!question) continue;
    qn++;
    const keyed = key.get(num ?? qn);
    const ans = answerText ?? keyed ?? null;
    if (ans !== null && !picks.length && options.length) {
      // "B", "b)", "A, C", "A and D", "1 3", or the option text itself.
      const parts = ans.trim().split(/\s*(?:,|&|\band\b|\s)\s*/i).filter(Boolean);
      const letters = parts.map((part) => part.match(/^[([]?([A-Ha-h1-8])[)\].]?$/)?.[1]);
      if (parts.length && letters.every(Boolean)) {
        for (const l of letters as string[]) {
          const ch = l.toUpperCase();
          const i = /\d/.test(ch) ? Number(ch) - 1 : ch.charCodeAt(0) - 65;
          if (i < options.length && !picks.includes(i)) picks.push(i);
        }
      } else {
        const i = options.findIndex((o) => o.toLowerCase() === ans.trim().toLowerCase());
        if (i >= 0) picks.push(i);
      }
    }
    picks.sort((a, b) => a - b);
    const correct: number | null = picks.length ? picks[0] : null;
    const id = crypto.randomUUID();
    const ex = explanation ? { explanation: explanation.slice(0, 240) } : {};
    const isTf = options.length === 2 && options.every((o) => /^(true|false)$/i.test(o));
    if (isTf || (!options.length && ans && /^(true|false|t|f)$/i.test(ans.trim()))) {
      const falseAns = isTf ? correct === 1 : /^f/i.test(ans!.trim());
      slides.push({ id, type: 'tf', question, options: ['True', 'False'], correct: falseAns ? 1 : 0, timer: 20, chart: 'bars', ...ex });
    } else if (options.length >= 2 && correct !== null && correct >= 0 && correct < options.length) {
      const multi = picks.length > 1 ? { multi: true, corrects: picks.filter((i) => i < 8) } : {};
      slides.push({ id, type: 'quiz', question, options: options.slice(0, 8), correct, timer: 20, chart: 'bars', ...multi, ...ex });
    } else if (options.length >= 2) {
      slides.push({ id, type: 'mcq', question, options: options.slice(0, 8), timer: 0, chart: 'bars' });
    } else if (ans) {
      slides.push({ id, type: 'type', question, options: [], accepted: ans.split(/\s*(?:\||;|\s+or\s+)\s*/i).map((s) => s.trim()).filter(Boolean).slice(0, 8), timer: 30, ...ex });
    } else {
      slides.push({ id, type: 'heading', question: question.slice(0, 300), options: [], timer: 0 });
    }
  }
  return { title: title || 'Imported quiz', slides };
}
