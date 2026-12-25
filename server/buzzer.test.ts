import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUZZ_MAX_LAG_MS, buzzCost, buzzOrder, buzzUp, callNext, canBuzz, dropBuzz, mark, newBuzz, press, reactionTime } from '../shared/buzzer.ts';
import { isCorrect, validateAnswer } from '../shared/answers.ts';
import { cleanSlides } from './routes.ts';
import type { Slide } from '../shared/types.ts';

const slide: Slide = { id: 'b', type: 'buzz', question: 'Swoosh?', options: [], accepted: ['Nike'], points: 500, timer: 0 };
const start = (s: Slide = slide) => {
  const b = newBuzz(0);
  press(b, 'arjun', 2380);
  press(b, 'meera', 2140); // arrived later, pressed sooner
  callNext(b, s, 5000);
  press(b, 'kabir', 2950);
  return b;
};
const line = (b: ReturnType<typeof newBuzz>) => buzzOrder(b).map((r) => `${r.pid}:${r.status}`);

test('the quickest reaction goes first, and late buzzes queue by time', () => {
  const b = start();
  assert.deepEqual(line(b), ['meera:up', 'arjun:line', 'kabir:line']);
  assert.equal(b.upEndsAt, 15_000);
  assert.equal(press(b, 'kabir', 1), false);
  press(b, 'sana', 2500);
  assert.deepEqual(line(b), ['meera:up', 'arjun:line', 'sana:line', 'kabir:line']);
});

test('wrong passes the turn on with a fresh countdown; right ends it', () => {
  const b = start();
  assert.equal(mark(b, slide, 'wrong', 9000)?.points, 0);
  assert.deepEqual(line(b), ['arjun:up', 'kabir:line', 'meera:wrong']);
  assert.equal(b.upEndsAt, 19_000);
  assert.equal(canBuzz(b, 'meera'), false);
  assert.equal(canBuzz(b, 'dev'), true);
  mark(b, slide, 'skipped', 10_000);
  assert.equal(mark(b, slide, 'right', 11_000)?.points, 500);
  assert.equal(b.over, 'right');
  assert.deepEqual(line(b), ['kabir:right', 'meera:wrong', 'arjun:skipped']);
  assert.equal(canBuzz(b, 'dev'), false);
  assert.equal(mark(b, slide, 'right', 12_000), null);
});

test('buzz again clears the line and lights the buzzers for everyone else', () => {
  const s: Slide = { ...slide, afterWrong: 'again', wrongCost: 'half', answerTime: 5 };
  const b = start(s);
  assert.equal(b.upEndsAt, 10_000);
  assert.equal(mark(b, s, 'wrong', 9000)?.points, -250);
  assert.deepEqual(line(b), ['meera:wrong']);
  assert.deepEqual([b.round, b.litAt, buzzUp(b)], [2, 9000, undefined]);
  assert.equal(canBuzz(b, 'arjun'), true);
  assert.equal(canBuzz(b, 'meera'), false);
});

test('the last winner can be kept out, and removed students lose their place', () => {
  const b = newBuzz(0, 'meera');
  assert.equal(press(b, 'meera', 10), false);
  press(b, 'arjun', 20);
  press(b, 'kabir', 30);
  callNext(b, slide, 0);
  assert.equal(dropBuzz(b, 'arjun', slide, 100), true);
  assert.deepEqual(line(b), ['kabir:up']);
});

test('reaction times are trusted only within a plausible network delay', () => {
  assert.equal(reactionTime(2000, 2600), 2000);
  assert.equal(reactionTime(0, 9000), 9000 - BUZZ_MAX_LAG_MS);
  assert.equal(reactionTime(5000, 2600), 2600);
  assert.equal(reactionTime('x', 2600), 2600);
  assert.equal(reactionTime(Number.NaN, 2600), 2600);
  assert.equal(reactionTime(-5, 300), 0);
});

test('buzzer costs, typed answers and saved options', () => {
  assert.equal(buzzCost({}), 0);
  assert.equal(buzzCost({ wrongCost: 'all' }), 1000);
  assert.equal(validateAnswer(slide, '  nike ! '), 'nike !');
  assert.equal(isCorrect(slide, 'NIKE!'), true);
  assert.equal(isCorrect(slide, 'Adidas'), false);
  const [s] = cleanSlides([{ id: 'x', type: 'buzz', question: 'Q', options: ['junk'], accepted: ['A'], timer: 30, answerTime: 15, answerBy: 'phone', afterWrong: 'again', wrongCost: 'all', winnerSitsOut: true, points: 500, speedBonus: true }])!;
  assert.deepEqual(s, { id: 'x', type: 'buzz', question: 'Q', options: [], timer: 0, accepted: ['A'], answerTime: 15, answerBy: 'phone', afterWrong: 'again', wrongCost: 'all', winnerSitsOut: true, points: 500 });
  assert.deepEqual(cleanSlides([{ id: 'y', type: 'buzz', question: 'Q', answerTime: 7, wrongCost: 'lots', afterWrong: 'no' }]), [{ id: 'y', type: 'buzz', question: 'Q', options: [], timer: 0, accepted: [''] }]);
});
