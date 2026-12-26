const MIN_FRAME_MS = 10; // skips every other refresh of a 120 Hz screen, none of a 60 or 90 Hz one
const WINDOW_MS = 1000;
const PAUSE_MS = 400; // longer gaps are a hidden page or a stall, not slow drawing
const SLOW_FPS = 52;
const GAIN = 1.15; // lowering the detail must bring at least this much
const RETRY_MS = 20000;

/** Decides when to draw, and lowers the picture's detail on devices that cannot keep up. */
export class FramePacer {
  detail: number;
  /** Pictures per second lately, 0 until known. */
  fps = 0;
  private fixed = false;
  private last = -Infinity;
  private windowStart = 0;
  private frames = 0;
  private slowWindows = 0;
  /** Frame rate before the last lowering, until it is clear whether that helped. */
  private before: number | null = null;
  private previous = 0;
  private settling = false;
  private waitUntil = 0;
  private retry = RETRY_MS;

  constructor(detail: number) {
    this.detail = detail;
  }

  /** Sets the detail the player asked for. Unless it may go lower still, it stays there. */
  choose(detail: number, lower = false): void {
    this.detail = detail;
    this.fixed = !lower;
  }

  /** Call on every screen refresh; used is the detail the last picture had, if less than allowed. */
  due(now: number, used = this.detail): boolean {
    const gap = now - this.last;
    if (gap < MIN_FRAME_MS) return false;
    this.last = now;
    if (gap > PAUSE_MS) this.restart(now);
    this.frames++;
    if (now - this.windowStart >= WINDOW_MS) {
      const fps = (this.fps = ((this.frames - 1) * 1000) / (now - this.windowStart));
      this.restart(now);
      this.frames = 1;
      this.judge(fps, now, Math.min(used, this.detail));
    }
    return true;
  }

  private restart(now: number): void {
    this.windowStart = now;
    this.frames = 0;
  }

  private judge(fps: number, now: number, used: number): void {
    if (this.fixed) return;
    if (this.settling) {
      this.settling = false; // the switch itself costs a moment
      return;
    }
    if (this.before !== null) {
      const helped = fps >= this.before * GAIN;
      this.before = null;
      if (!helped) {
        this.detail = this.previous;
        this.waitUntil = now + this.retry;
        this.retry *= 2;
        return;
      }
    }
    this.slowWindows = fps < SLOW_FPS ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2 || used <= 1 || now < this.waitUntil) return;
    this.before = fps;
    this.previous = this.detail;
    this.detail = used - 1;
    this.slowWindows = 0;
    this.settling = true;
  }
}
