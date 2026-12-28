import { walk } from '../shared/movement.ts';

const TRAIL_SECONDS = 0.3; // the server's answer may be this old
const JUMP = 3; // u; farther away than this the player was moved, not walking
const TOLERANCE = 0.05; // u, while walking
const TOLERANCE_STANDING = 0.4; // u; a figure that stands still should not slide
const CORRECTION_RATE = 6; // 1/s

/**
 * Moves the player's own character on this device in the same frame as the input. The server still decides:
 * its positions are compared with where this character has just been, and a real difference is evened out.
 */
export class OwnMovement {
  x = 0;
  y = 0;
  /** Direction being walked, or null while standing. */
  angle: number | null = null;
  private dirX = 0;
  private dirY = 0;
  private known = false;
  private offX = 0;
  private offY = 0;
  private time = 0;
  private trail: { time: number; x: number; y: number }[] = [];

  steer(x: number, y: number): void {
    const length = Math.max(1, Math.hypot(x, y));
    this.dirX = x / length;
    this.dirY = y / length;
    this.angle = x === 0 && y === 0 ? null : Math.atan2(y, x);
  }

  /** Forgets the position, for a new run or while the player is not walking. */
  reset(): void {
    this.known = false;
  }

  /** Takes in a position from the server, which is a little older than what is on the screen. */
  reconcile(x: number, y: number): void {
    if (!this.known || Math.hypot(x - this.x, y - this.y) > JUMP) {
      Object.assign(this, { x, y, known: true, offX: 0, offY: 0 });
      this.trail = [{ time: this.time, x, y }];
      return;
    }
    let best = Infinity;
    const compare = (px: number, py: number) => {
      const d = Math.hypot(x - px, y - py);
      if (d < best) [best, this.offX, this.offY] = [d, x - px, y - py];
    };
    this.trail.forEach((b, i) => {
      const a = this.trail[i - 1] ?? b;
      const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length2)) : 0;
      compare(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    });
    if (best <= (this.angle === null ? TOLERANCE_STANDING : TOLERANCE)) this.offX = this.offY = 0;
  }

  step(dt: number, speed: number, arena: boolean): void {
    if (!this.known) return;
    this.time += dt;
    const share = Math.min(1, dt * CORRECTION_RATE);
    const fixX = this.offX * share;
    const fixY = this.offY * share;
    this.offX -= fixX;
    this.offY -= fixY;
    for (const point of this.trail) {
      point.x += fixX;
      point.y += fixY;
    }
    Object.assign(this, walk(this.x, this.y, this.dirX * speed * dt + fixX, this.dirY * speed * dt + fixY, arena));
    this.trail.push({ time: this.time, x: this.x, y: this.y });
    while (this.trail[0]!.time < this.time - TRAIL_SECONDS) this.trail.shift();
  }
}
