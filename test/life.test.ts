import { expect, test } from 'vitest';
import { CHARACTERS, ENEMIES, PLAYER } from '../src/shared/config.ts';
import { addEnemy, makeWorld, player, run } from './helpers.ts';

test('input moves a player at walking speed and diagonals are not faster', () => {
  const w = makeWorld(1);
  w.setInput('p0', 1, 1);
  run(w, 1);
  expect(Math.hypot(player(w, 0).x, player(w, 0).y)).toBeCloseTo(PLAYER.speed * CHARACTERS.guardian.speed, 5);
});

test('non-finite input is ignored', () => {
  const w = makeWorld(1);
  w.setInput('p0', NaN, Infinity);
  run(w, 0.5);
  expect(player(w, 0).x).toBe(0);
});

test('contact damage lands once per 0.5 s, using the strongest touching enemy', () => {
  const w = makeWorld(1);
  addEnemy(w, 'walker', 0.1, 0);
  addEnemy(w, 'tank', -0.1, 0);
  run(w, 0.95);
  expect(player(w, 0).hp).toBe(140 - 2 * ENEMIES.tank.contact);
});

test('a player at 0 HP goes down and dies after 15 s without help', () => {
  const w = makeWorld(2);
  w.hurtPlayer(player(w, 0), 999);
  expect(player(w, 0).status).toBe('down');
  run(w, 14.9);
  expect(player(w, 0).status).toBe('down');
  run(w, 0.2);
  expect(player(w, 0).status).toBe('dead');
});

test('a teammate standing close for 3 s revives at half health', () => {
  const w = makeWorld(2);
  w.hurtPlayer(player(w, 0), 999);
  player(w, 1).x = 1;
  run(w, 2.9);
  expect(player(w, 0).status).toBe('down');
  run(w, 0.2);
  expect(player(w, 0)).toMatchObject({ status: 'up', hp: 70 });
});

test('leaving resets revive progress', () => {
  const w = makeWorld(2);
  w.hurtPlayer(player(w, 0), 999);
  player(w, 1).x = 1;
  run(w, 2);
  player(w, 1).x = 10;
  run(w, 0.1);
  player(w, 1).x = 1;
  run(w, 2);
  expect(player(w, 0).status).toBe('down');
});

test('the second fall after a revive is death', () => {
  const w = makeWorld(2);
  w.hurtPlayer(player(w, 0), 999);
  player(w, 1).x = 1;
  run(w, 3.1);
  w.hurtPlayer(player(w, 0), 999);
  expect(player(w, 0).status).toBe('dead');
});

test('the run is lost when nobody is standing', () => {
  const w = makeWorld(2);
  w.hurtPlayer(player(w, 0), 999);
  run(w, 0.1);
  expect(w.phase).toBe('run');
  w.hurtPlayer(player(w, 1), 999);
  run(w, 0.1);
  expect(w.phase).toBe('lost');
});

test('removing the last standing player loses the run', () => {
  const w = makeWorld(2);
  w.hurtPlayer(player(w, 0), 999);
  w.removePlayer('p1');
  run(w, 0.1);
  expect(w.phase).toBe('lost');
});
