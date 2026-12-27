import { BOSS, PLAYER } from '../src/shared/config.ts';
import type { World } from '../src/server/sim/world.ts';
import { statsOf } from '../src/server/sim/items.ts';
import type { Player } from '../src/server/sim/types.ts';

const STEP = 0.1; // s between looks at where the bullets are
const DEPTH = 14; // steps looked ahead
const WIDTH = 24; // plans kept per step
const DIRECTIONS = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)])] as [number, number][];

/** Direction that avoids the bullets now in the air best, found by trying out paths. Knows nothing about later ones. */
export function dodge(w: World, p: Player, margin = 0.1): [number, number] {
  const speed = PLAYER.speed * statsOf(p).speed;
  const bullets = w.shots.filter((s) => s.hostile);
  let plans = [{ x: p.x, y: p.y, cost: 0, first: DIRECTIONS[0]! }];
  for (let i = 1; i <= DEPTH; i++) {
    const time = i * STEP;
    const near = bullets.map((s) => ({ x: s.x + s.vx * time, y: s.y + s.vy * time, reach: s.radius + PLAYER.radius + margin }));
    const next = new Map<string, (typeof plans)[number]>();
    for (const plan of plans) {
      for (const dir of DIRECTIONS) {
        const x = plan.x + dir[0] * speed * STEP;
        const y = plan.y + dir[1] * speed * STEP;
        if (Math.hypot(x, y) > BOSS.arenaRadius) continue;
        let cost = plan.cost + Math.hypot(x, y - 6) * 0.002; // likes the open middle
        for (const b of near) {
          const d = Math.hypot(b.x - x, b.y - y);
          if (d < b.reach) cost += 10;
          else if (d < b.reach + 0.6) cost += (b.reach + 0.6 - d) * 0.5;
        }
        const key = `${Math.round(x * 2)},${Math.round(y * 2)}`;
        const known = next.get(key);
        if (!known || cost < known.cost) next.set(key, { x, y, cost, first: i === 1 ? dir : plan.first });
      }
    }
    plans = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, WIDTH);
  }
  return plans[0]?.first ?? [0, 0];
}
