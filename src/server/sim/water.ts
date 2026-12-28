import { BOSS } from '../../shared/config.ts';
import type { Boss, Shot } from './types.ts';
import type { World } from './world.ts';

const RIM = BOSS.arenaRadius + 2; // bullets that do not start at the boss come out of the water around the arena
const W = BOSS.water;

function shoot(w: World, look: 'hostile' | 'pearl' | 'needle', x: number, y: number, angle: number, speed: number): void {
  const shot: Shot = {
    id: w.nextId++, hostile: true, look, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    radius: W.radius[look], life: 30, damage: W.damage * w.bossDamageScale(), owner: 'boss',
  };
  w.shots.push(shot);
}

const DOWN = Math.PI / 2;
const someone = (w: World) => {
  const standing = w.standing();
  return standing[Math.floor(w.rng() * standing.length)] ?? { x: 0, y: 0 };
};

/** Each pattern: seconds between its volleys, and what volley number i does. All leave a way through. */
const PATTERNS: { every: number; fire: (w: World, b: Boss, i: number) => void }[] = [
  // Half rings, each one turned a little further than the one before.
  {
    every: 0.9,
    fire: (w, b, i) => {
      for (let k = -9; k <= 9; k++) shoot(w, 'hostile', b.enemy.x, b.enemy.y + W.muzzle, DOWN + (k + (i % 3) / 3) * 0.14, 6);
    },
  },
  // A wall falls through the arena. Its gap moves, and the next wall is already on its way.
  { every: 1.4, fire: wall },
  // Two streams sweep across each other like windscreen wipers.
  {
    every: 0.17,
    fire: (w, b, i) => {
      const swing = Math.sin((i * 0.17 * Math.PI * 2) / 5) * 1.05;
      shoot(w, 'hostile', b.enemy.x, b.enemy.y + W.muzzle, DOWN + swing, 7.5);
      shoot(w, 'hostile', b.enemy.x, b.enemy.y + W.muzzle, DOWN - swing, 7.5);
    },
  },
  // Rows from the left and the right by turns; the free lanes shift every time.
  {
    every: 1.3,
    fire: (w, _b, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      const shift = (Math.floor(i / 2) % 2) * 1.8;
      for (let y = -18 + shift; y <= 19; y += 3.6) shoot(w, 'needle', -side * Math.sqrt(RIM * RIM - y * y), y, side > 0 ? 0 : Math.PI, 7);
    },
  },
  // Fast fans at a player, with a slow half ring in between: nobody can stay where they are.
  {
    every: 0.8,
    fire: (w, b, i) => {
      if (i % 3 === 2) {
        for (let k = -5; k <= 5; k++) shoot(w, 'pearl', b.enemy.x, b.enemy.y + W.muzzle, DOWN + k * 0.22, 4.5);
        return;
      }
      const at = someone(w);
      const aim = Math.atan2(at.y - b.enemy.y - W.muzzle, at.x - b.enemy.x);
      for (let k = -2; k <= 2; k++) shoot(w, 'needle', b.enemy.x, b.enemy.y + W.muzzle, aim + k * 0.13, 11);
    },
  },
  // Walls again, now with a shot at a player between them.
  {
    every: 0.8,
    fire: (w, b, i) => {
      if (i % 2 === 0) return wall(w, b);
      const at = someone(w);
      shoot(w, 'needle', b.enemy.x, b.enemy.y + W.muzzle, Math.atan2(at.y - b.enemy.y - W.muzzle, at.x - b.enemy.x), 10);
    },
  },
];

function wall(w: World, b: Boss): void {
  const water = b.water!;
  water.gap = Math.max(-11, Math.min(11, water.gap + (w.rng() < 0.5 ? -1 : 1) * (1.5 + w.rng() * 2)));
  for (let x = -20; x <= 20; x += 2) if (Math.abs(x - water.gap) > 2.8) shoot(w, 'pearl', x, -RIM, DOWN, 7);
}

/** Bullets while the boss is in the water: one pattern after the other, with a breath in between. */
export function stepWater(w: World, b: Boss, dt: number): void {
  const water = b.water!;
  const length = W.seconds / PATTERNS.length;
  const before = Math.floor(water.time / length);
  water.time += dt;
  b.enemy.x = Math.sin((water.time / W.driftPeriod) * Math.PI * 2) * W.drift;
  const index = Math.min(PATTERNS.length - 1, Math.floor(water.time / length + 1e-9));
  if (index !== before) Object.assign(water, { volley: 0, next: W.rest });
  if ((index + 1) * length - water.time < W.rest && index === PATTERNS.length - 1) return; // it is about to leap back
  water.next -= dt;
  while (water.next <= 1e-9) {
    const pattern = PATTERNS[index]!;
    water.next += pattern.every;
    pattern.fire(w, b, water.volley++);
  }
}
