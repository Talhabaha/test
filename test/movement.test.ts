import { expect, test } from 'vitest';
import { OwnMovement } from '../src/client/ownMovement.ts';
import { stickVector } from '../src/client/input.ts';
import { CHARACTERS, DT, PLAYER } from '../src/shared/config.ts';
import { makeWorld, player, run } from './helpers.ts';

const FRAME = 1 / 60;
const WALK = PLAYER.speed * CHARACTERS.guardian.speed;

/** Plays the client against a server whose answers arrive late; returns the drawn x of every frame. */
function play(seconds: number, late: number, input: (time: number) => [number, number]) {
  const w = makeWorld(1);
  const own = new OwnMovement();
  own.reconcile(0, 0);
  const wire: { at: number; run: () => void }[] = [];
  const xs: number[] = [];
  let ticks = 0;
  let last = '';
  for (let time = 0; time < seconds; time += FRAME) {
    const [x, y] = input(time);
    own.steer(x, y);
    if (`${x},${y}` !== last) wire.push({ at: time + late / 2, run: () => w.setInput('p0', x, y) });
    last = `${x},${y}`;
    for (const message of wire.filter((m) => m.at <= time)) message.run();
    wire.splice(0, wire.length, ...wire.filter((m) => m.at > time));
    for (; ticks * DT <= time; ticks++) {
      w.step();
      const at = { x: player(w, 0).x, y: player(w, 0).y };
      wire.push({ at: time + late / 2, run: () => own.reconcile(at.x, at.y) });
    }
    own.step(FRAME, WALK, false);
    xs.push(own.x);
  }
  return { xs, own, server: player(w, 0) };
}

test('the own character moves in the very frame the key goes down, in even steps', () => {
  const { xs } = play(2, 0.08, () => [1, 0]);
  expect(xs[0]).toBeCloseTo(WALK * FRAME, 5);
  xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeCloseTo(WALK * FRAME, 2));
});

test('after stopping it stays put and agrees with the server', () => {
  const { xs, own, server } = play(3, 0.08, (time) => (time < 1.013 ? [1, 0] : [0, 0]));
  expect(Math.abs(xs.at(-1)! - xs[70]!)).toBeLessThan(0.02);
  expect(Math.hypot(own.x - server.x, own.y - server.y)).toBeLessThan(0.4);
});

test('it follows the server when the two really disagree, and jumps when it was moved far', () => {
  const own = new OwnMovement();
  own.reconcile(0, 0);
  own.reconcile(1, 0);
  for (let i = 0; i < 60; i++) own.step(FRAME, WALK, false);
  expect(own.x).toBeGreaterThan(0.6);
  own.reconcile(12, 0);
  expect(own.x).toBe(12);
});

test('the speed is the one the server uses, items included', () => {
  const w = makeWorld(1);
  player(w, 0).items = { speed: 3 };
  w.setInput('p0', 1, 0);
  run(w, 1);
  const own = new OwnMovement();
  own.reconcile(0, 0);
  own.steer(1, 0);
  for (let i = 0; i < 60; i++) own.step(FRAME, WALK * 1.3, false);
  expect(own.x).toBeCloseTo(player(w, 0).x, 3);
});

test('the joystick centre follows the finger, so turning back works at once', () => {
  const far = stickVector({ x: 0, y: 0 }, { x: 200, y: 0 });
  expect([far.x, far.y]).toEqual([1, 0]);
  expect(far.origin.x).toBeGreaterThan(100);
  const back = stickVector(far.origin, { x: far.origin.x - 20, y: 0 });
  expect(back.x).toBeCloseTo(-1, 5);
  expect(stickVector({ x: 0, y: 0 }, { x: 3, y: 0 })).toMatchObject({ x: 0, y: 0 });
});
