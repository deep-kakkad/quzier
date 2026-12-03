import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, isCorrect, validateAnswer } from '../shared/answers.ts';
import type { Slide } from '../shared/types.ts';

const slide: Slide = { id: 'm', type: 'quiz', question: 'Primes?', options: ['2', '4', '5', '9'], multi: true, corrects: [0, 2], correct: 0, timer: 0 };

test('multi quiz answers are validated, scored and counted', () => {
  assert.deepEqual(validateAnswer(slide, [2, 0, 2]), [0, 2]);
  assert.equal(validateAnswer(slide, []), null);
  assert.equal(validateAnswer(slide, 1), null);
  assert.equal(validateAnswer(slide, [0, 7]), null);
  assert.equal(isCorrect(slide, [0, 2]), true);
  assert.equal(isCorrect(slide, [0]), false);
  assert.equal(isCorrect(slide, [0, 1, 2]), false);
  assert.deepEqual(aggregate(slide, [[0, 2], [0], [1, 2]]), { kind: 'choice', counts: [2, 1, 2, 0] });
});

test('graded rank is correct only in the listed order', () => {
  const r: Slide = { id: 'r', type: 'rank', question: 'Order', options: ['a', 'b', 'c'], graded: true, timer: 0 };
  assert.equal(isCorrect(r, [0, 1, 2]), true);
  assert.equal(isCorrect(r, [0, 2, 1]), false);
  assert.equal(isCorrect({ ...r, graded: undefined }, [0, 1, 2]), null);
});
