import {
  ENEMIES, MINIBOSS, MINIBOSS_WAVES, PACKS, SPAWN, WAVES, WEAVER, type EnemyKind, type WaveKind,
} from '../../shared/config.ts';
import type { Enemy, Player } from './types.ts';
import type { World } from './world.ts';

const isRegular = (e: Enemy) => !ENEMIES[e.kind].heavy;

export function spawnEnemy(
  w: World, kind: EnemyKind, x: number, y: number, hp: number,
  opts: { loot?: boolean; owner?: string | null } = {},
): Enemy {
  const enemy: Enemy = {
    id: w.nextId++, kind, x, y, hp, maxHp: hp, age: 0, facing: 0,
    loot: opts.loot ?? true, owner: opts.owner ?? null, hit: false, spawnTimer: MINIBOSS.hiveInterval,
  };
  w.enemies.push(enemy);
  return enemy;
}

/** Applies damage coming from (fromX, fromY). Returns false if it was blocked. */
export function damageEnemy(w: World, e: Enemy, amount: number, fromX: number, fromY: number): boolean {
  if (e.hp <= 0) return false;
  if (e.kind === 'shielded') {
    const inFront = (fromX - e.x) * Math.cos(e.facing) + (fromY - e.y) * Math.sin(e.facing) >= 0;
    if (inFront) return false;
  }
  e.hp -= amount;
  e.hit = true;
  if (e.hp <= 0) dropLoot(w, e);
  return true;
}

function dropLoot(w: World, e: Enemy): void {
  if (e.kind === 'shielded' || e.kind === 'hive') {
    w.packs.push({ x: e.x, y: e.y, kind: 'large' });
    return;
  }
  const xp = ENEMIES[e.kind].xp;
  if (!e.loot || xp === 0) return;
  if (w.gems.length < SPAWN.maxGems) w.gems.push({ x: e.x, y: e.y, xp });
  else w.gems[Math.floor(w.rng() * w.gems.length)]!.xp += xp;
  if (w.rng() < PACKS.dropChance) w.packs.push({ x: e.x, y: e.y, kind: 'small' });
}

export function waveAt(clock: number) {
  return WAVES[Math.min(WAVES.length - 1, Math.floor(clock / 60))]!;
}

function pickKind(mix: Partial<Record<WaveKind, number>>, rng: () => number): WaveKind {
  const entries = Object.entries(mix) as [WaveKind, number][];
  let roll = rng() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [kind, weight] of entries) {
    roll -= weight;
    if (roll < 0) return kind;
  }
  return entries[0]![0];
}

/** A point just outside the player's screen, inside the map. */
function ringPoint(w: World, p: Player): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = w.rng() * Math.PI * 2;
    const r = SPAWN.ringMin + w.rng() * (SPAWN.ringMax - SPAWN.ringMin);
    x = p.x + Math.cos(angle) * r;
    y = p.y + Math.sin(angle) * r;
    if (w.insideBounds(x, y)) break;
  }
  return w.clampToBounds(x, y);
}

const totalCap = (w: World) => Math.min(SPAWN.capTotal, SPAWN.capPerPlayer * w.living().length);

export function stepSpawns(w: World, dt: number): void {
  const regular = w.enemies.filter(isRegular);
  const wave = waveAt(w.clock);
  const cap = totalCap(w);
  let total = regular.length;

  for (const p of w.living()) {
    const due = (w.spawnDebt.get(p.id) ?? 0) + (wave.perMinute / 60) * dt;
    let whole = Math.floor(due + 1e-9);
    w.spawnDebt.set(p.id, due - whole);
    let owned = regular.reduce((n, e) => n + (e.owner === p.id ? 1 : 0), 0);
    for (; whole > 0 && owned < SPAWN.capPerPlayer && total < cap; whole--, owned++, total++) {
      const kind = pickKind(wave.mix, w.rng);
      const at = ringPoint(w, p);
      spawnEnemy(w, kind, at.x, at.y, ENEMIES[kind].hp * wave.hp, { owner: p.id });
    }
  }

  const next = MINIBOSS_WAVES[w.minibossIndex];
  if (!next || w.clock < next.at) return;
  w.minibossIndex++;
  const targets = w.living();
  const count = w.players.size >= MINIBOSS.bigTeamSize ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const [target] = targets.splice(Math.floor(w.rng() * targets.length), 1);
    if (!target) break;
    const at = ringPoint(w, target);
    spawnEnemy(w, next.kind, at.x, at.y, next.hp);
  }
}

/** Enemies left far behind would eat the spawn cap forever, so they rejoin near a player. */
function relocateStraggler(w: World, e: Enemy, nearest: Player, distance: number): void {
  if (distance <= SPAWN.relocateBeyond) return;
  const at = ringPoint(w, nearest);
  e.x = at.x;
  e.y = at.y;
}

function turnToward(current: number, target: number, maxStep: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + Math.max(-maxStep, Math.min(maxStep, diff));
}

export function stepEnemies(w: World, dt: number): void {
  const hives: Enemy[] = [];
  for (const e of w.enemies) {
    e.age += dt;
    if (e.kind === 'boss') continue;
    const target = w.nearestStanding(e.x, e.y);
    if (!target) continue;
    const dx = target.x - e.x;
    const dy = target.y - e.y;
    const distance = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const speed = ENEMIES[e.kind].speed;

    e.facing = e.kind === 'shielded' ? turnToward(e.facing, angle, MINIBOSS.shieldTurnRate * dt) : angle;
    if (distance > 0.1) {
      const step = Math.min(speed * dt, distance);
      e.x += (dx / distance) * step;
      e.y += (dy / distance) * step;
      if (e.kind === 'weaver') {
        const side = Math.cos(e.age * WEAVER.frequency) * WEAVER.sideSpeed * dt;
        e.x += (-dy / distance) * side;
        e.y += (dx / distance) * side;
      }
    }
    if (e.kind === 'hive') hives.push(e);
    if (isRegular(e)) relocateStraggler(w, e, target, distance);
  }
  for (const hive of hives) stepHive(w, hive, dt);
  separate(w);
}

function stepHive(w: World, hive: Enemy, dt: number): void {
  hive.spawnTimer -= dt;
  if (hive.spawnTimer > 1e-9) return;
  hive.spawnTimer += MINIBOSS.hiveInterval;
  const room = totalCap(w) - w.enemies.filter(isRegular).length;
  for (let i = 0; i < Math.min(MINIBOSS.hiveCount, room); i++) {
    const angle = w.rng() * Math.PI * 2;
    const r = ENEMIES.hive.radius + 0.5;
    const hp = ENEMIES.walker.hp * waveAt(w.clock).hp;
    spawnEnemy(w, 'walker', hive.x + Math.cos(angle) * r, hive.y + Math.sin(angle) * r, hp, { loot: false });
  }
}

/** Pushes overlapping enemies apart so that a crowd does not collapse into one point. */
function separate(w: World): void {
  const list = w.enemies;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    const ca = ENEMIES[a.kind];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const cb = ENEMIES[b.kind];
      const min = ca.radius + cb.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || (ca.heavy && cb.heavy)) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-6 ? dx / d : Math.cos(a.id);
      const ny = d > 1e-6 ? dy / d : Math.sin(a.id);
      const push = (min - d) * 0.5;
      const shareA = ca.heavy ? 0 : cb.heavy ? 1 : 0.5;
      a.x -= nx * push * shareA;
      a.y -= ny * push * shareA;
      b.x += nx * push * (1 - shareA);
      b.y += ny * push * (1 - shareA);
    }
  }
  for (const e of list) Object.assign(e, w.clampToBounds(e.x, e.y));
}
