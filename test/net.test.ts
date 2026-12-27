import { expect, test } from 'vitest';
import { CHARACTERS, DT, EVOLVE_LEVEL, PACKS, WEAPONS, WEAPON_DAMAGE_PER_LEVEL, type ItemId, type WeaponId } from '../src/shared/config.ts';
import { BIRD_STRIDE, COORD_SCALE } from '../src/shared/protocol.ts';
import { damageEnemy } from '../src/server/sim/enemies.ts';
import { gainWeapon } from '../src/server/sim/progression.ts';
import type { Enemy } from '../src/server/sim/types.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

const { net: NET, pelican: PELICAN, stork: STORK } = WEAPONS;

function armed(id: WeaponId, items: Partial<Record<ItemId, number>> = {}, character: 'fisher' | 'guardian' = 'guardian') {
  const w = makeWorld(1, { character });
  w.chests = [];
  const p = player(w, 0);
  p.weapons = [{ id, level: 1, timer: 0 }];
  p.items = items;
  p.maxHp = p.hp = 1e6;
  return { w, p };
}

const steps = (seconds: number) => Math.round(seconds / DT);
const place = (e: Enemy) => [e.x, e.y];

test('the net flies onto the densest crowd, holds it and hurts it a few times', () => {
  const { w, p } = armed('net');
  p.weapons[0]!.timer = 0;
  addEnemy(w, 'tank', -2.5, 0, 1000); // nearer, but alone
  const crowd = [0, 1, 2].map((i) => addEnemy(w, 'tank', 5, i * 1.7 - 1.7, 1000));
  run(w, NET.flight + DT);
  expect(w.zones.map((z) => z.kind)).toEqual(['net']);
  const at = crowd.map(place);
  run(w, 1);
  crowd.forEach((e, i) => expect(Math.hypot(e.x - at[i]![0]!, e.y - at[i]![1]!)).toBeLessThan(0.05));
  run(w, NET.duration - 1);
  expect(crowd.map((e) => 1000 - e.hp)).toEqual(crowd.map(() => 4 * NET.damage));
  expect(w.zones).toEqual([]);
  run(w, 0.5);
  expect(crowd[1]!.x).toBeLessThan(at[1]![0]!); // walks again
});

test('who is in the net neither bites nor flies off when hit, minibosses do both', () => {
  const { w, p } = armed('net');
  const near = addEnemy(w, 'tank', 1, 0, 1e4);
  run(w, NET.flight + 2 * DT);
  const hp = p.hp;
  const at = near.x;
  damageEnemy(w, near, 1, 0, 0, 'p0', 0.8);
  run(w, 1);
  expect([p.hp, near.x]).toEqual([hp, at]);

  const big = armed('net');
  const hive = addEnemy(big.w, 'elite', 4, 0, 1e4);
  run(big.w, NET.flight + DT);
  const before = hive.x;
  run(big.w, 0.5);
  expect(hive.hp).toBeLessThan(1e4);
  expect(hive.x).toBeLessThan(before);
});

test('swarms get stuck in the net too', () => {
  const { w } = armed('net');
  const e = addEnemy(w, 'swarm', 4, 0, 1e4);
  e.facing = Math.PI;
  run(w, NET.flight + 2 * DT);
  const at = e.x;
  run(w, 0.5);
  expect(e.x).toBe(at);
});

test('with two nets the second one goes to another crowd', () => {
  const { w } = armed('net', { amount: 1 });
  addEnemy(w, 'tank', 5, 0, 1000);
  addEnemy(w, 'tank', -5, 0, 1000);
  run(w, NET.flight + DT);
  expect(w.zones.map((z) => Math.sign(z.x)).sort()).toEqual([-1, 1]);
});

test('what dies in the fisher\'s net drops a health pack more often, and only there', () => {
  const packs = (character: 'fisher' | 'guardian', caught: boolean) => {
    const { w } = armed('net', {}, character);
    player(w, 0).weapons = [];
    for (let i = 0; i < 20000; i++) {
      const e = addEnemy(w, 'walker', 5, 0, 1);
      if (caught) e.net = 'p0';
      damageEnemy(w, e, 10, 0, 0, 'p0');
      w.gems = [];
      w.coins = [];
      w.enemies = [];
    }
    return w.packs.length / 20000;
  };
  const rare = PACKS.dropChance;
  expect(Math.abs(packs('guardian', true) - rare)).toBeLessThan(0.003);
  expect(Math.abs(packs('fisher', false) - rare)).toBeLessThan(0.003);
  expect(Math.abs(packs('fisher', true) - rare - CHARACTERS.fisher.netPack)).toBeLessThan(0.005);
  expect(CHARACTERS.fisher).toMatchObject({ weapon: 'net', netPack: 0.02 });
});

test('the pelican rests beside its player, dives on the nearest enemy and comes back', () => {
  const { w, p } = armed('pelican');
  run(w, DT);
  const bird = p.weapons[0]!.birds![0]!;
  expect(Math.hypot(bird.x - p.x, bird.y - p.y)).toBeCloseTo(PELICAN.rest, 5);
  expect(bird.height).toBe(PELICAN.height);
  addEnemy(w, 'tank', -6, 0, 1000);
  const near = addEnemy(w, 'tank', 4, 0, 1000);
  run(w, PELICAN.out + 2 * DT);
  expect(near.hp).toBe(1000 - PELICAN.damage);
  expect(bird.height).toBeLessThan(0.5);
  run(w, PELICAN.back);
  expect(bird.height).toBe(PELICAN.height);
  expect(Math.hypot(bird.x - p.x, bird.y - p.y)).toBeCloseTo(PELICAN.rest, 5);
});

test('a dive hits a small group once each and follows an enemy that walks', () => {
  const { w } = armed('pelican');
  const group = [addEnemy(w, 'runner', 5, 0, 1000), addEnemy(w, 'runner', 5, 0.5, 1000)];
  run(w, PELICAN.out + 2 * DT);
  expect(group.map((e) => 1000 - e.hp)).toEqual([PELICAN.damage, PELICAN.damage]);
});

test('the pelican dives as often as its interval says, sooner with less cooldown; more shots are more birds', () => {
  const total = (items: Partial<Record<ItemId, number>>) => {
    const { w } = armed('pelican', items);
    const e = addEnemy(w, 'tank', 3, 0, 1e6);
    for (let i = 0; i < steps(15); i++) {
      Object.assign(e, { x: 3, y: 0, push: undefined });
      w.step();
    }
    return (1e6 - e.hp) / PELICAN.damage;
  };
  expect(Math.abs(total({}) - 15 / PELICAN.interval)).toBeLessThanOrEqual(1);
  expect(total({ cooldown: 5 })).toBeGreaterThan(total({}) * 1.15);
  expect(total({ amount: 1 })).toBeGreaterThan(total({}) * 1.8);
});

test('net and pelican become the stork at the merge level', () => {
  const { p } = armed('net');
  p.weapons[0]!.level = EVOLVE_LEVEL;
  for (let i = 0; i < EVOLVE_LEVEL; i++) gainWeapon(p, 'pelican');
  expect(p.weapons.map((o) => o.id)).toEqual(['stork']);
});

test('the stork carries a net to the crowd, which pulls everyone to its middle', () => {
  const { w, p } = armed('stork');
  const crowd = [-2, 0, 2].map((y) => addEnemy(w, 'walker', 6, y, 1e4));
  run(w, 2 * DT);
  const bird = p.weapons[0]!.birds![0]!;
  expect(bird.carrying).toBe(true);
  run(w, STORK.out);
  expect(bird.carrying).toBe(false);
  const zone = w.zones[0]!;
  expect(zone.kind).toBe('stork');
  const spread = () => Math.abs(crowd[0]!.y - crowd[2]!.y);
  const before = spread();
  run(w, STORK.duration - 4 * DT);
  expect(spread()).toBeLessThan(before * 0.75);
  expect(zone.radius).toBeLessThan(STORK.radius * 0.65);
  for (const e of crowd) expect(Math.hypot(e.x - zone.x, e.y - zone.y)).toBeLessThan(zone.radius + 0.8);
  for (const e of crowd) expect(1e4 - e.hp).toBeGreaterThanOrEqual(3 * STORK.damage);
});

test('the stork strikes like a pelican as it drops the net, and dives again until the next one is due', () => {
  const { w, p } = armed('stork');
  const e = addEnemy(w, 'tank', 5, 0, 1e6);
  const blows: number[] = [];
  let nets = 0;
  const time = STORK.interval * 3 - 2 * DT;
  for (let i = 0; i < steps(time); i++) {
    Object.assign(e, { x: 5, y: 0, push: undefined });
    w.step();
    for (const f of w.effects) {
      if (f.kind !== 'land') continue;
      if (f.what === 'peck') blows.push(i);
      if (f.what === 'net') nets++;
    }
  }
  expect(nets).toBe(3); // as often as without the dives
  expect(blows.length).toBe(6);
  const bird = p.weapons[0]!.birds![0]!;
  expect(bird.state).toBe('rest');
  expect(bird.carrying).toBe(true);
});

test('a dive of the stork is as strong as that of the pelican that went into it', () => {
  expect(STORK.dive.damage).toBeCloseTo(PELICAN.damage * (1 + WEAPON_DAMAGE_PER_LEVEL * (EVOLVE_LEVEL - 1)), 5);
  const { w } = armed('stork');
  const crowd = addEnemy(w, 'tank', 5, 0, 1e4);
  run(w, STORK.out + STORK.back + STORK.dive.out + 4 * DT);
  const { damage } = STORK;
  const netted = 1e4 - crowd.hp - 2 * STORK.dive.damage;
  expect(netted / damage).toBeCloseTo(Math.round(netted / damage), 5);
  expect(Math.round(netted / damage)).toBeGreaterThanOrEqual(3);
});

test('birds and nets are part of the picture sent to clients', () => {
  const { w, p } = armed('stork', { amount: 1 });
  p.weapons.push({ id: 'pelican', level: 1, timer: 0 });
  p.facing = 1;
  run(w, DT);
  const { birds } = buildSnapshot(w, 'p0', 0);
  const rows = Array.from({ length: birds.length / BIRD_STRIDE }, (_, i) => birds.slice(i * BIRD_STRIDE, (i + 1) * BIRD_STRIDE));
  expect(rows.map((r) => r[1])).toEqual([1, 1, 0, 0]);
  expect(new Set(rows.map((r) => r[0])).size).toBe(4);
  const stork = p.weapons[0]!.birds![0]!;
  expect(rows[0]!.slice(2)).toEqual([Math.round(stork.x * COORD_SCALE), Math.round(stork.y * COORD_SCALE), STORK.height * COORD_SCALE, 100, 1]);
  addEnemy(w, 'tank', 6, 0, 1e4);
  run(w, STORK.out + DT);
  expect(buildSnapshot(w, 'p0', 0).zones[1]).toBe(5);
});
