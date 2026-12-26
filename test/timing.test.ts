import { afterEach, expect, test, vi } from 'vitest';
import { measure, report } from '../src/client/timing.ts';

afterEach(() => vi.restoreAllMocks());

test('says per picture where the time went, and whose fault the longest wait was', () => {
  let clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const work = (part: 'rules' | 'draw' | 'hud', ms: number) => measure(part, () => (clock += ms));
  report(10_000);
  let line: string | null = null;
  let now = 10_000;
  for (let i = 0; line === null; i++) {
    work('draw', 2);
    if (i === 20) work('rules', 30);
    line = report((now += i === 20 ? 50 : 20));
  }
  expect(line).toBe('49 fps, kural 0.6, çizim 2.0, arayüz 0.0 ms, en uzun 50 (oyun 32) ms');
});
