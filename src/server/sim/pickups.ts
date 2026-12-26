import { GEM, PACKS, PLAYER, SPAWN } from '../../shared/config.ts';
import { addXp } from './progression.ts';
import type { World } from './world.ts';

export function addGem(w: World, x: number, y: number, xp: number): void {
  if (w.gems.length < SPAWN.maxGems) w.gems.push({ id: w.nextId++, x, y, xp, target: null, speed: 0 });
  else w.gems[Math.floor(w.rng() * w.gems.length)]!.xp += xp;
}

export function stepPickups(w: World, dt: number): void {
  const standing = w.standing();
  w.gems = w.gems.filter((g) => {
    if (g.target && w.players.get(g.target)?.status !== 'up') g.target = null;
    if (!g.target) {
      let nearest: number = PLAYER.pickupRange;
      for (const p of standing) {
        const d = Math.hypot(p.x - g.x, p.y - g.y);
        if (d > nearest) continue;
        nearest = d;
        g.target = p.id;
        g.speed = GEM.startSpeed;
      }
      if (!g.target) return true;
    }
    const p = w.players.get(g.target)!;
    const dx = p.x - g.x;
    const dy = p.y - g.y;
    const d = Math.hypot(dx, dy);
    const step = g.speed * dt;
    if (d - step <= GEM.touch) {
      addXp(w, g.xp);
      return false;
    }
    g.x += (dx / d) * step;
    g.y += (dy / d) * step;
    g.speed += GEM.acceleration * dt;
    return true;
  });

  w.packs = w.packs.filter((pack) => {
    const { heal, radius } = PACKS[pack.kind];
    const taker = standing.find((p) => p.hp < p.maxHp && Math.hypot(p.x - pack.x, p.y - pack.y) <= PLAYER.radius + radius);
    if (!taker) return true;
    taker.hp = Math.min(taker.maxHp, taker.hp + taker.maxHp * heal);
    return false;
  });
}
