import {
  ENEMIES, PLAYER, POISON, WEAPONS, WET, WEAPON_DAMAGE_PER_LEVEL, type WeaponId,
} from '../../shared/config.ts';
import { stepBirds } from './birds.ts';
import { damageEnemy, poison } from './enemies.ts';
import { statsOf, type Stats } from './items.ts';
import type { Enemy, OwnedWeapon, Player, Shot, Thrown, Zone } from './types.ts';
import type { World } from './world.ts';

const EPS = 1e-9;
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const gap = (from: { x: number; y: number }, e: Enemy) => distance(from, e) - ENEMIES[e.kind].radius;

function nearest(from: { x: number; y: number }, enemies: Enemy[]): Enemy | undefined {
  let best: Enemy | undefined;
  let bestGap = Infinity;
  for (const e of enemies) {
    const g = gap(from, e);
    if (g < bestGap) [best, bestGap] = [e, g];
  }
  return best;
}

/** Everything of a player that attacks, including the aura inside the golden rings. */
export const activeWeapons = (p: Player): OwnedWeapon[] => p.weapons.flatMap((o) => (o.keeps ? [o.keeps, o] : [o]));

export function stepWeapons(w: World, dt: number): void {
  for (const p of w.standing()) {
    const stats = statsOf(p);
    for (const owned of activeWeapons(p)) {
      if (owned.id === 'orbit' || owned.id === 'goldrings') {
        stepOrbit(w, p, owned, stats, dt);
        continue;
      }
      if (owned.id === 'pelican' || owned.id === 'stork') {
        stepBirds(w, p, owned, stats, damageOf(owned, stats), dt);
        continue;
      }
      owned.timer = Math.max(0, owned.timer - dt);
      // Without a target the weapon stays loaded.
      if (owned.timer > EPS || !fire(w, p, owned, stats)) continue;
      owned.timer += WEAPONS[owned.id].interval * stats.cooldown;
    }
  }
}

/** What weapon level and items multiply damage by. */
const strengthOf = (owned: OwnedWeapon, stats: Stats) => (1 + WEAPON_DAMAGE_PER_LEVEL * (owned.level - 1)) * stats.damage;

const damageOf = (owned: OwnedWeapon, stats: Stats) => WEAPONS[owned.id].damage * strengthOf(owned, stats);

const byDistance = (from: { x: number; y: number }, enemies: Enemy[]) => [...enemies].sort((a, b) => gap(from, a) - gap(from, b));

function fire(w: World, p: Player, owned: OwnedWeapon, stats: Stats): boolean {
  const damage = damageOf(owned, stats);
  const count = 1 + stats.amount;
  switch (owned.id as Exclude<WeaponId, 'orbit' | 'goldrings' | 'pelican' | 'stork'>) {
    case 'spark': {
      const c = WEAPONS.spark;
      const targets = byDistance(p, w.grid.within(p, c.range));
      if (targets.length === 0) return false;
      const speed = c.speed * stats.shotSpeed;
      for (let i = 0; i < count; i++) {
        // With fewer enemies than shots, the extra ones follow the same targets slightly spread.
        const target = targets[i % targets.length]!;
        const angle = Math.atan2(target.y - p.y, target.x - p.x) + Math.floor(i / targets.length) * 0.06;
        w.shots.push({
          id: w.nextId++, hostile: false, x: p.x, y: p.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          radius: c.radius, life: c.life, damage, push: c.push, owner: p.id, look: 'spark',
        });
      }
      return true;
    }
    case 'oil': {
      const c = WEAPONS.oil;
      const targets = byDistance(p, w.grid.within(p, c.range));
      if (targets.length === 0) return false;
      const radius = c.radius * stats.area;
      const placed: { x: number; y: number }[] = [];
      for (const target of targets) {
        if (placed.length === count) break;
        if (placed.some((o) => distance(o, target) < radius)) continue; // extra puddles cover new ground
        placed.push(target);
        throwAt(w, p, target, c.flight, { kind: 'oil', radius, life: c.duration * stats.duration, tick: c.tick, damage });
      }
      return true;
    }
    case 'net': {
      const c = WEAPONS.net;
      const radius = c.radius * stats.area;
      const near = w.grid.within(p, c.range);
      let open = near.filter((e) => !e.net); // those already held can wait
      if (open.length === 0) open = near;
      let threw = false;
      for (let i = 0; i < count; i++) {
        const target = densest(w, open, c.radius);
        if (!target) break;
        open = open.filter((e) => distance(e, target) > radius * 1.5);
        throwAt(w, p, target, c.flight, { kind: 'net', radius, life: c.duration * stats.duration, tick: c.tick, damage });
        threw = true;
      }
      return threw;
    }
    case 'inferno': {
      const c = WEAPONS.inferno;
      const radius = c.radius * stats.area;
      let candidates = w.grid.within(p, c.range);
      let threw = false;
      for (let i = 0; i < count; i++) {
        const target = densest(w, candidates, c.radius);
        if (!target) break;
        candidates = candidates.filter((e) => distance(e, target) > radius * 1.5); // extra barrels need a group of their own
        // One fire goes out as the next one lands, so a sooner throw burns faster instead of overlapping; only the lantern makes them overlap.
        throwAt(w, p, target, c.flight, { kind: 'inferno', radius, life: c.duration * stats.cooldown * stats.duration, tick: c.tick * stats.cooldown, damage });
        threw = true;
      }
      return threw;
    }
    case 'lightning': {
      const targets = w.grid.within(p, WEAPONS.lightning.range);
      if (targets.length === 0) return false;
      const fresh = [...targets];
      for (let i = 0; i < count; i++) {
        const pool = fresh.length > 0 ? fresh : targets;
        const [target] = pool.splice(Math.floor(w.rng() * pool.length), 1);
        if (!target) break;
        damageEnemy(w, target, damage, p.x, p.y, p.id, WEAPONS.lightning.push);
        w.effects.push({ kind: 'bolt', x: target.x, y: target.y });
      }
      return true;
    }
    case 'knife': {
      const c = WEAPONS.knife;
      const target = nearest(p, w.grid.within(p, c.range));
      if (!target) return false;
      const speed = c.speed * stats.shotSpeed;
      const aim = Math.atan2(target.y - p.y, target.x - p.x);
      const [dx, dy] = [Math.cos(aim), Math.sin(aim)];
      for (let i = 0; i < count; i++) {
        const side = (i - (count - 1) / 2) * 0.4; // several fly next to each other
        w.shots.push({
          id: w.nextId++, hostile: false, x: p.x - dy * side, y: p.y + dx * side, vx: dx * speed, vy: dy * speed,
          radius: c.radius, life: c.life, damage, push: c.push, poison: POISON.damage * strengthOf(owned, stats), owner: p.id, look: 'knife',
        });
      }
      return true;
    }
    case 'aura': {
      const targets = w.grid.within(p, WEAPONS.aura.radius * stats.area);
      for (const e of targets) damageEnemy(w, e, damage, p.x, p.y, p.id);
      return targets.length > 0;
    }
    case 'axe': {
      const c = WEAPONS.axe;
      const targets = byDistance(p, w.grid.within(p, c.range));
      if (targets.length === 0) return false;
      // Faster axes follow the same curve in less time.
      const speed = c.speed * stats.shotSpeed;
      const gravity = c.gravity * stats.shotSpeed ** 2;
      const maxSide = c.maxSideSpeed * stats.shotSpeed;
      for (let i = 0; i < count; i++) {
        const target = targets[i % targets.length]!;
        // Sideways speed that brings the falling axe down on the target; above the curve, its top.
        const root = speed ** 2 + 2 * gravity * (target.y - p.y);
        const time = (speed + Math.sqrt(Math.max(0, root))) / gravity;
        const dx = target.x - p.x + Math.floor(i / targets.length) * 0.4;
        w.shots.push({
          id: w.nextId++, hostile: false, x: p.x, y: p.y, vx: Math.max(-maxSide, Math.min(maxSide, dx / time)), vy: -speed,
          radius: c.radius * stats.area, life: c.life / stats.shotSpeed, damage, push: c.push, owner: p.id, look: 'axe', gravity, pierced: new Set(),
        });
      }
      return true;
    }
    case 'kurcer': {
      const c = WEAPONS.kurcer;
      const target = nearest(p, w.grid.within(p, c.range));
      if (!target) return false;
      const aim = Math.atan2(target.y - p.y, target.x - p.x);
      for (let i = 0; i < count; i++) {
        const angle = aim + (i / count) * Math.PI * 2;
        w.shots.push({
          id: w.nextId++, hostile: false, x: p.x, y: p.y, vx: 0, vy: 0, radius: c.radius * stats.area, life: (c.out + c.back) / stats.shotSpeed,
          damage, push: c.push, poison: POISON.damage * strengthOf(owned, stats), owner: p.id, look: 'kurcer', pierced: new Set(),
          boomerang: {
            time: 0, out: c.out / stats.shotSpeed, back: c.back / stats.shotSpeed, fromX: p.x, fromY: p.y,
            tipX: p.x + Math.cos(angle) * c.reach, tipY: p.y + Math.sin(angle) * c.reach, bend: c.curve, returning: false,
          },
        });
      }
      return true;
    }
    case 'chain':
      return sweeps(w, p, WEAPONS.chain, stats.area, damage, count) !== null;
    case 'stormwhip': {
      const c = WEAPONS.stormwhip;
      const hits = sweeps(w, p, c, stats.area, damage, 1);
      if (!hits) return false;
      const source = nearest(p, hits);
      if (!source) return true;
      const next = byDistance(source, w.grid.within(source, c.jumpRange * stats.area).filter((e) => !hits.includes(e))).slice(0, c.jumps + c.jumpsPerAmount * stats.amount);
      for (const e of next) {
        damageEnemy(w, e, damage * c.jumpDamage, source.x, source.y, p.id, c.push);
        w.effects.push({ kind: 'jump', x: source.x, y: source.y, toX: e.x, toY: e.y });
      }
      return true;
    }
  }
}

/**
 * Swings at everything in the arc the player faces and wets it; extra swings alternate behind and in front.
 * Null when no enemy is near enough to swing at.
 */
function sweeps(w: World, p: Player, c: typeof WEAPONS.chain | typeof WEAPONS.stormwhip, area: number, damage: number, count: number): Enemy[] | null {
  const range = c.range * area;
  const near = w.grid.within(p, range);
  if (near.length === 0) return null;
  const all: Enemy[] = [];
  for (let i = 0; i < count; i++) {
    const facing = p.facing + (i % 2) * Math.PI;
    const hits = near.filter((e) => {
      const angle = Math.atan2(e.y - p.y, e.x - p.x) - facing;
      const off = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
      return off <= c.arc / 2 || distance(p, e) < PLAYER.radius;
    });
    for (const e of hits) if (damageEnemy(w, e, damage, p.x, p.y, p.id, c.push) && e.kind !== 'boss') e.wet = WET.seconds;
    all.push(...hits);
    w.effects.push({ kind: 'arc', x: p.x, y: p.y, angle: facing, radius: range, storm: c === WEAPONS.stormwhip });
  }
  return all;
}

/** Where the rings circling a player are now. */
export function orbiters(p: Player, owned: OwnedWeapon): { x: number; y: number; radius: number }[] {
  if ((owned.id !== 'orbit' && owned.id !== 'goldrings') || !owned.spin?.out) return [];
  const c = WEAPONS[owned.id];
  const { angle } = owned.spin;
  const count = c.count + statsOf(p).amount;
  return Array.from({ length: count }, (_, i) => {
    const a = angle + (i / count) * Math.PI * 2;
    return { x: p.x + Math.cos(a) * c.distance, y: p.y + Math.sin(a) * c.distance, radius: c.radius };
  });
}

/** Of the items only the projectile count and damage strengthen rings: speed, size and time out multiplied into far too much. */
function stepOrbit(w: World, p: Player, owned: OwnedWeapon, stats: Stats, dt: number): void {
  const c = WEAPONS[owned.id as 'orbit' | 'goldrings'];
  const spin = (owned.spin ??= { angle: 0, clock: 0, out: true, rehit: new Map() });
  if ('active' in c) spin.out = spin.clock % (c.active + c.pause) < c.active - EPS;
  spin.clock += dt;
  spin.angle = (spin.angle + (dt / c.turn) * Math.PI * 2) % (Math.PI * 2);
  if (spin.rehit.size > 500) for (const [key, at] of spin.rehit) if (at <= spin.clock) spin.rehit.delete(key);

  const damage = damageOf(owned, stats);
  orbiters(p, owned).forEach((body, i) => {
    for (const e of w.grid.within(body, body.radius)) {
      const key = `${e.id}:${i}`;
      if ((spin.rehit.get(key) ?? 0) > spin.clock + EPS) continue;
      // A shield is judged by the side the ring is on, so a blocked ring may still hit from behind.
      if (damageEnemy(w, e, damage, body.x, body.y, p.id, c.push)) spin.rehit.set(key, spin.clock + c.turn * 0.98);
    }
  });
}

/** Throws a bottle or barrel to where the enemy will have walked by then. */
function throwAt(w: World, p: Player, target: Enemy, flight: number, zone: Pick<Thrown['zone'], 'kind' | 'radius' | 'life' | 'tick' | 'damage'>): void {
  const d = distance(p, target);
  const lead = ENEMIES[target.kind].heavy || target.frozen > 0 ? 0 : Math.min(d * 0.5, ENEMIES[target.kind].speed * flight);
  const x = target.x + ((p.x - target.x) / (d || 1)) * lead;
  const y = target.y + ((p.y - target.y) / (d || 1)) * lead;
  w.thrown.push({ fromX: p.x, fromY: p.y, time: 0, flight, zone: { ...zone, id: w.nextId++, x, y, every: zone.tick, owner: p.id } });
}

export function stepThrown(w: World, dt: number): void {
  for (const t of w.thrown) {
    t.time += dt;
    if (t.time < t.flight - EPS) continue;
    if (t.zone.kind === 'oil' || t.zone.kind === 'net') t.zone.tick = 0; // these hurt as they land
    if (t.zone.kind === 'ink') {
      for (const p of w.standing()) if (distance(p, t.zone) <= t.zone.radius) w.hurtPlayer(p, t.zone.damage);
    }
    w.zones.push(t.zone);
    w.effects.push({ kind: 'land', x: t.zone.x, y: t.zone.y, radius: t.zone.radius, what: t.zone.kind });
  }
  w.thrown = w.thrown.filter((t) => t.time < t.flight - EPS);
}

export function densest(w: World, candidates: Enemy[], radius: number): Enemy | undefined {
  let best: Enemy | undefined;
  let bestScore = -1;
  for (const c of candidates) {
    let score = 0;
    for (const e of w.grid.within(c, radius)) score += ENEMIES[e.kind].heavy ? WEAPONS.inferno.heavyWeight : 1;
    if (score > bestScore) [best, bestScore] = [c, score];
  }
  return best;
}

/** Keeps the enemies under a net where they are; the stork's net shrinks and takes them along. */
function hold(w: World, z: Zone): void {
  const before = z.radius;
  if (z.start) {
    const gone = 1 - Math.max(0, z.life) / z.start.life;
    z.radius = z.start.radius * (1 - (1 - WEAPONS.stork.shrink) * gone);
  }
  const pull = z.radius / before;
  for (const e of w.grid.within(z, before)) {
    if (ENEMIES[e.kind].heavy) continue;
    e.net = z.owner;
    e.x = z.x + (e.x - z.x) * pull;
    e.y = z.y + (e.y - z.y) * pull;
  }
}

export function stepZones(w: World, dt: number): void {
  for (const e of w.enemies) e.net = null;
  for (const z of w.zones) {
    z.life -= dt;
    if (z.kind === 'net' || z.kind === 'stork') hold(w, z);
    z.tick -= dt;
    if (z.tick > EPS || z.kind === 'ink') continue;
    z.tick += z.every;
    for (const e of w.grid.within(z, z.radius)) damageEnemy(w, e, z.damage, z.x, z.y, z.owner);
  }
  w.zones = w.zones.filter((z) => z.life > EPS);
}

/** Moves it along its way; false if its owner cannot catch it any more. */
function flyBoomerang(w: World, s: Shot, b: NonNullable<Shot['boomerang']>, dt: number): boolean {
  const owner = w.players.get(s.owner);
  if (owner?.status !== 'up') return false;
  b.time += dt;
  const home = b.time > b.out + EPS;
  if (home && !b.returning) {
    b.returning = true;
    s.pierced!.clear(); // everyone can be hit once more on the way back
  }
  const part = Math.min(1, home ? (b.time - b.out) / b.back : b.time / b.out);
  // Slows down towards the far end and speeds up again on the way home.
  const far = home ? 1 - part ** 2 : 1 - (1 - part) ** 2;
  const [x0, y0] = home ? [owner.x, owner.y] : [b.fromX, b.fromY];
  const [dx, dy] = [b.tipX - x0, b.tipY - y0];
  const side = (Math.sin(far * Math.PI) * b.bend * (home ? -1 : 1)) / (Math.hypot(dx, dy) || 1);
  s.x = x0 + dx * far - dy * side;
  s.y = y0 + dy * far + dx * side;
  return true;
}

export function stepShots(w: World, dt: number): void {
  for (const s of w.shots) {
    const before = { x: s.x, y: s.y };
    s.life -= dt;
    if (s.boomerang) {
      if (!flyBoomerang(w, s, s.boomerang, dt)) {
        s.life = 0;
        continue;
      }
    } else {
      s.vy += (s.gravity ?? 0) * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    if (s.hostile) {
      const victim = w.standing().find((p) => distance(p, s) < PLAYER.radius + s.radius);
      if (victim) {
        w.hurtPlayer(victim, s.damage);
        s.life = 0;
      } else if (!w.insideBounds(s.x, s.y) && s.x * s.vx + s.y * s.vy > 0) s.life = 0; // those from the water are still on their way in
      continue;
    }
    // Damage comes from where the shot was, so a shield is judged by the side it hits.
    const strike = (e: Enemy) => {
      const through = damageEnemy(w, e, s.damage, before.x, before.y, s.owner, s.push);
      if (through && s.poison) poison(e, s.poison, s.owner);
      return through;
    };
    if (s.pierced) {
      for (const e of w.grid.within(s, s.radius)) {
        if (!s.pierced.has(e.id) && strike(e)) s.pierced.add(e.id);
      }
      continue;
    }
    const hit = nearest(s, w.grid.within(s, s.radius));
    if (!hit) continue;
    strike(hit);
    s.life = 0;
  }
  w.shots = w.shots.filter((s) => s.life > EPS);
}
