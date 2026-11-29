import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, isCorrect, normalizeText, validateAnswer } from '../shared/answers.ts';
import { newSlide, type Slide } from '../shared/types.ts';

const s = (type: Slide['type'], extra: Partial<Slide> = {}): Slide => ({ ...newSlide(type, 'x'), ...extra });

test('typed answers ignore case, accents, punctuation and spaces', () => {
  assert.equal(normalizeText('  São   Paulo! '), 'sao paulo');
  const slide = s('type', { accepted: ['Photosynthesis', 'photo-synthesis'] });
  assert.equal(isCorrect(slide, 'PHOTOSYNTHESIS.'), true);
  assert.equal(isCorrect(slide, 'photo synthesis'), true);
  assert.equal(isCorrect(slide, 'respiration'), false);
});

test('validates each answer shape', () => {
  assert.equal(validateAnswer(s('mcq', { options: ['a', 'b'] }), 1), 1);
  assert.equal(validateAnswer(s('mcq', { options: ['a', 'b'] }), 2), null);
  assert.deepEqual(validateAnswer(s('scale', { options: ['x', 'y'], scaleMax: 5 }), [1, 5]), [1, 5]);
  assert.equal(validateAnswer(s('scale', { options: ['x', 'y'], scaleMax: 5 }), [1, 6]), null);
  assert.deepEqual(validateAnswer(s('rank', { options: ['a', 'b', 'c'] }), [2, 0, 1]), [2, 0, 1]);
  assert.equal(validateAnswer(s('rank', { options: ['a', 'b', 'c'] }), [0, 0, 1]), null);
  assert.equal(validateAnswer(s('type'), '   '), null);
  assert.equal(validateAnswer(s('type'), 'x'.repeat(100))?.toString().length, 60);
});

test('aggregates scale, rank and typed answers', () => {
  const sc = aggregate(s('scale', { options: ['q1', 'q2'], scaleMax: 5 }), [[5, 1], [3, 1]]);
  assert.deepEqual(sc, { kind: 'scale', max: 5, averages: [4, 1], dist: [[0, 0, 1, 0, 1], [2, 0, 0, 0, 0]] });
  const rk = aggregate(s('rank', { options: ['A', 'B', 'C'] }), [[1, 0, 2], [1, 2, 0]]);
  assert.deepEqual(rk.kind === 'rank' && rk.order, [1, 0, 2]);
  const tx = aggregate(s('type', { accepted: ['Paris'] }), ['paris', 'Paris', 'Lyon', 'lyon!'], ['lyon']);
  assert.ok(tx.kind === 'text');
  if (tx.kind === 'text') {
    assert.equal(tx.correctCount, 2);
    assert.deepEqual(tx.groups.map((g) => [g.key, g.count, g.correct, g.hidden]), [['paris', 2, true, false], ['lyon', 2, false, true]]);
  }
});
