import { ENEMIES } from '../../shared/config.ts';
import type { Enemy } from './types.ts';

const CELL = 2;
const MAX_RADIUS = Math.max(...Object.values(ENEMIES).map((e) => e.radius));
const key = (cx: number, cy: number) => (cx + 512) * 1024 + (cy + 512);

/** Buckets enemies by position so that range checks only look at the neighbourhood. */
export class EnemyGrid {
  private cells = new Map<number, Enemy[]>();

  rebuild(enemies: Enemy[]): void {
    this.cells.clear();
    for (const e of enemies) {
      const k = key(Math.floor(e.x / CELL), Math.floor(e.y / CELL));
      const cell = this.cells.get(k);
      if (cell) cell.push(e);
      else this.cells.set(k, [e]);
    }
  }

  /** Living enemies whose body reaches within range of the point. */
  within(from: { x: number; y: number }, range: number): Enemy[] {
    const found: Enemy[] = [];
    const reach = range + MAX_RADIUS;
    const x1 = Math.floor((from.x + reach) / CELL);
    const y1 = Math.floor((from.y + reach) / CELL);
    for (let cx = Math.floor((from.x - reach) / CELL); cx <= x1; cx++) {
      for (let cy = Math.floor((from.y - reach) / CELL); cy <= y1; cy++) {
        for (const e of this.cells.get(key(cx, cy)) ?? []) {
          const r = range + ENEMIES[e.kind].radius;
          if (e.hp > 0 && (e.x - from.x) ** 2 + (e.y - from.y) ** 2 <= r * r) found.push(e);
        }
      }
    }
    return found;
  }
}
