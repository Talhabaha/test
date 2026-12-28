import { expect, test } from 'vitest';
import { BOSS, DT, ENEMIES } from '../src/shared/config.ts';
import { COORD_SCALE } from '../src/shared/protocol.ts';
import { startBoss } from '../src/server/sim/boss.ts';
import { damageEnemy } from '../src/server/sim/enemies.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';
import { dodge } from '../scripts/dodge.ts';
import { makeWorld, player, run } from './helpers.ts';

/** A boss just hurt down to half its HP. */
function halfway(seed = 1, count = 1) {
  const w = makeWorld(count, { seed });
  startBoss(w);
  const b = w.boss!;
  for (const p of w.players.values()) p.hp = p.maxHp = 1e6;
  damageEnemy(w, b.enemy, b.enemy.maxHp * 0.7, 0, 0, 'p0');
  return { w, b, p: player(w, 0) };
}
const until = (w: ReturnType<typeof makeWorld>, done: () => boolean, limit = 80) => {
  let seconds = 0;
  for (; !done() && seconds < limit; seconds += DT) w.step();
  return seconds;
};

test('at half its HP the boss cannot be hurt and jumps into the water above the arena', () => {
  const { w, b } = halfway();
  expect(b.enemy.hp).toBe(b.enemy.maxHp / 2); // a big hit does not skip the phase
  expect(damageEnemy(w, b.enemy, 1000, 0, 0, 'p0')).toBe(false);
  w.step();
  expect(b.state).toBe('dive');
  expect(buildSnapshot(w, 'p0', 0).boss).toMatchObject({ safe: true, state: 'dive', leap: { y: BOSS.water.y * COORD_SCALE, radius: 0 } });
  until(w, () => b.state === 'water', 3);
  expect(b.enemy.y).toBe(BOSS.water.y);
  expect(w.effects).toContainEqual(expect.objectContaining({ kind: 'land', what: 'water' }));
});

test('it stays there for a minute, then leaps back, can be hurt and is faster', () => {
  const { w, b } = halfway();
  until(w, () => b.state === 'water', 3);
  const before = w.bossTime;
  expect(until(w, () => b.state !== 'water')).toBeCloseTo(BOSS.water.seconds, 0);
  expect(w.bossTime).toBe(before); // the damage rise after 3:00 waits
  expect(b.state).toBe('crouch');
  until(w, () => b.state === 'walk', 3);
  expect(Math.hypot(b.enemy.x, b.enemy.y)).toBeLessThanOrEqual(BOSS.arenaRadius);
  expect(damageEnemy(w, b.enemy, 1000, 0, 0, 'p0')).toBe(true);
  expect(buildSnapshot(w, 'p0', 0).boss!.safe).toBe(false);
  Object.assign(b, { chargeTimer: 9, leapTimer: 9, ringTimer: 9 });
  Object.assign(b.enemy, { x: -10, y: 0 });
  Object.assign(player(w, 0), { x: 10, y: 0 });
  run(w, 1);
  expect(b.enemy.x + 10).toBeCloseTo(ENEMIES.boss.speed * BOSS.water.haste, 1);
  damageEnemy(w, b.enemy, 1e9, 0, 0, 'p0');
  w.step();
  expect(w.phase).toBe('won'); // only one bath
});

test('a leap or charge already under way ends before the dive', () => {
  const w = makeWorld(1);
  startBoss(w);
  const b = w.boss!;
  player(w, 0).hp = player(w, 0).maxHp = 1e6;
  b.leapTimer = 0;
  until(w, () => b.state === 'leap', 3);
  damageEnemy(w, b.enemy, b.enemy.maxHp * 0.6, 0, 0, 'p0');
  w.step();
  expect(b.state).toBe('leap');
  expect(until(w, () => b.state === 'dive', 3)).toBeLessThan(1);
});

test('the screen is sent more of what is above while the boss is in the water', () => {
  const { w, b, p } = halfway();
  until(w, () => b.state === 'water', 3);
  w.shots = [];
  Object.assign(p, { x: 0, y: 10 });
  w.shots.push({ id: 1, hostile: true, look: 'pearl', x: 0, y: -6, vx: 0, vy: 0, radius: 0.4, life: 9, damage: 1, owner: 'boss' });
  expect(buildSnapshot(w, 'p0', 0).shots[0]).toBe(1);
});

// A player who sees only the bullets in the air can get through; standing still does not work.
test.each([1, 2, 3])('the bullets of the water phase can be dodged but not ignored (seed %d)', (seed) => {
  const hits = (careful: boolean) => {
    const { w, b, p } = halfway(seed);
    until(w, () => b.state === 'water', 3);
    Object.assign(p, { x: 0, y: 6, weapons: [] });
    w.enemies = [b.enemy];
    let count = 0;
    let most = 0;
    w.hurtPlayer = () => void count++;
    for (let i = 0; b.state === 'water'; i++) {
      if (careful && i % 3 === 0) w.setInput('p0', ...dodge(w, p));
      w.step();
      most = Math.max(most, w.shots.length);
    }
    expect(most).toBeLessThanOrEqual(150);
    return count;
  };
  expect(hits(true)).toBeLessThanOrEqual(6);
  const standing = hits(false);
  expect(standing).toBeGreaterThan(18);
  expect(standing * BOSS.water.damage).toBeGreaterThan(140); // enough for the character with the most HP
});

test('the last player falling just as the boss gets ready to jump loses the run, without an error', () => {
  const { w, b, p } = halfway();
  until(w, () => b.state === 'water', 3);
  b.water!.time = BOSS.water.seconds - DT;
  p.hp = 1;
  w.shots.push({ id: 1, hostile: true, look: 'hostile', x: p.x, y: p.y, vx: 0, vy: 0, radius: 0.35, life: 1, damage: 6, owner: 'boss' });
  w.step();
  expect(w.phase).toBe('lost');
});
