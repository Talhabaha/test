import * as C from "../shared/constants.ts";
import type { InputMessage } from "../shared/constants.ts";
import { Player, type ArenaState } from "./state.ts";

interface Point { x: number; y: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Snaps rounding residue to zero, so that n*dt lasts exactly n ticks.
const countDown = (time: number, dt: number) => (time - dt > 1e-6 ? time - dt : 0);
const isFiniteNumber = (v: unknown): v is number => Number.isFinite(v);
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Validates an untrusted client message. Returns null if it must be ignored. */
export function parseInput(raw: unknown): InputMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { dx, dy, aim, attack, shield, roll } = raw as Record<string, unknown>;
  if (!isFiniteNumber(dx) || !isFiniteNumber(dy) || !isFiniteNumber(aim)) return null;
  if (typeof attack !== "boolean" || typeof shield !== "boolean" || typeof roll !== "boolean") return null;
  // Pre-scale so that hypot() cannot overflow, then clamp to unit length.
  const scale = Math.max(1, Math.abs(dx), Math.abs(dy));
  const x = dx / scale;
  const y = dy / scale;
  const length = Math.max(1, Math.hypot(x, y));
  return { dx: x / length, dy: y / length, aim: wrapAngle(aim), attack, shield, roll };
}

export function applyInput(p: Player, input: InputMessage): void {
  p.inputX = input.dx;
  p.inputY = input.dy;
  p.aim = input.aim;
  p.attackHeld = input.attack;
  p.shieldHeld = input.shield;
  p.attackPressed ||= input.attack;
  p.rollPressed ||= input.roll;
}

export function addPlayer(state: ArenaState, id: string, rawName: unknown): Player {
  const used = new Set([...state.players.values()].map((p) => p.slot));
  let slot = 0;
  while (used.has(slot)) slot++;
  const name = typeof rawName === "string" ? rawName.trim().slice(0, C.NAME_MAX_LENGTH) : "";
  const player = new Player({ slot, name: name || `Oyuncu ${slot + 1}` });
  resetPlayer(player, spawnPoint(state.mode, slot));
  if (state.phase !== "waiting") eliminate(player); // spectates until the next round
  state.players.set(id, player);
  return player;
}

export function removePlayer(state: ArenaState, id: string): void {
  state.players.delete(id);
}

/** Advances the whole arena by dt seconds. */
export function step(state: ArenaState, dt: number): void {
  updatePhase(state, dt);
  const players = [...state.players.values()];

  if (state.phase !== "ended") {
    const attackers = players.filter((p) => updateAction(p, dt));
    const fighting = state.phase === "playing" || state.phase === "suddenDeath";
    if (fighting) resolveAttacks(attackers, players);

    const alive = standing(state);
    for (const p of alive) move(p, dt);
    resolveCollisions(alive);
    for (const p of alive) keepInside(p);

    const shrinking = state.phase === "suddenDeath" ||
      (state.phase === "playing" && state.timeLeft < C.ROUND_SECONDS - C.SHRINK_START);
    if (shrinking) shrinkSafeZone(state, alive, dt);
    if (fighting && standing(state).length <= 1) endRound(state);
  }
  for (const p of players) p.attackPressed = p.rollPressed = false;
}

function updatePhase(state: ArenaState, dt: number): void {
  const enoughPlayers = state.players.size >= C.MIN_PLAYERS;
  if (state.phase === "waiting") {
    if (enoughPlayers) startRound(state);
  } else {
    state.timeLeft = countDown(state.timeLeft, dt);
    if (state.timeLeft === 0) {
      if (state.phase === "playing") startSuddenDeath(state);
      else if (state.phase === "suddenDeath") drainHealth(state);
      else if (enoughPlayers) startRound(state);
      else waitForPlayers(state);
    }
  }
  state.secondsLeft = Math.ceil(state.timeLeft);
}

function waitForPlayers(state: ArenaState): void {
  state.phase = "waiting";
  resetArena(state);
}

function startSuddenDeath(state: ArenaState): void {
  state.phase = "suddenDeath";
  state.timeLeft = C.SUDDEN_DEATH_SECONDS;
}

function drainHealth(state: ArenaState): void {
  state.timeLeft = C.HP_DRAIN_INTERVAL;
  for (const p of state.players.values()) {
    if (p.action === "dead") continue;
    p.hp--;
    if (p.hp === 0) eliminate(p);
  }
}

function shrinkSafeZone(state: ArenaState, alive: Player[], dt: number): void {
  const speed = (C.SAFE_RADIUS_START - C.SAFE_RADIUS_END) / C.SHRINK_SECONDS;
  state.safeRadius = Math.max(C.SAFE_RADIUS_END, state.safeRadius - speed * dt);
  for (const p of alive) {
    const distance = Math.hypot(p.x - C.ARENA_WIDTH / 2, p.y - C.ARENA_HEIGHT / 2);
    if (distance > state.safeRadius) eliminate(p);
  }
}

const standing = (state: ArenaState) => [...state.players.values()].filter((p) => p.action !== "dead");

/** The last one standing wins; nobody left standing is a draw. */
function endRound(state: ArenaState): void {
  state.winner = standing(state)[0]?.name ?? "";
  state.phase = "ended";
  state.timeLeft = C.RESULT_SECONDS;
  state.secondsLeft = C.RESULT_SECONDS;
}

function eliminate(p: Player): void {
  p.hp = 0;
  p.action = "dead";
}

function startRound(state: ArenaState): void {
  state.phase = "playing";
  resetArena(state);
  state.timeLeft = C.ROUND_SECONDS;
}

function resetArena(state: ArenaState): void {
  state.timeLeft = 0;
  state.safeRadius = C.SAFE_RADIUS_START;
  for (const p of state.players.values()) resetPlayer(p, spawnPoint(state.mode, p.slot));
}

/** Slots are spread evenly around an ellipse. */
function spawnPoint(mode: C.Mode, slot: number): Point {
  const angle = Math.PI + (2 * Math.PI * slot) / C.MODES[mode].maxPlayers;
  return {
    x: C.ARENA_WIDTH / 2 + Math.cos(angle) * C.ARENA_WIDTH * 0.35,
    y: C.ARENA_HEIGHT / 2 + Math.sin(angle) * C.ARENA_HEIGHT * 0.35,
  };
}

function resetPlayer(p: Player, at: Point): void {
  p.x = at.x;
  p.y = at.y;
  p.vx = p.vy = p.actionTime = p.attackCooldown = p.rollCooldown = 0;
  p.hp = C.MAX_HP;
  p.action = "idle";
}

/** Advances timers and starts new actions. Returns true if a swing starts on this tick. */
function updateAction(p: Player, dt: number): boolean {
  p.attackCooldown = countDown(p.attackCooldown, dt);
  p.rollCooldown = countDown(p.rollCooldown, dt);
  p.actionTime = countDown(p.actionTime, dt);

  if (p.action === "dead") return false;
  if (p.action === "roll" && p.actionTime > 0) return false;

  if (p.rollPressed && p.rollCooldown === 0) {
    const length = Math.hypot(p.inputX, p.inputY);
    p.rollX = length > 0 ? p.inputX / length : Math.cos(p.aim);
    p.rollY = length > 0 ? p.inputY / length : Math.sin(p.aim);
    p.action = "roll";
    p.actionTime = C.ROLL_DURATION;
    p.rollCooldown = C.ROLL_COOLDOWN;
    return false;
  }
  if (p.action === "attack" && p.actionTime > 0) return false;

  if (p.shieldHeld) {
    p.action = "shield";
    return false;
  }
  if ((p.attackPressed || p.attackHeld) && p.attackCooldown === 0) {
    p.action = "attack";
    p.actionTime = C.ATTACK_DURATION;
    p.attackCooldown = C.ATTACK_COOLDOWN;
    return true;
  }
  p.action = "idle";
  return false;
}

/** Is `to` inside the arc that `from` faces? */
function faces(from: Player, to: Player, halfArc: number): boolean {
  const direction = Math.atan2(to.y - from.y, to.x - from.x);
  return Math.abs(wrapAngle(direction - from.aim)) <= halfArc;
}

/** All hits are found before any is applied, so simultaneous swings do not depend on join order. */
function resolveAttacks(attackers: Player[], players: Player[]): void {
  const hits = attackers.flatMap((attacker) =>
    players
      .filter((target) =>
        target !== attacker &&
        target.action !== "dead" &&
        Math.hypot(target.x - attacker.x, target.y - attacker.y) <= C.ATTACK_REACH + C.PLAYER_RADIUS && // the swing touches the body
        faces(attacker, target, C.ATTACK_HALF_ARC))
      .map((target) => ({
        attacker,
        target,
        blocked: target.action === "shield" && faces(target, attacker, C.SHIELD_HALF_ARC),
      })),
  );
  for (const { attacker, target, blocked } of hits) {
    if (target.hp === 0) continue; // already eliminated on this tick
    if (blocked) {
      knockBack(attacker, target);
      continue;
    }
    knockBack(target, attacker);
    target.hp--;
    if (target.hp === 0) eliminate(target);
  }
}

function knockBack(p: Player, away: Player): void {
  const angle = Math.atan2(p.y - away.y, p.x - away.x);
  p.vx += Math.cos(angle) * C.KNOCKBACK_SPEED;
  p.vy += Math.sin(angle) * C.KNOCKBACK_SPEED;
}

/** Exact velocity solution of v' = a - k*v over dt, so speed does not depend on tick rate. */
function move(p: Player, dt: number): void {
  if (p.action === "roll") {
    // Leaves the roll at terminal walking speed instead of sliding on at roll speed.
    const exitSpeed = C.ACCELERATION / C.DRAG;
    p.vx = p.rollX * exitSpeed;
    p.vy = p.rollY * exitSpeed;
    p.x += p.rollX * C.ROLL_SPEED * dt;
    p.y += p.rollY * C.ROLL_SPEED * dt;
    return;
  }
  const factor = p.action === "shield" ? C.SHIELD_SPEED_FACTOR : 1;
  const decay = Math.exp(-C.DRAG * dt);
  const gain = (C.ACCELERATION / C.DRAG) * (1 - decay) * factor;
  p.vx = p.vx * decay + p.inputX * gain;
  p.vy = p.vy * decay + p.inputY * gain;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
}

function keepInside(p: Player): void {
  const maxX = C.ARENA_WIDTH - C.PLAYER_RADIUS;
  const maxY = C.ARENA_HEIGHT - C.PLAYER_RADIUS;
  if ((p.x < C.PLAYER_RADIUS && p.vx < 0) || (p.x > maxX && p.vx > 0)) p.vx *= -C.WALL_RESTITUTION;
  if ((p.y < C.PLAYER_RADIUS && p.vy < 0) || (p.y > maxY && p.vy > 0)) p.vy *= -C.WALL_RESTITUTION;
  p.x = clamp(p.x, C.PLAYER_RADIUS, maxX);
  p.y = clamp(p.y, C.PLAYER_RADIUS, maxY);
}

function resolveCollisions(players: Player[]): void {
  players.forEach((a, i) => {
    for (const b of players.slice(i + 1)) collide(a, b);
  });
}

/** Equal-mass elastic collision: the velocity components along the normal are swapped. */
function collide(a: Player, b: Player): void {
  if (a.action === "roll" || b.action === "roll") return; // rolls pass through
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const overlap = 2 * C.PLAYER_RADIUS - distance;
  if (overlap <= 0) return;

  const nx = distance > 0 ? dx / distance : 1;
  const ny = distance > 0 ? dy / distance : 0;
  a.x -= (nx * overlap) / 2;
  a.y -= (ny * overlap) / 2;
  b.x += (nx * overlap) / 2;
  b.y += (ny * overlap) / 2;

  const approachA = a.vx * nx + a.vy * ny; // speed of a towards b
  const approachB = -(b.vx * nx + b.vy * ny); // speed of b towards a
  const closing = approachA + approachB;
  if (closing <= 0) return; // already separating

  a.vx -= closing * nx;
  a.vy -= closing * ny;
  b.vx += closing * nx;
  b.vy += closing * ny;
}
