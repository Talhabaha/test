import {
  BOSS, CHARACTERS, CRITS_SHOWN, ELITE, ENEMIES, ENEMY_HP_GROWTH, GOLD, HIT_FLASH_PAUSE, HIT_FLASH_SECONDS, ITEMS, KNOCKBACK, MINIBOSS, MINIBOSS_WAVES, PACKS, POISON, POWER_DROP_CHANCE, RUN, SHARKS, SPAWN, WAVES, WAVE_SECONDS, WEAVER, WET,
  type EnemyKind, type Wave, type WaveKind,
} from '../../shared/config.ts';
import { addCoin, addGem, dropChest } from './pickups.ts';
import { randomPower } from './powers.ts';
import { xpNeeded } from './progression.ts';
import type { Enemy, Player } from './types.ts';
import type { World } from './world.ts';

const isRegular = (e: Enemy) => !ENEMIES[e.kind].heavy;

export function spawnEnemy(
  w: World, kind: EnemyKind, x: number, y: number, hp: number,
  opts: { loot?: boolean; owner?: string | null; elite?: boolean } = {},
): Enemy {
  const enemy: Enemy = {
    id: w.nextId++, kind, elite: opts.elite ?? false, x, y, hp, maxHp: hp, age: 0, facing: 0,
    loot: opts.loot ?? true, owner: opts.owner ?? null, hit: -HIT_FLASH_PAUSE, steady: 0, spawnTimer: MINIBOSS.hiveInterval,
    frozen: 0, net: null, wet: 0, slide: 0, damagedBy: new Set(),
  };
  w.enemies.push(enemy);
  return enemy;
}

/** Applies damage coming from (fromX, fromY) and throws the enemy back by push u; quiet damage neither flashes nor doubles. Returns false if it was blocked. */
export function damageEnemy(w: World, e: Enemy, amount: number, fromX: number, fromY: number, by: string, push = 0, quiet = false): boolean {
  if (e.hp <= 0) return false;
  if (e.kind === 'shielded') {
    const inFront = (fromX - e.x) * Math.cos(e.facing) + (fromY - e.y) * Math.sin(e.facing) >= 0;
    if (inFront) return false;
  }
  const boss = e.kind === 'boss' ? w.boss : null;
  if (boss?.safe) return false;
  const crit = quiet ? 0 : (w.players.get(by)?.items.crit ?? 0) * ITEMS.crit.step;
  if (crit > 0 && w.rng() < crit) {
    amount *= 2;
    // Areas do not push and hit whole crowds, so only thrown and swung weapons show it.
    if (push > 0 && w.effects.filter((fx) => fx.kind === 'crit' && fx.by === by).length < CRITS_SHOWN) w.effects.push({ kind: 'crit', x: e.x, y: e.y, by });
  }
  e.hp -= amount;
  if (boss && !boss.water && e.hp <= e.maxHp * BOSS.water.at) {
    e.hp = e.maxHp * BOSS.water.at;
    boss.safe = true;
  }
  if (!quiet && e.hit <= 1e-9 - HIT_FLASH_PAUSE) e.hit = HIT_FLASH_SECONDS;
  const angle = Math.atan2(e.y - fromY, e.x - fromX);
  if (ENEMIES[e.kind].heavy) e.damagedBy.add(by);
  if (e.hp <= 0) {
    w.kills++;
    w.effects.push({ kind: 'kill', x: e.x, y: e.y, enemy: e.kind, elite: e.elite, angle });
    dropLoot(w, e);
  } else if (push > 0 && e.steady <= 1e-9 && e.kind !== 'boss' && e.frozen <= 1e-9 && !e.net) {
    const share = e.kind === 'tank' ? KNOCKBACK.tank : ENEMIES[e.kind].heavy ? KNOCKBACK.miniboss : 1;
    e.push = { x: Math.cos(angle), y: Math.sin(angle), left: Math.min(KNOCKBACK.max, push) * share };
    e.steady = KNOCKBACK.pause;
  }
  return true;
}

export function poison(e: Enemy, damage: number, by: string): void {
  const stronger = e.poison && e.poison.damage > damage ? e.poison : { damage, by };
  e.poison = { left: POISON.seconds, next: e.poison?.next ?? POISON.tick, damage: stronger.damage, by: stronger.by };
}

export function stepPoison(w: World, dt: number): void {
  for (const e of w.enemies) {
    const p = e.poison;
    if (!p) continue;
    p.left -= dt;
    p.next -= dt;
    if (p.next <= 1e-9) {
      p.next += POISON.tick;
      // It is already inside, so it counts as coming from behind a shield.
      damageEnemy(w, e, p.damage, e.x - Math.cos(e.facing), e.y - Math.sin(e.facing), p.by, 0, true);
    }
    if (p.left <= 1e-9) e.poison = undefined;
  }
}

export function dropLoot(w: World, e: Enemy, powers = true): void {
  if (ENEMIES[e.kind].heavy && e.kind !== 'boss') {
    addGem(w, e.x, e.y, Math.round(xpNeeded(w) * MINIBOSS.xpShare), 'miniboss');
    w.chests.push({ x: e.x, y: e.y, eligible: e.damagedBy });
    return;
  }
  const xp = ENEMIES[e.kind].xp;
  if (!e.loot || xp === 0) return;
  const catcher = e.net ? w.players.get(e.net) : undefined;
  addGem(w, e.x, e.y, xp * (e.elite ? ELITE.xp : 1), e.elite ? 'elite' : 'normal');
  addCoin(w, e.x, e.y, GOLD.perEnemy * (e.elite ? ELITE.gold : 1));
  dropChest(w, e.x, e.y);
  const packChance = (e.elite ? ELITE.packChance : PACKS.dropChance) + (catcher ? CHARACTERS[catcher.character].netPack : 0);
  if (w.rng() < packChance) w.packs.push({ x: e.x, y: e.y, kind: 'small' });
  if (powers && w.rng() < POWER_DROP_CHANCE) w.powers.push({ x: e.x, y: e.y, kind: randomPower(w.rng) });
}

export function waveAt(clock: number): Wave {
  return WAVES[Math.min(WAVES.length - 1, Math.floor((clock + 1e-6) / WAVE_SECONDS))]!;
}

export function enemyHpScale(clock: number): number {
  const { start, end } = ENEMY_HP_GROWTH;
  return start + (end - start) * Math.min(1, clock / RUN.bossAt);
}

const teamShare = (players: number) => SPAWN.teamShare[Math.min(SPAWN.teamShare.length, Math.max(1, players)) - 1]!;

/** How many enemies the wave keeps alive around each living player. */
export function waveQuota(w: World, wave: Wave): number {
  return Math.round(wave.minimum * teamShare(w.living().length));
}

const capPerPlayer = (w: World) => Math.round(SPAWN.capPerPlayer * teamShare(w.living().length));

export function enemyCap(w: World): number {
  return Math.min(SPAWN.capTotal, capPerPlayer(w) * w.living().length);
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

/** A point just outside the player's screen, inside the map; on the side they are walking to if ahead is set. */
function ringPoint(w: World, p: Player, ahead = false): { x: number; y: number } {
  const moving = ahead && (p.inputX !== 0 || p.inputY !== 0);
  let x = 0;
  let y = 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    // Near a map edge there may be no room ahead, so later attempts look all around.
    const angle = moving && attempt < 8 ? p.facing + (w.rng() - 0.5) * Math.PI : w.rng() * Math.PI * 2;
    const r = SPAWN.ringMin + w.rng() * (SPAWN.ringMax - SPAWN.ringMin);
    x = p.x + Math.cos(angle) * r;
    y = p.y + Math.sin(angle) * r;
    if (w.insideBounds(x, y)) break;
  }
  return w.clampToBounds(x, y);
}

/**
 * The original's rule, per player: at every check, refill to the wave's minimum if below it,
 * otherwise add one of each type in the wave.
 */
export function stepSpawns(w: World, dt: number): void {
  const wave = waveAt(w.clock);
  const waveIndex = WAVES.indexOf(wave);
  const cap = enemyCap(w);
  const owned = new Map<string, number>();
  let total = 0;
  for (const e of w.enemies) {
    if (!isRegular(e)) continue;
    total++;
    if (e.owner) owned.set(e.owner, (owned.get(e.owner) ?? 0) + 1);
  }

  const spawn = (p: Player, kind: WaveKind) => {
    if (total >= cap) return;
    const at = ringPoint(w, p);
    const elite = w.clock >= ELITE.from && w.rng() < ELITE.chance;
    spawnEnemy(w, kind, at.x, at.y, ENEMIES[kind].hp * enemyHpScale(w.clock) * (elite ? ELITE.hp : 1), { owner: p.id, elite });
    total++;
  };

  w.spawnTimer -= dt;
  if (w.spawnTimer <= 1e-9) {
    w.spawnTimer = wave.interval;
    const quota = waveQuota(w, wave);
    const refill = Math.ceil(quota * SPAWN.refillShare);
    for (const p of w.living()) {
      const alive = owned.get(p.id) ?? 0;
      if (alive < quota) {
        for (let i = Math.min(refill, quota - alive); i > 0; i--) spawn(p, pickKind(wave.mix, w.rng));
      } else if (alive < Math.min(capPerPlayer(w), quota * SPAWN.overflow)) {
        for (const kind of Object.keys(wave.mix) as WaveKind[]) spawn(p, kind);
      }
    }
  }

  if (waveIndex !== w.waveIndex) {
    w.waveIndex = waveIndex;
    w.swarmTries = wave.swarm?.tries ?? 0;
    w.swarmTimer = 1;
  }
  w.swarmTimer -= dt;
  if (w.swarmTries > 0 && w.swarmTimer <= 1e-9) {
    w.swarmTries--;
    w.swarmTimer = (WAVE_SECONDS - 2) / wave.swarm!.tries;
    for (const p of w.living()) {
      if (w.rng() < wave.swarm!.chance && total + SPAWN.swarmSize <= cap) {
        spawnSwarm(w, p);
        total += SPAWN.swarmSize;
      }
    }
  }

  const next = MINIBOSS_WAVES[w.minibossIndex];
  if (next && w.clock >= next.at) {
    w.minibossIndex++;
    spawnBig(w, next.kind, next.hp);
  }
  if (sharksDue(w.clock) > w.sharksSent) {
    const { from, every, until, hp } = SHARKS;
    const part = (w.sharksSent * every) / (until - from);
    w.sharksSent++;
    spawnBig(w, 'elite', Math.round(hp.start + (hp.end - hp.start) * part));
  }
}

/** Chest sharks that should have come by then. */
export function sharksDue(clock: number): number {
  const { from, every, until } = SHARKS;
  return clock < from ? 0 : Math.floor((Math.min(clock, until) - from + 1e-6) / every) + 1;
}

/** One miniboss near a random player, two for big teams. */
function spawnBig(w: World, kind: EnemyKind, hp: number): void {
  const targets = w.living();
  const count = w.players.size >= MINIBOSS.bigTeamSize ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const [target] = targets.splice(Math.floor(w.rng() * targets.length), 1);
    if (!target) break;
    const at = ringPoint(w, target);
    spawnEnemy(w, kind, at.x, at.y, hp);
  }
}

/** A tight group that rushes across the player's position and never turns. */
export function spawnSwarm(w: World, p: Player): void {
  const from = ringPoint(w, p);
  const heading = Math.atan2(p.y - from.y, p.x - from.x);
  for (let i = 0; i < SPAWN.swarmSize; i++) {
    const at = w.clampToBounds(from.x + (w.rng() - 0.5) * 4, from.y + (w.rng() - 0.5) * 4);
    spawnEnemy(w, 'swarm', at.x, at.y, ENEMIES.swarm.hp * enemyHpScale(w.clock)).facing = heading;
  }
}

/** Enemies left far behind would eat the spawn cap forever, so they reappear in the player's path. */
function relocateStraggler(w: World, e: Enemy, nearest: Player, distance: number): void {
  if (distance <= SPAWN.relocateBeyond) return;
  const at = ringPoint(w, nearest, true);
  e.x = at.x;
  e.y = at.y;
}

/** Enemies have no path finding: one that walks into a house follows the wall until its way is free. */
function walkAround(w: World, e: Enemy, dirX: number, dirY: number, step: number): void {
  const wall = w.wallAt(e.x, e.y, ENEMIES[e.kind].radius);
  if (!wall) {
    e.slide = 0;
    return;
  }
  e.x = wall.x;
  e.y = wall.y;
  if (dirX * wall.nx + dirY * wall.ny > -0.2) return; // already walking past it
  const along = -dirX * wall.ny + dirY * wall.nx;
  // The side is kept while touching, otherwise an enemy right behind the house would turn back and forth.
  if (e.slide === 0) e.slide = Math.abs(along) > 0.3 ? Math.sign(along) : e.id % 2 === 0 ? 1 : -1;
  e.x -= wall.ny * e.slide * step;
  e.y += wall.nx * e.slide * step;
}

function turnToward(current: number, target: number, maxStep: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + Math.max(-maxStep, Math.min(maxStep, diff));
}

export function stepEnemies(w: World, dt: number): void {
  const hives: Enemy[] = [];
  for (const e of w.enemies) {
    if (e.kind === 'boss') continue;
    if (e.frozen > 1e-9) {
      e.frozen -= dt;
      continue;
    }
    if (e.net) continue;
    e.age += dt;
    e.steady = Math.max(0, e.steady - dt);
    const pace = e.wet > 1e-9 ? dt * WET.speed : dt;
    e.wet = Math.max(0, e.wet - dt);
    if (e.push) {
      // Fast at first, then slowing down; it does not walk meanwhile.
      const step = e.push.left > 0.08 ? e.push.left * 0.5 : e.push.left;
      e.x += e.push.x * step;
      e.y += e.push.y * step;
      e.push.left -= step;
      if (e.push.left <= 1e-9) e.push = undefined;
      continue;
    }
    if (e.kind === 'swarm') {
      e.x += Math.cos(e.facing) * ENEMIES.swarm.speed * pace;
      e.y += Math.sin(e.facing) * ENEMIES.swarm.speed * pace;
      continue;
    }
    const target = w.nearestStanding(e.x, e.y);
    if (!target) continue;
    const dx = target.x - e.x;
    const dy = target.y - e.y;
    const distance = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const speed = ENEMIES[e.kind].speed;

    e.facing = e.kind === 'shielded' ? turnToward(e.facing, angle, MINIBOSS.shieldTurnRate * dt) : angle;
    if (e.kind === 'octopus') {
      const way = stepOctopus(w, e, target, distance, dt);
      e.x += (dx / (distance || 1)) * way * speed * pace;
      e.y += (dy / (distance || 1)) * way * speed * pace;
      walkAround(w, e, (dx / (distance || 1)) * way, (dy / (distance || 1)) * way, Math.abs(way) * speed * pace);
      continue;
    }
    if (distance > 0.1) {
      const step = Math.min(speed * pace, distance);
      e.x += (dx / distance) * step;
      e.y += (dy / distance) * step;
      if (e.kind === 'weaver') {
        const side = Math.cos(e.age * WEAVER.frequency) * WEAVER.sideSpeed * pace;
        e.x += (-dy / distance) * side;
        e.y += (dx / distance) * side;
      }
    }
    walkAround(w, e, dx / (distance || 1), dy / (distance || 1), speed * pace);
    if (e.kind === 'hive') hives.push(e);
    if (isRegular(e)) relocateStraggler(w, e, target, distance);
  }
  w.enemies = w.enemies.filter((e) => e.kind !== 'swarm' || (e.age < SPAWN.swarmLife && w.insideBounds(e.x, e.y)));
  for (const hive of hives) stepHive(w, hive, dt);
  separate(w);
}

/** Throws ink now and then; returns whether it walks to its target (1), away from it (-1) or stands (0). */
function stepOctopus(w: World, e: Enemy, target: Player, distance: number, dt: number): number {
  const { near, far } = MINIBOSS.keepDistance;
  const { every, windup, flight, balls, spread, radius, damage, seconds } = MINIBOSS.ink;
  e.spawnTimer -= dt;
  if (distance > far + 4) e.spawnTimer = Math.max(e.spawnTimer, windup); // too far to throw
  if (e.spawnTimer <= 1e-9) {
    e.spawnTimer += every;
    for (let i = 0; i < balls; i++) {
      // The first on the target, the others around it, so that running straight on is not always safe.
      const angle = w.rng() * Math.PI * 2;
      const r = i === 0 ? 0 : radius + w.rng() * (spread - radius);
      const at = w.clampToBounds(target.x + Math.cos(angle) * r, target.y + Math.sin(angle) * r);
      w.thrown.push({
        fromX: e.x, fromY: e.y, time: 0, flight,
        zone: { id: w.nextId++, kind: 'ink', x: at.x, y: at.y, radius, life: seconds, tick: 0, every: 1, damage, owner: '' },
      });
    }
  }
  if (e.spawnTimer < windup) return 0;
  return distance > far ? 1 : distance < near ? -1 : 0;
}

function stepHive(w: World, hive: Enemy, dt: number): void {
  hive.spawnTimer -= dt;
  if (hive.spawnTimer > 1e-9) return;
  hive.spawnTimer += MINIBOSS.hiveInterval;
  const room = enemyCap(w) - w.enemies.filter(isRegular).length;
  for (let i = 0; i < Math.min(MINIBOSS.hiveCount, room); i++) {
    const angle = w.rng() * Math.PI * 2;
    const r = ENEMIES.hive.radius + 0.5;
    const hp = ENEMIES.walker.hp * enemyHpScale(w.clock);
    spawnEnemy(w, 'walker', hive.x + Math.cos(angle) * r, hive.y + Math.sin(angle) * r, hp, { loot: false });
  }
}

/** Pushes overlapping enemies apart so that a crowd does not collapse into one point. */
function separate(w: World): void {
  w.grid.rebuild(w.enemies);
  for (const a of w.enemies) {
    const ca = ENEMIES[a.kind];
    for (const b of w.grid.within(a, ca.radius)) {
      if (b.id <= a.id) continue;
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
  for (const e of w.enemies) {
    if (w.boss?.safe && e === w.boss.enemy) continue; // may be in the water
    const wall = e.kind === 'swarm' || e.kind === 'boss' ? null : w.wallAt(e.x, e.y, ENEMIES[e.kind].radius); // swarms fly over
    Object.assign(e, w.clampToBounds(wall?.x ?? e.x, wall?.y ?? e.y));
  }
}
