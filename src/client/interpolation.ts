import { PATCH_RATE_MS } from "../shared/constants.ts";

export interface Pose { x: number; y: number; aim: number }
interface Snapshot { time: number; poses: Map<string, Pose> }

const DELAY_MS = 2 * PATCH_RATE_MS; // tolerates one late patch
const TELEPORT_DISTANCE = 150; // px, larger jumps are round restarts

/** Renders players slightly in the past, between two received server snapshots. */
export class Interpolator {
  private snapshots: Snapshot[] = [];

  push(time: number, poses: Map<string, Pose>): void {
    const last = this.snapshots.at(-1);
    // The server sends nothing while nothing changes; hold the old position over that gap.
    if (last && time - last.time > 2 * PATCH_RATE_MS) {
      this.snapshots.push({ time: time - PATCH_RATE_MS, poses: last.poses });
    }
    this.snapshots.push({ time, poses });
    while (this.snapshots.length > 2 && this.snapshots[1]!.time < time - 1000) this.snapshots.shift();
  }

  sample(id: string, now: number): Pose | undefined {
    const time = now - DELAY_MS;
    const nextIndex = this.snapshots.findIndex((s) => s.time > time);
    if (nextIndex === -1) return this.snapshots.at(-1)?.poses.get(id);
    const next = this.snapshots[nextIndex]!;
    const to = next.poses.get(id);
    const previous = this.snapshots[nextIndex - 1];
    const from = previous?.poses.get(id);
    if (!to || !from || !previous) return to ?? from;
    if (Math.hypot(to.x - from.x, to.y - from.y) > TELEPORT_DISTANCE) return to;
    const f = (time - previous.time) / (next.time - previous.time);
    const turn = Math.atan2(Math.sin(to.aim - from.aim), Math.cos(to.aim - from.aim)); // shortest way round
    return { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, aim: from.aim + turn * f };
  }
}
