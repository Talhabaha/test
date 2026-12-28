/**
 * Plays whole runs with bots, without a network, and prints balance and server cost.
 * npm run simulate -- --players=6 --runs=5 --spread=40 --immortal
 */
import { dodge } from './dodge.ts';
import { parseArgs } from 'node:util';
import { pack } from 'msgpackr';
import { BOSS, CHARACTER_IDS, DT, ENEMIES, EVOLVED_WEAPON_IDS, MAP_HALF_SIZE, TICK_RATE, PACKS } from '../src/shared/config.ts';
import type { Player } from '../src/server/sim/types.ts';
import { World } from '../src/server/sim/world.ts';
import { chestPrice } from '../src/server/sim/pickups.ts';
import { buildSnapshot } from '../src/server/snapshot.ts';

const { values } = parseArgs({
  options: {
    players: { type: 'string', default: '6' },
    runs: { type: 'string', default: '3' },
    spread: { type: 'string', default: '10' }, // distance of each bot's home from the centre
    immortal: { type: 'boolean', default: false }, // full enemy load for the whole run
  },
});
const playerCount = Number(values.players);
const spread = Number(values.spread);

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

/** Flees threats, collects gems and packs, helps the fallen, otherwise stays near its home. */
function steer(w: World, p: Player, home: { x: number; y: number }): void {
  let x = 0;
  let y = 0;
  const pull = (to: { x: number; y: number }, weight: number) => {
    const d = Math.hypot(to.x - p.x, to.y - p.y);
    if (d < 0.3) return;
    x += ((to.x - p.x) / d) * weight;
    y += ((to.y - p.y) / d) * weight;
  };
  const closest = <T extends { x: number; y: number }>(items: T[], range: number): T | undefined => {
    let best: T | undefined;
    let bestD = range;
    for (const item of items) {
      const d = Math.hypot(item.x - p.x, item.y - p.y);
      if (d < bestD) [best, bestD] = [item, d];
    }
    return best;
  };

  for (const e of w.enemies) {
    const gap = Math.hypot(e.x - p.x, e.y - p.y) - ENEMIES[e.kind].radius - 0.5;
    const care = e.kind === 'boss' ? 5 : e.kind === 'elite' ? 3.5 : 2.5;
    if (gap < care) pull(e, -4 / Math.max(0.2, gap));
  }
  for (const s of w.shots) {
    if (!s.hostile) continue;
    // Steps aside for a bullet that would come too close within the next second.
    const speed = Math.hypot(s.vx, s.vy);
    const [dx, dy] = [p.x - s.x, p.y - s.y];
    const ahead = (dx * s.vx + dy * s.vy) / speed;
    const aside = (dx * -s.vy + dy * s.vx) / speed;
    if (ahead < -0.5 || ahead > speed || Math.abs(aside) > 1.1) continue;
    const side = Math.sign(aside) || 1;
    x += ((-s.vy * side) / speed) * (8 / Math.max(1, ahead));
    y += ((s.vx * side) / speed) * (8 / Math.max(1, ahead));
  }
  for (const { zone } of w.thrown) {
    if (zone.kind === 'ink' && Math.hypot(zone.x - p.x, zone.y - p.y) < zone.radius + 0.7) pull({ x: zone.x + 0.01, y: zone.y }, -6);
  }
  if (w.boss?.state === 'water') {
    if (w.rng() < 0.2) w.setInput(p.id, ...dodge(w, p)); // changes direction about 4 times a second, like a person
    return;
  }
  if (w.boss?.state === 'crouch' || w.boss?.state === 'leap') {
    const { x: atX, y: atY } = w.boss.leap;
    if (Math.hypot(atX - p.x, atY - p.y) < BOSS.leap.radius + 1) pull({ x: atX + (p.x - atX) * -9 - 1, y: atY + (p.y - atY) * -9 }, -8); // straight away, also when standing on it
  }
  if (w.boss?.state === 'windup' || w.boss?.state === 'charge') pull({ x: p.x - w.boss.dirY, y: p.y + w.boss.dirX }, 6);

  const fallen = closest([...w.players.values()].filter((o) => o.status === 'down'), 60);
  const pack = p.hp < p.maxHp * 0.7 ? closest(w.packs, 40) : undefined;
  const gem = closest(w.gems, 15);
  const free = closest(w.chests.filter((c) => c.eligible), 60);
  const chest = p.gold >= chestPrice(p) ? closest(w.chests.filter((c) => !c.eligible), 60) : undefined;
  const coin = closest(w.coins, 30);
  const power = closest(w.powers, 20);
  const miniboss = closest(w.enemies.filter((e) => ENEMIES[e.kind].heavy && e.kind !== 'boss'), 60);
  if (fallen) pull(fallen, 3);
  else if (pack) pull(pack, 2);
  else if (free) pull(free, 2);
  else if (power) pull(power, 2);
  else if (chest) pull(chest, 1.5);
  else if (coin) pull(coin, 1.5);
  else if (gem) pull(gem, 1.5);
  else if (w.boss) pull(w.boss.enemy, 1);
  else if (miniboss) pull({ x: miniboss.x - Math.cos(miniboss.facing) * 3, y: miniboss.y - Math.sin(miniboss.facing) * 3 }, 1);
  else pull(home, 1);
  // Bots see houses too: they turn along a wall instead of pressing into it.
  const wall = w.wallAt(p.x, p.y, 1.5);
  if (wall) {
    const into = Math.min(0, x * wall.nx + y * wall.ny);
    const along = Math.sign(-x * wall.ny + y * wall.nx) || 1;
    x -= wall.nx * into + wall.ny * along * -into;
    y -= wall.ny * into - wall.nx * along * -into;
  }
  if (Math.abs(p.x) > MAP_HALF_SIZE - 5 || Math.abs(p.y) > MAP_HALF_SIZE - 5) pull({ x: 0, y: 0 }, 5);
  w.setInput(p.id, x, y);
}

const itemCount = (w: World) => [...w.players.values()].reduce((sum, p) => sum + Object.values(p.items).reduce((a, b) => a + b, 0), 0);

const stepMs: number[] = [];
const bytes: number[] = [];
let maxEnemies = 0;

for (let run = 0; run < Number(values.runs); run++) {
  const w = new World({
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `b${i}`, name: `Bot${i}`, character: CHARACTER_IDS[(i + run) % CHARACTER_IDS.length]! })),
  });
  const taken = new Map<string, number>(); // damage during the boss fight, by source
  const hurt = w.hurtPlayer.bind(w);
  let hurtLate = 0; // HP lost from 4:00 to the boss
  w.hurtPlayer = (p, amount) => {
    if (!w.boss && w.clock >= 240 && p.status === 'up') hurtLate += amount;
    if (w.boss && p.status === 'up') {
      const base = Math.round(amount / w.bossDamageScale());
      const source = w.boss.safe && base === BOSS.water.damage ? 'water' : base === BOSS.ring.damage ? 'bullets' : base < BOSS.ring.damage ? 'walkers' : w.boss.state;
      taken.set(source, (taken.get(source) ?? 0) + Math.round(amount));
    }
    hurt(p, amount);
  };
  let falls = 0;
  let itemsAtBoss = 0;
  let powersUsed = 0;
  let healed = 0; // HP from packs before the boss
  let levelAtBoss = 0;
  let firstEvolution = 0;
  let aliveAtBoss = 0;
  const status = new Map<string, string>();
  const minutes: string[] = [];

  for (let tick = 0; tick < 20 * 60 * TICK_RATE && w.phase !== 'won' && w.phase !== 'lost'; tick++) {
    let i = 0;
    for (const p of w.players.values()) {
      const angle = (i++ / playerCount) * Math.PI * 2;
      steer(w, p, { x: Math.cos(angle) * spread, y: Math.sin(angle) * spread });
      if (values.immortal) p.hp = p.maxHp;
      if (p.status !== 'up' && status.get(p.id) === 'up') falls++;
      status.set(p.id, p.status);
      if (!firstEvolution && p.weapons.some((o) => (EVOLVED_WEAPON_IDS as readonly string[]).includes(o.id))) firstEvolution = w.clock;
    }
    const living = w.standing().length;
    const powersBefore = w.boss ? 0 : w.powers.length;
    const packsBefore = [...w.packs];
    const hpBefore = new Map([...w.players.values()].map((p) => [p, p.hp]));
    const start = performance.now();
    w.step();
    if (!w.boss) {
      for (const pack of packsBefore) {
        if (w.packs.includes(pack)) continue;
        const taker = [...w.players.values()].sort((a, b) => Math.hypot(a.x - pack.x, a.y - pack.y) - Math.hypot(b.x - pack.x, b.y - pack.y))[0]!;
        healed += Math.min(taker.maxHp - hpBefore.get(taker)!, taker.maxHp * PACKS[pack.kind].heal);
      }
    }
    if (!w.boss) powersUsed += Math.max(0, powersBefore - w.powers.length);
    let sent = 0;
    for (const id of w.players.keys()) sent = Math.max(sent, pack(['snap', buildSnapshot(w, id, tick)]).length);
    stepMs.push(performance.now() - start);
    bytes.push(sent);
    maxEnemies = Math.max(maxEnemies, w.enemies.length);
    if (w.phase === 'run' && Math.round(w.clock / DT) % (60 * TICK_RATE) === 0) {
      minutes.push(`${Math.round(w.clock / 60)}:L${w.level}/${Math.round(w.enemies.length / Math.max(1, living))}e/${Math.round(w.kills / playerCount)}k`);
    }
    if (w.boss && !levelAtBoss) [levelAtBoss, aliveAtBoss, itemsAtBoss] = [w.level, living, itemCount(w)];
  }
  console.log(
    `run ${run + 1} (${[...w.players.values()][0]!.character}): ${w.phase} at ${clock(w.clock)}, level ${levelAtBoss || w.level}${levelAtBoss ? ' at 10:00' : ''}, ` +
    `first evolution ${firstEvolution ? clock(firstEvolution) : '-'}, falls ${falls}, items per player ${((itemsAtBoss || itemCount(w)) / playerCount).toFixed(1)}, powers used per player ${(powersUsed / playerCount).toFixed(1)}, healed per player ${Math.round(healed / playerCount)}, HP lost after 4:00 per player ${Math.round(hurtLate / playerCount)}` +
    (w.boss ? `, standing at 10:00 ${aliveAtBoss}/${playerCount}, boss fight ${clock(w.bossTime)}, boss HP left ${Math.max(0, Math.round((w.boss.enemy.hp / w.boss.enemy.maxHp) * 100))}%` : ''),
  );
  if (taken.size > 0) console.log(`  damage taken in the boss fight: ${[...taken].map(([k, v]) => `${k} ${v}`).join(', ')}`);
  // minute: level / enemies per standing player / kills per player so far
  console.log(`  ${[...new Set(minutes)].join('  ')}`);
}

stepMs.sort((a, b) => a - b);
const average = bytes.reduce((a, b) => a + b, 0) / bytes.length;
bytes.sort((a, b) => a - b);
console.log(`max enemies ${maxEnemies}`);
console.log(`server work per tick (budget ${DT * 1000} ms): median ${percentile(stepMs, 0.5).toFixed(2)} ms, p99 ${percentile(stepMs, 0.99).toFixed(2)} ms, max ${stepMs.at(-1)!.toFixed(2)} ms`);
console.log(`busiest client: average ${((average * TICK_RATE) / 1024).toFixed(0)} KB/s, p99 ${((percentile(bytes, 0.99) * TICK_RATE) / 1024).toFixed(0)} KB/s`);
