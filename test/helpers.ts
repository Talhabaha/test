import { DT, ENEMIES, type CharacterId, type EnemyKind } from '../src/shared/config.ts';
import { spawnEnemy } from '../src/server/sim/enemies.ts';
import { World } from '../src/server/sim/world.ts';

/** Deterministic RNG (mulberry32). */
export function seeded(seed = 1): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** World without waves; players p0, p1, ... stand 10 u apart, unarmed unless asked. */
export function makeWorld(count = 2, opts: { waves?: boolean; armed?: boolean; character?: CharacterId; seed?: number } = {}): World {
  const w = new World({
    players: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `P${i}`, character: opts.character ?? 'guardian' })),
    rng: seeded(opts.seed),
    waves: opts.waves ?? false,
  });
  [...w.players.values()].forEach((p, i) => {
    p.x = i * 10;
    p.y = 0;
    if (!opts.armed) p.weapons = [];
  });
  return w;
}

export function run(w: World, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) w.step();
}

export function addEnemy(w: World, kind: EnemyKind, x: number, y: number, hp = ENEMIES[kind].hp) {
  return spawnEnemy(w, kind, x, y, hp);
}

export const player = (w: World, i: number) => w.players.get(`p${i}`)!;
