import {
  BOSS, CHARACTERS, DT, ENEMIES, EXPECTED_LEVEL_UPS, MAP_HALF_SIZE, MINIBOSS_WAVES, PACKS, PLAYER, RUN,
  type CharacterId,
} from '../../shared/config.ts';
import { startBoss, stepBoss } from './boss.ts';
import { stepEnemies, stepSpawns } from './enemies.ts';
import { addXp, autoPick, drawCards, gainWeapon, stepLevelUp, tryLevelUp } from './progression.ts';
import type { Boss, Choice, Effect, Enemy, Gem, Pack, Player, Shot, Zone } from './types.ts';
import { stepShots, stepWeapons, stepZones } from './weapons.ts';

export type Phase = 'run' | 'levelup' | 'boss' | 'won' | 'lost';

export interface WorldOptions {
  players: { id: string; name: string; character: CharacterId }[];
  rng?: () => number;
  /** False turns off waves and minibosses. */
  waves?: boolean;
}

/** The whole game state and its rules. Knows nothing about the network. */
export class World {
  phase: Phase = 'run';
  clock = 0;
  level = 1;
  xp = 0;
  players = new Map<string, Player>();
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  zones: Zone[] = [];
  gems: Gem[] = [];
  packs: Pack[] = [];
  effects: Effect[] = [];
  choices = new Map<string, Choice>();
  choiceTimer = 0;
  boss: Boss | null = null;
  bossTime = 0;
  minibossIndex = 0;
  spawnDebt = new Map<string, number>();
  nextId = 1;
  readonly rng: () => number;
  private readonly waves: boolean;

  constructor(opts: WorldOptions) {
    this.rng = opts.rng ?? Math.random;
    this.waves = opts.waves ?? true;
    opts.players.forEach(({ id, name, character }, i) => {
      const angle = (i / opts.players.length) * Math.PI * 2;
      const spread = opts.players.length > 1 ? 2 : 0;
      const { hp, weapon } = CHARACTERS[character];
      this.players.set(id, {
        id, name, character, connected: true,
        x: Math.cos(angle) * spread, y: Math.sin(angle) * spread, inputX: 0, inputY: 0, facing: 0,
        hp, maxHp: hp, status: 'up', hurtTimer: 0, bleedOut: 0, reviveProgress: 0, revivesUsed: 0,
        weapons: [{ id: weapon, level: 1, timer: 0 }],
      });
    });
  }

  /** Jumps ahead for testing: sets the clock and hands out the level-ups expected by then. */
  skipTo(seconds: number): void {
    this.clock = Math.min(seconds, RUN.bossAt);
    this.minibossIndex = MINIBOSS_WAVES.filter((m) => m.at <= this.clock).length;
    const levelUps = Math.floor((EXPECTED_LEVEL_UPS * this.clock) / RUN.bossAt);
    this.level += levelUps;
    for (const p of this.players.values()) {
      for (let i = 0; i < levelUps; i++) {
        const cards = drawCards(p, this.rng);
        if (cards.length > 0) gainWeapon(p, cards[autoPick(p, cards)]!);
      }
    }
  }

  setInput(id: string, x: number, y: number): void {
    const p = this.players.get(id);
    if (!p || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const length = Math.max(1, Math.hypot(x, y));
    p.inputX = x / length;
    p.inputY = y / length;
  }

  setConnected(id: string, connected: boolean): void {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = connected;
    p.inputX = p.inputY = 0;
  }

  choose(id: string, index: number): void {
    const p = this.players.get(id);
    const choice = this.choices.get(id);
    const card = choice?.cards[index];
    if (!p || !choice || choice.picked !== null || !card) return;
    choice.picked = index;
    gainWeapon(p, card);
  }

  removePlayer(id: string): void {
    this.players.delete(id);
    this.choices.delete(id);
    this.spawnDebt.delete(id);
    this.zones = this.zones.filter((z) => z.owner !== id);
  }

  standing(): Player[] {
    return [...this.players.values()].filter((p) => p.status === 'up');
  }

  living(): Player[] {
    return [...this.players.values()].filter((p) => p.status !== 'dead');
  }

  winners(): string[] {
    return this.phase === 'won' ? this.standing().map((p) => p.id) : [];
  }

  nearestStanding(x: number, y: number): Player | undefined {
    let best: Player | undefined;
    let bestD = Infinity;
    for (const p of this.players.values()) {
      if (p.status !== 'up') continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD) [best, bestD] = [p, d];
    }
    return best;
  }

  insideBounds(x: number, y: number): boolean {
    return this.boss ? Math.hypot(x, y) <= BOSS.arenaRadius : Math.abs(x) <= MAP_HALF_SIZE && Math.abs(y) <= MAP_HALF_SIZE;
  }

  clampToBounds(x: number, y: number): { x: number; y: number } {
    if (this.insideBounds(x, y)) return { x, y };
    if (this.boss) {
      const scale = (BOSS.arenaRadius - 1e-6) / Math.hypot(x, y);
      return { x: x * scale, y: y * scale };
    }
    const limit = (v: number) => Math.max(-MAP_HALF_SIZE, Math.min(MAP_HALF_SIZE, v));
    return { x: limit(x), y: limit(y) };
  }

  bossDamageScale(): number {
    const { after, every, step } = BOSS.enrage;
    return 1 + step * Math.max(0, Math.floor((this.bossTime - after + 1e-6) / every));
  }

  hurtPlayer(p: Player, amount: number): void {
    if (p.status !== 'up') return;
    p.hp = Math.max(0, p.hp - amount);
    if (p.hp > 0) return;
    if (this.boss || p.revivesUsed >= PLAYER.maxRevives) {
      p.status = 'dead';
      return;
    }
    p.status = 'down';
    p.bleedOut = PLAYER.bleedOutSeconds;
    p.reviveProgress = 0;
  }

  step(): void {
    if (this.phase === 'won' || this.phase === 'lost') return;
    this.effects = [];
    for (const e of this.enemies) e.hit = false;
    if (this.phase === 'levelup') {
      stepLevelUp(this, DT);
      return;
    }

    this.clock += DT;
    if (this.phase === 'boss') this.bossTime += DT;
    else if (this.clock >= RUN.bossAt - 1e-6 && this.standing().length > 0) startBoss(this);

    this.stepMovement();
    if (this.phase === 'run' && this.waves) stepSpawns(this, DT);
    stepWeapons(this, DT);
    stepShots(this, DT);
    stepZones(this, DT);
    this.enemies = this.enemies.filter((e) => e.hp > 0);
    stepEnemies(this, DT);
    stepBoss(this, DT);
    this.stepContact();
    this.stepPickups();
    this.stepFallen();

    if (this.standing().length === 0) this.phase = 'lost';
    else if (this.boss && this.boss.enemy.hp <= 0) this.phase = 'won';
    else tryLevelUp(this);
  }

  private stepMovement(): void {
    for (const p of this.standing()) {
      if (p.inputX === 0 && p.inputY === 0) continue;
      p.facing = Math.atan2(p.inputY, p.inputX);
      Object.assign(p, this.clampToBounds(p.x + p.inputX * PLAYER.speed * DT, p.y + p.inputY * PLAYER.speed * DT));
    }
  }

  /** Every 0.5 s the strongest touching enemy hurts the player; a crowd does not stack. */
  private stepContact(): void {
    for (const p of this.standing()) {
      p.hurtTimer = Math.max(0, p.hurtTimer - DT);
      if (p.hurtTimer > 1e-9) continue;
      let damage = 0;
      for (const e of this.enemies) {
        const c = ENEMIES[e.kind];
        if (c.contact > damage && Math.hypot(p.x - e.x, p.y - e.y) < PLAYER.radius + c.radius) damage = c.contact;
      }
      if (damage === 0) continue;
      p.hurtTimer = PLAYER.contactInterval;
      this.hurtPlayer(p, damage);
    }
  }

  private stepPickups(): void {
    const standing = this.standing();
    this.gems = this.gems.filter((g) => {
      if (!standing.some((p) => Math.hypot(p.x - g.x, p.y - g.y) <= PLAYER.pickupRange)) return true;
      addXp(this, g.xp);
      return false;
    });
    this.packs = this.packs.filter((pack) => {
      const { heal, radius } = PACKS[pack.kind];
      const taker = standing.find((p) => p.hp < p.maxHp && Math.hypot(p.x - pack.x, p.y - pack.y) <= PLAYER.radius + radius);
      if (!taker) return true;
      taker.hp = Math.min(taker.maxHp, taker.hp + taker.maxHp * heal);
      return false;
    });
  }

  private stepFallen(): void {
    const standing = this.standing();
    for (const p of this.players.values()) {
      if (p.status !== 'down') continue;
      const helped = standing.some((o) => Math.hypot(o.x - p.x, o.y - p.y) <= PLAYER.reviveRange);
      p.reviveProgress = helped ? p.reviveProgress + DT : 0;
      p.bleedOut -= DT;
      if (p.reviveProgress >= PLAYER.reviveSeconds - 1e-9) {
        p.status = 'up';
        p.hp = p.maxHp * PLAYER.reviveHpRatio;
        p.revivesUsed++;
      } else if (p.bleedOut <= 1e-9) p.status = 'dead';
    }
  }
}
