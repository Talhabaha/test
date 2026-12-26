import { expect, test } from 'vitest';
import { FramePacer } from '../src/client/pacer.ts';

/** Plays seconds on a screen that refreshes at hz, where drawing at a detail level takes costMs. */
function play(pacer: FramePacer, seconds: number, hz: number, costMs: (detail: number) => number, start = 0): number {
  let drawn = 0;
  let now = start;
  while (now < start + seconds * 1000) {
    const draws = pacer.due(now);
    if (draws) drawn++;
    const busy = draws ? costMs(pacer.detail) : 0;
    now += Math.max(1, Math.ceil(busy / (1000 / hz) - 1e-6)) * (1000 / hz);
  }
  return drawn / seconds;
}

test('a fast 120 Hz screen draws about 60 frames per second at full detail', () => {
  const pacer = new FramePacer(3);
  expect(play(pacer, 5, 120, () => 4)).toBeCloseTo(60, -1);
  expect(pacer.detail).toBe(3);
});

test('a 60 Hz screen draws every frame', () => {
  expect(play(new FramePacer(2), 5, 60, () => 10)).toBeGreaterThan(58);
});

test('detail drops until the pictures come fast enough', () => {
  const pacer = new FramePacer(3);
  play(pacer, 12, 60, (detail) => detail * detail * 8); // 72, 32, 8 ms
  expect(pacer.detail).toBe(1);
});

test('detail comes back when lowering it did not help', () => {
  const pacer = new FramePacer(2);
  play(pacer, 8, 30, () => 5); // a battery saver holds the screen at 30 Hz
  expect(pacer.detail).toBe(2);
});

test('a pause, such as a hidden page, does not count as slow', () => {
  const pacer = new FramePacer(2);
  for (let i = 0; i < 10; i++) play(pacer, 0.7, 60, () => 5, i * 5000);
  expect(pacer.detail).toBe(2);
});

test('lowering starts from the detail really in use', () => {
  const pacer = new FramePacer(4);
  for (let now = 0; now < 2600; now += 50) pacer.due(now, 2);
  expect(pacer.detail).toBe(1);
});

test('a detail chosen by the player stays, however slow', () => {
  const pacer = new FramePacer(1);
  pacer.choose(3);
  play(pacer, 10, 60, () => 60);
  expect(pacer.detail).toBe(3);
});

test.each([[60, 60], [90, 90], [120, 60]])('on a %i Hz screen it draws %i pictures a second', (hz, expected) => {
  const pacer = new FramePacer(1);
  let drawn = 0;
  for (let i = 0; i < hz * 2; i++) if (pacer.due(1000 + (i * 1000) / hz + (i % 2) * 0.3)) drawn++;
  expect(Math.abs(drawn / 2 - expected)).toBeLessThan(2);
});

test('goes below the chosen detail only when that is allowed', () => {
  for (const [lower, detail] of [[false, 2], [true, 1]] as const) {
    const pacer = new FramePacer(2);
    pacer.choose(2, lower);
    for (let now = 0; now < 4000; now += 33) pacer.due(now);
    expect(pacer.detail).toBe(detail);
  }
});
