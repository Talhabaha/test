import { expect, test } from 'vitest';
import { SnapshotBuffer } from '../src/client/interpolation.ts';
import type { Snapshot } from '../src/shared/protocol.ts';

const snap = (tick: number) => ({ tick }) as Snapshot;

test('playback stays between received snapshots and trails the newest one', () => {
  const buffer = new SnapshotBuffer();
  let last = 0;
  for (let frame = 0; frame < 240; frame++) {
    if (frame % 3 === 0) buffer.push(snap(frame / 3));
    const { from, to, t } = buffer.sample(1 / 60)!;
    const position = from.tick + (to.tick - from.tick) * t;
    expect(position).toBeGreaterThanOrEqual(last - 1e-9);
    last = position;
  }
  expect(79 - last).toBeGreaterThan(0.5);
  expect(79 - last).toBeLessThan(2.5);
});

test('a new run restarts playback', () => {
  const buffer = new SnapshotBuffer();
  buffer.push(snap(500));
  buffer.sample(0.016);
  buffer.push(snap(1));
  expect(buffer.sample(0.016)!.to.tick).toBe(1);
});
