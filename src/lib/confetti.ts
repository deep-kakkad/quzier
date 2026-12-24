import confetti from 'canvas-confetti';

let run = 0;

export function burst() {
  const me = ++run;
  const end = Date.now() + 1800;
  const colors = ['#c8f04b', '#111111', '#b9a8ff', '#ff9e85'];
  (function frame() {
    confetti({ particleCount: 4, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors });
    confetti({ particleCount: 4, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors });
    if (Date.now() < end && me === run) requestAnimationFrame(frame);
  })();
  confetti({ particleCount: 120, spread: 90, origin: { y: 0.55 }, colors });
}

/** Stops any running confetti (call when leaving the podium). */
export function stopConfetti() {
  run++;
  confetti.reset();
}
