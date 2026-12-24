import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scorePoints, rank } from './scoring.ts';
import { isProfane } from './profanity.ts';

test('wrong or unscored answers get 0 points', () => {
  assert.equal(scorePoints(false, 100, 20), 0);
  assert.equal(scorePoints(null, 100, 20), 0);
});

test('correct answers score 1000 instantly, 500 at the buzzer', () => {
  assert.equal(scorePoints(true, 0, 20), 1000);
  assert.equal(scorePoints(true, 10_000, 20), 750);
  assert.equal(scorePoints(true, 20_000, 20), 500);
  assert.equal(scorePoints(true, 99_000, 20), 500);
});

test('without the speed bonus every correct answer is 1000', () => {
  assert.equal(scorePoints(true, 19_000, 20, false), 1000);
  assert.equal(scorePoints(false, 1_000, 20, false), 0);
});

test('no timer uses a 30 s speed window', () => {
  assert.equal(scorePoints(true, 15_000, 0), 750);
});

test('ties share a rank', () => {
  const r = rank([
    { id: 'a', nickname: 'Ann', score: 900 },
    { id: 'b', nickname: 'Bob', score: 1200 },
    { id: 'c', nickname: 'Cat', score: 900 },
    { id: 'd', nickname: 'Dan', score: 100 },
  ]);
  assert.deepEqual(r.map((p) => [p.nickname, p.rank]), [['Bob', 1], ['Ann', 2], ['Cat', 2], ['Dan', 4]]);
});

test('a custom points value scales the whole range', () => {
  assert.equal(scorePoints(true, 0, 20, true, 400), 400);
  assert.equal(scorePoints(true, 20_000, 20, true, 400), 200);
  assert.equal(scorePoints(true, 19_000, 20, false, 1500), 1500);
  assert.equal(scorePoints(false, 0, 20, true, 1500), 0);
});

test('profanity filter catches disguised words but allows normal names', () => {
  assert.ok(isProfane('sh1t'));
  assert.ok(isProfane('F.u.c.k'));
  assert.ok(isProfane('fuuuuck'));
  for (const ok of ['Priya', 'Cassandra', 'Glass', 'Dickens fan', 'Sussex', 'Peacock', 'Grape', 'Hannah', 'Mr. Bass'])
    assert.ok(!isProfane(ok), ok);
});
