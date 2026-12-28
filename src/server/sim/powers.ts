import { ENEMIES, POWERS, POWER_IDS, type PowerId } from '../../shared/config.ts';
import { dropLoot } from './enemies.ts';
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
  } else {
    w.gems = w.gems.filter((g) => {
      if (Math.hypot(g.x - p.x, g.y - p.y) <= 25) {
        g.target = p.id;
        g.speed = 25;
        return true;
      }
      w.xp += g.xp; // too far to be seen flying in
      return false;
    });
  }
}
