import { ENEMIES, POWERS, POWER_IDS, type PowerId } from '../../shared/config.ts';
import { damageEnemy, dropLoot, enemyHpScale } from './enemies.ts';
import type { Player } from './types.ts';
import type { World } from './world.ts';

export function randomPower(rng: () => number): PowerId {
  let roll = rng() * POWER_IDS.reduce((sum, id) => sum + POWERS[id].weight, 0);
  for (const id of POWER_IDS) {
    roll -= POWERS[id].weight;
    if (roll < 0) return id;
  }
  return POWER_IDS[0]!;
}

export function usePower(w: World, p: Player, id: PowerId): void {
  const near = (radius: number) =>
    w.enemies.filter((e) => e.hp > 0 && !ENEMIES[e.kind].heavy && Math.hypot(e.x - p.x, e.y - p.y) <= radius);

  if (id === 'freeze') {
    for (const e of near(POWERS.freeze.radius)) e.frozen = POWERS.freeze.seconds;
    w.effects.push({ kind: 'burst', x: p.x, y: p.y, radius: POWERS.freeze.radius, power: id });
  } else if (id === 'clear') {
    for (const e of near(POWERS.clear.radius)) {
      e.hp = 0;
      w.kills++;
      dropLoot(w, e, false);
    }
    w.enemies = w.enemies.filter((e) => e.hp > 0);
    w.effects.push({ kind: 'burst', x: p.x, y: p.y, radius: POWERS.clear.radius, power: id });
  } else if (id === 'magnet') {
    w.gems = w.gems.filter((g) => {
      if (Math.hypot(g.x - p.x, g.y - p.y) <= 25) {
        g.target = p.id;
        g.speed = 25;
        return true;
      }
      w.xp += g.xp; // too far to be seen flying in
      return false;
    });
  } else {
    p.flame = POWERS.flame.seconds;
    p.flameTick = 0;
  }
}

/** Burns the arc in front of every player with fire breath. */
export function stepFlames(w: World, dt: number): void {
  const c = POWERS.flame;
  for (const p of w.standing()) {
    if (p.flame <= 1e-9) continue;
    p.flame -= dt;
    p.flameTick -= dt;
    if (p.flameTick > 1e-9) continue;
    p.flameTick += c.tick;
    for (const e of w.grid.within(p, c.range)) {
      const angle = Math.atan2(e.y - p.y, e.x - p.x) - p.facing;
      if (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) > c.arc / 2) continue;
      damageEnemy(w, e, c.dps * c.tick * enemyHpScale(w.clock), p.x, p.y, p.id);
    }
  }
}
