import { beforeEach, describe, expect, it } from "vitest";
import * as C from "../src/shared/constants.ts";
import { ArenaState, type Player } from "../src/server/state.ts";
import { addPlayer, applyInput, parseInput, removePlayer, step } from "../src/server/simulation.ts";

const DT = 1 / C.TICK_RATE;
let state: ArenaState;
let a: Player;
let b: Player;

function run(seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(state, DT);
}

const NONE: C.InputMessage = { dx: 0, dy: 0, aim: 0, attack: false, shield: false, roll: false };
const input = (p: Player, change: Partial<C.InputMessage>) => applyInput(p, { ...NONE, ...change });

/** b stands 60 px to the right of a, inside attack range. */
function faceOff() {
  Object.assign(a, { x: 500, y: 400 });
  Object.assign(b, { x: 560, y: 400 });
}

/** Two players in a running round. */
beforeEach(() => {
  state = new ArenaState();
  a = addPlayer(state, "a", "Ada");
  b = addPlayer(state, "b", "Baha");
  step(state, DT);
  expect(state.phase).toBe("playing");
  Object.assign(a, { x: 300, y: 400 });
  Object.assign(b, { x: 900, y: 400 });
});

describe("parseInput", () => {
  it("rejects malformed payloads", () => {
    const bad = [
      null, undefined, 5, "x", {}, { dx: 1, dy: 0 },
      { ...NONE, dx: "1" }, { ...NONE, dy: NaN }, { ...NONE, dx: Infinity }, { ...NONE, aim: NaN },
      { ...NONE, attack: 1 }, { ...NONE, shield: "true" }, { ...NONE, roll: undefined },
    ];
    for (const raw of bad) expect(parseInput(raw)).toBeNull();
  });
  it("clamps oversized vectors to unit length but keeps small ones", () => {
    for (const size of [1000, 1.7e308]) {
      const { dx, dy } = parseInput({ ...NONE, dx: size, dy: size })!;
      expect([dx, dy]).toEqual([expect.closeTo(Math.SQRT1_2), expect.closeTo(Math.SQRT1_2)]);
    }
    expect(parseInput({ ...NONE, dx: 0.3 })).toEqual({ ...NONE, dx: 0.3 });
  });
  it("wraps the aim angle", () => {
    expect(parseInput({ ...NONE, aim: 5 * Math.PI / 2 })!.aim).toBeCloseTo(Math.PI / 2);
  });
});

describe("movement", () => {
  it("converges to terminal speed and coasts to a stop", () => {
    a.y = 100;
    a.x = 50;
    a.inputX = 1;
    run(2);
    expect(a.vx).toBeCloseTo(C.ACCELERATION / C.DRAG, 0);
    a.inputX = 0;
    run(3);
    expect(Math.abs(a.vx)).toBeLessThan(1);
  });
  it("keeps players inside the arena", () => {
    a.inputX = a.inputY = -Math.SQRT1_2;
    run(5);
    expect(a.x).toBeGreaterThanOrEqual(C.PLAYER_RADIUS);
    expect(a.y).toBeGreaterThanOrEqual(C.PLAYER_RADIUS);
  });
});

describe("attack", () => {
  it("removes one hit point and knocks the target back", () => {
    faceOff();
    input(a, { attack: true });
    step(state, DT);
    expect([a.hp, b.hp]).toEqual([C.MAX_HP, C.MAX_HP - 1]);
    expect(a.action).toBe("attack");
    expect(b.vx).toBeGreaterThan(300);
  });
  it("registers a click that is released before the next tick", () => {
    faceOff();
    input(a, { attack: true });
    input(a, { attack: false });
    step(state, DT);
    expect(b.hp).toBe(C.MAX_HP - 1);
  });
  it("misses targets behind the attacker or out of range", () => {
    faceOff();
    input(a, { attack: true, aim: Math.PI });
    step(state, DT);
    expect(b.hp).toBe(C.MAX_HP);
    run(C.ATTACK_COOLDOWN + 0.1);
    Object.assign(a, { x: 500 });
    Object.assign(b, { x: 500 + C.ATTACK_REACH + C.PLAYER_RADIUS + 1 });
    input(a, { attack: true });
    step(state, DT);
    expect(b.hp).toBe(C.MAX_HP);
  });
  it("is limited by the cooldown while the button is held", () => {
    input(a, { attack: true });
    for (let t = 0; t < 1; t += DT) {
      faceOff();
      a.vx = b.vx = 0;
      step(state, DT);
    }
    expect(b.hp).toBe(C.MAX_HP - 3); // swings at 0, 0.45 and 0.9 s
  });
  it("eliminates after MAX_HP hits and names the last one standing", () => {
    for (let i = 0; i < C.MAX_HP; i++) {
      expect(state.phase).toBe("playing");
      faceOff();
      a.attackCooldown = 0;
      a.action = "idle";
      input(a, { attack: true });
      step(state, DT);
    }
    expect([b.action, b.hp]).toEqual(["dead", 0]);
    expect([state.phase, state.winner]).toEqual(["ended", "Ada"]);
  });
  it("keeps an eliminated player out while others still fight", () => {
    const c = addPlayer(state, "c", "Can");
    expect(c.action).toBe("dead"); // joined mid-round
    Object.assign(c, { action: "idle", hp: 1, x: 100, y: 100 });
    Object.assign(b, { action: "dead", hp: 0 });
    input(b, { dx: 1, attack: true });
    const x = b.x;
    run(5);
    expect([b.action, b.x, state.phase]).toEqual(["dead", x, "playing"]);
  });
  it("lets simultaneous lethal swings eliminate both players for a draw", () => {
    faceOff();
    a.hp = b.hp = 1;
    input(a, { attack: true });
    input(b, { attack: true, aim: Math.PI });
    step(state, DT);
    expect([a.action, b.action]).toEqual(["dead", "dead"]);
    expect([state.phase, state.winner]).toEqual(["ended", ""]);
  });
});

describe("shield", () => {
  it("blocks frontal hits and pushes the attacker back", () => {
    faceOff();
    input(b, { shield: true, aim: Math.PI });
    input(a, { attack: true });
    step(state, DT);
    expect(b.hp).toBe(C.MAX_HP);
    expect(a.vx).toBeLessThan(-300);
  });
  it("does not block hits from the side or from behind", () => {
    for (const aim of [Math.PI / 2, -Math.PI / 2, 0]) {
      faceOff();
      b.hp = C.MAX_HP;
      a.attackCooldown = 0;
      a.action = "idle";
      input(b, { shield: true, aim });
      input(a, { attack: true });
      step(state, DT);
      expect(b.hp).toBe(C.MAX_HP - 1);
    }
  });
  it("prevents attacking and halves the walking speed", () => {
    faceOff();
    a.y = b.y = 100;
    a.x = 50;
    input(a, { shield: true, attack: true, dx: 1 });
    run(1.5);
    expect(a.action).toBe("shield");
    expect(b.hp).toBe(C.MAX_HP);
    expect(a.vx).toBeLessThanOrEqual((C.ACCELERATION / C.DRAG) * C.SHIELD_SPEED_FACTOR);
  });
});

describe("roll", () => {
  it("takes damage while rolling and passes through players", () => {
    faceOff();
    input(b, { roll: true, dx: -1 });
    input(a, { attack: true });
    step(state, DT);
    input(b, {});
    expect([b.action, b.hp]).toEqual(["roll", C.MAX_HP - 1]);
    run(C.ROLL_DURATION);
    expect(b.x).toBeLessThan(a.x);
    expect(b.action).toBe("idle");
  });
  it("covers ROLL_SPEED * ROLL_DURATION and respects the cooldown", () => {
    input(a, { roll: true, aim: 0 }); // standing still: rolls towards the mouse
    const x = a.x;
    while (a.action !== "roll") step(state, DT);
    while (a.action === "roll") step(state, DT);
    expect(a.x - x).toBeGreaterThan(C.ROLL_SPEED * C.ROLL_DURATION * 0.9);
    expect(a.x - x).toBeLessThan(C.ROLL_SPEED * C.ROLL_DURATION * 1.25);
    input(a, { roll: true });
    step(state, DT);
    expect(a.action).toBe("idle");
    expect(a.rollCooldown).toBeGreaterThan(1);
    run(C.ROLL_COOLDOWN);
    input(a, { roll: true });
    step(state, DT);
    expect(a.action).toBe("roll");
  });
});

describe("collisions", () => {
  it("separates bodies and transfers momentum without damage", () => {
    Object.assign(a, { x: 600, vx: 400 });
    Object.assign(b, { x: 640, vx: 0 });
    step(state, DT);
    expect(b.x - a.x).toBeGreaterThanOrEqual(2 * C.PLAYER_RADIUS - 1e-3);
    expect(b.vx).toBeGreaterThan(300);
    expect(Math.abs(a.vx)).toBeLessThan(1);
    expect(b.hp).toBe(C.MAX_HP);
  });
  it("handles fully overlapping players without NaN", () => {
    Object.assign(b, { x: a.x, y: a.y });
    step(state, DT);
    expect([a.x, a.y, b.x, b.y].every(Number.isFinite)).toBe(true);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(1);
  });
});

describe("round lifecycle", () => {
  it("enters sudden death on timeout and keeps everyone's health", () => {
    a.hp = 3;
    Object.assign(a, { x: 550, y: 400 });
    Object.assign(b, { x: 650, y: 400 });
    const late = addPlayer(state, "c", "Can");
    run(C.ROUND_SECONDS - 0.1);
    expect(state.phase).toBe("playing");
    run(0.2);
    expect([state.phase, a.hp, b.hp, late.hp]).toEqual(["suddenDeath", 3, C.MAX_HP, 0]);
  });
  /** Both players stand still inside the final circle for the whole round. */
  function surviveCircle() {
    Object.assign(a, { x: 550, y: 400 });
    Object.assign(b, { x: 650, y: 400 });
    run(C.ROUND_SECONDS);
  }
  it("starts shrinking the circle at SHRINK_START and finishes when the drain starts", () => {
    Object.assign(a, { x: 550, y: 400 });
    Object.assign(b, { x: 650, y: 400 });
    run(C.SHRINK_START - 0.1);
    expect(state.safeRadius).toBeCloseTo(C.SAFE_RADIUS_START, 2);
    run(0.2);
    expect(state.safeRadius).toBeLessThan(C.SAFE_RADIUS_START - 1);
    run(C.SHRINK_SECONDS - 0.3);
    expect(state.safeRadius).toBeGreaterThan(C.SAFE_RADIUS_END);
    expect([state.phase, a.hp]).toEqual(["suddenDeath", C.MAX_HP]);
    run(0.3);
    expect(state.safeRadius).toBeCloseTo(C.SAFE_RADIUS_END);
    expect(a.hp).toBe(C.MAX_HP - 1);
  });
  it("eliminates whoever the shrinking circle leaves outside, even before sudden death", () => {
    Object.assign(a, { x: C.ARENA_WIDTH / 2, y: C.ARENA_HEIGHT / 2 });
    Object.assign(b, { x: 30, y: 30 });
    run(C.SHRINK_START);
    expect(b.action).not.toBe("dead");
    run(4);
    expect([b.action, state.phase, state.winner]).toEqual(["dead", "ended", "Ada"]);
  });
  it("drains one hit point per second only after SUDDEN_DEATH_SECONDS", () => {
    surviveCircle();
    run(C.SUDDEN_DEATH_SECONDS - 0.1);
    expect([a.hp, b.hp]).toEqual([5, 5]);
    run(0.2);
    expect([a.hp, b.hp]).toEqual([4, 4]);
    expect(state.safeRadius).toBeCloseTo(C.SAFE_RADIUS_END);
    run(1);
    expect([a.hp, b.hp]).toEqual([3, 3]);
  });
  it("is a draw if the drain eliminates everyone at once", () => {
    surviveCircle();
    run(C.SUDDEN_DEATH_SECONDS + C.MAX_HP - 1 + 0.1);
    expect([a.action, b.action, state.phase, state.winner]).toEqual(["dead", "dead", "ended", ""]);
  });
  it("lets the healthier player outlast the drain", () => {
    surviveCircle();
    a.hp = 2;
    run(C.SUDDEN_DEATH_SECONDS + 1.1);
    expect([a.action, state.phase, state.winner]).toEqual(["dead", "ended", "Baha"]);
  });
  it("freezes play on the result screen, then restarts everyone at full health", () => {
    const late = addPlayer(state, "c", "Can");
    run(1);
    faceOff();
    b.hp = 1;
    input(a, { attack: true });
    step(state, DT);
    expect(state.phase).toBe("ended");
    input(a, { dx: 1 });
    const x = a.x;
    run(1);
    expect(a.x).toBe(x);
    run(C.RESULT_SECONDS);
    expect([state.phase, state.safeRadius]).toEqual(["playing", expect.closeTo(C.SAFE_RADIUS_START, 2)]);
    for (const p of [a, b, late]) expect([p.action, p.hp]).toEqual(["idle", C.MAX_HP]);
  });
  it("gives the round to whoever stays when the rival leaves, then waits for players", () => {
    removePlayer(state, "b");
    step(state, DT);
    expect([state.phase, state.winner]).toEqual(["ended", "Ada"]);
    run(C.RESULT_SECONDS + 0.1);
    expect([state.phase, state.secondsLeft, a.hp]).toEqual(["waiting", 0, C.MAX_HP]);
  });
  it("reuses a freed slot and cleans up names", () => {
    removePlayer(state, "a");
    const c = addPlayer(state, "c", "   " + "x".repeat(50));
    expect(c.slot).toBe(0);
    expect(c.name).toBe("x".repeat(C.NAME_MAX_LENGTH));
    expect(addPlayer(state, "d", { evil: 1 }).name).toBe("Oyuncu 3");
  });
});

describe("modes", () => {
  it.each(Object.entries(C.MODES))("%s starts with the second player and gives everyone their own spawn", (mode, { maxPlayers }) => {
    state = new ArenaState({ mode: mode as C.Mode });
    addPlayer(state, "p0", "");
    step(state, DT);
    expect(state.phase).toBe("waiting");
    for (let i = 1; i < maxPlayers; i++) addPlayer(state, `p${i}`, "");
    const spawns = [...state.players.values()].map((p) => `${Math.round(p.x)},${Math.round(p.y)}`);
    expect(new Set(spawns).size).toBe(maxPlayers);
    step(state, DT);
    expect(state.phase).toBe("playing");
  });
});
