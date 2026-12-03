import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importPlain } from './quizImport.ts';

const SAMPLE = `Fractions review

1. What is 1/2 + 1/4?
A) 2/6
B) 3/4
C) 1/8
Answer: B

2. 3/4 is greater than 2/3.
True / False
Answer: True

3. Write 0.5 as a fraction.
Answer: 1/2

4) Which planet is biggest?
a. Mars
b. *Jupiter
c. Venus
Explanation: Jupiter is the largest planet.

5. Favourite colour?
- Red
- Blue
- Green

Q6: The sun is a star.
Answer: F

7. Capital of France?
A) Paris
B) Rome
C) Berlin
8. 2+2?
A) 3
B) 4

Answers
7. A  8. B`;

test('plain import reads common layouts', () => {
  const { title, slides } = importPlain(SAMPLE);
  assert.equal(title, 'Fractions review');
  assert.deepEqual(
    slides.map((s) => [s.type, s.correct ?? s.accepted ?? null]),
    [['quiz', 1], ['tf', 0], ['type', ['1/2']], ['quiz', 1], ['mcq', null], ['tf', 1], ['quiz', 0], ['quiz', 1]],
  );
  assert.equal(slides[3].explanation, 'Jupiter is the largest planet.');
  assert.deepEqual(slides[7].options, ['3', '4']);
});

test('plain import without questions gives no slides', () => {
  assert.equal(importPlain('just a note').slides.length, 0);
});

test('plain import reads several correct answers', () => {
  const { slides } = importPlain('1. Which are primes?\nA) 2\nB) 4\nC) 5\nD) 9\nAnswer: A, C\n\n2. Pick the mammals\n- *whale\n- shark\n- *bat');
  assert.equal(slides[0].multi, true);
  assert.deepEqual(slides[0].corrects, [0, 2]);
  assert.equal(slides[0].correct, 0);
  assert.deepEqual(slides[1].corrects, [0, 2]);
});
