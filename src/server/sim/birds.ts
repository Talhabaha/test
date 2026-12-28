import { WEAPONS } from '../../shared/config.ts';
import { damageEnemy } from './enemies.ts';
import type { Stats } from './items.ts';
import type { Bird, Enemy, OwnedWeapon, Player } from './types.ts';
import { densest } from './weapons.ts';
import type { World } from './world.ts';

const EPS = 1e-9;
/** Where birds rest, as angles from the player: left, right, above. Never below, where a bird in the air would cover the player's face. */
const PERCHES = [-0.86 * Math.PI, -0.14 * Math.PI, -0.5 * Math.PI];

type Place = { x: number; y: number };

/**
 * Moves a player's pelicans or storks: out to an enemy together, down on it, and back beside the player.
 * Storks drop their net as they strike, and dive like pelicans while the next net is not due.
 */
export function stepBirds(w: World, p: Player, owned: OwnedWeapon, stats: Stats, damage: number, dt: number): void {
  const id = owned.id as 'pelican' | 'stork';
  const c = WEAPONS[id];
  const count = 1 + stats.amount;
  const birds = (owned.birds ??= []);
  const restPlace = (i: number): Place => {
    const a = PERCHES[i % PERCHES.length]! + Math.sin(w.clock * 1.3 + i * 2) * 0.2;
    return { x: p.x + Math.cos(a) * c.rest, y: p.y + Math.sin(a) * c.rest };
  };
  birds.length = Math.min(birds.length, count);
  while (birds.length < count) {
    const at = restPlace(birds.length);
    birds.push({ ...at, height: c.height, angle: p.facing, carrying: id === 'stork', state: 'rest', time: 0, from: at, to: at });
  }

  owned.timer = Math.max(0, owned.timer - dt);
  const { dive } = WEAPONS.stork;
  if (birds.every((b) => b.state === 'rest')) {
    if (owned.timer <= EPS) {
      if (send(w, p, birds, c, id === 'stork')) owned.timer += c.interval * stats.cooldown;
    } else if (id === 'stork' && owned.timer > (dive.out + dive.back) / stats.shotSpeed && send(w, p, birds, dive, false)) {
      for (const b of birds) Object.assign(b, { diving: true, carrying: false });
    }
  }

  birds.forEach((b, i) => {
    const trip = b.diving ? dive : c;
    const home = restPlace(i);
    if (b.state === 'rest') {
      Object.assign(b, home, { angle: p.facing });
      return;
    }
    if (b.state === 'back') b.to = home;
    else if (b.target && b.target.hp > 0) b.to = { x: b.target.x, y: b.target.y };
    b.time += dt;
    const part = Math.min(1, (b.time * stats.shotSpeed) / (b.state === 'out' ? trip.out : trip.back) + EPS);
    b.x = b.from.x + (b.to.x - b.from.x) * part;
    b.y = b.from.y + (b.to.y - b.from.y) * part;
    b.angle = Math.atan2(b.to.y - b.from.y, b.to.x - b.from.x);
    // With the net it stays high until just before the crowd.
    b.height = c.height * (b.state === 'back' ? part : 1 - part ** (b.carrying ? 4 : 1));
    if (part < 1) return;
    Object.assign(b, { time: 0, from: { x: b.x, y: b.y }, target: undefined });
    if (b.state === 'back') {
      b.state = 'rest';
      b.carrying = id === 'stork';
      b.diving = false;
      return;
    }
    b.state = 'back';
    b.carrying = false;
    if (id === 'pelican') peck(w, p, b, stats, damage, WEAPONS.pelican);
    else {
      peck(w, p, b, stats, (damage / c.damage) * dive.damage, dive);
      if (!b.diving) dropNet(w, p, b, stats, damage);
    }
  });
}

/** Gives every bird a target of its own. Divers too many for the enemies follow the nearest; with nets they stay, as two on one crowd are wasted. */
function send(w: World, p: Player, birds: Bird[], { range, radius }: { range: number; radius: number }, nets: boolean): boolean {
  const near = w.grid.within(p, range);
  let open = near;
  if (near.length === 0) return false;
  for (const b of birds) {
    if (open.length === 0 && !nets) open = near;
    const target: Enemy | undefined = nets
      ? densest(w, open, radius)
      : open.reduce<Enemy | undefined>((best, e) => (!best || Math.hypot(e.x - p.x, e.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? e : best), undefined);
    if (!target) break;
    open = open.filter((e) => e !== target && Math.hypot(e.x - target.x, e.y - target.y) > radius * 1.5);
    Object.assign(b, { state: 'out', time: 0, from: { x: b.x, y: b.y }, to: { x: target.x, y: target.y }, target });
  }
  return true;
}

function peck(w: World, p: Player, b: Bird, stats: Stats, damage: number, c: { radius: number; push: number }): void {
  const radius = c.radius * stats.area;
  for (const e of w.grid.within(b, radius)) damageEnemy(w, e, damage, p.x, p.y, p.id, c.push);
  w.effects.push({ kind: 'land', x: b.x, y: b.y, radius, what: 'peck' });
}

function dropNet(w: World, p: Player, b: Bird, stats: Stats, damage: number): void {
  const c = WEAPONS.stork;
  const radius = c.radius * stats.area;
  const life = c.duration * stats.duration;
  w.zones.push({ id: w.nextId++, kind: 'stork', x: b.x, y: b.y, radius, life, tick: 0, every: c.tick, damage, owner: p.id, start: { radius, life } });
  w.effects.push({ kind: 'land', x: b.x, y: b.y, radius, what: 'net' });
}
