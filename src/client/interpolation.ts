import { TICK_RATE } from '../shared/config.ts';
import type { Snapshot } from '../shared/protocol.ts';

const DELAY_TICKS = 1.5; // how far behind the newest snapshot we draw, to hide network jitter

/** Keeps recent snapshots and says which two to blend for the current frame. */
export class SnapshotBuffer {
  private snaps: Snapshot[] = [];
  private playhead = 0;

  push(snap: Snapshot): void {
    const last = this.snaps.at(-1);
    if (last && snap.tick < last.tick) this.snaps = []; // a new run started
    this.snaps.push(snap);
    if (this.snaps.length > 12) this.snaps.shift();
  }

  clear(): void {
    this.snaps = [];
  }

  get latest(): Snapshot | undefined {
    return this.snaps.at(-1);
  }

  /** Advances the playhead by dt seconds. */
  sample(dt: number): { from: Snapshot; to: Snapshot; t: number } | null {
    const newest = this.snaps.at(-1);
    if (!newest) return null;
    const target = newest.tick - DELAY_TICKS;
    this.playhead += dt * TICK_RATE;
    const error = target - this.playhead;
    // Small drift is corrected gradually, big jumps (tab in background, new run) at once.
    this.playhead += Math.abs(error) > 5 ? error : error * Math.min(1, dt * 5);

    let from = this.snaps[0]!;
    let to = from;
    for (const s of this.snaps) {
      to = s;
      if (s.tick >= this.playhead) break;
      from = s;
    }
    const span = to.tick - from.tick;
    const t = span > 0 ? Math.max(0, Math.min(1, (this.playhead - from.tick) / span)) : 1;
    return { from, to, t };
  }
}
