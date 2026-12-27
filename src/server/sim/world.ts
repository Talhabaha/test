import {
  BOSS, CHARACTERS, DT, ELITE, ENEMIES, EXPECTED_ITEMS, EXPECTED_LEVEL_UPS, GOLD, HIT_FLASH_PAUSE, ITEMS, MINIBOSS_WAVES, PLAYER, REVIVE, RUN,
  type CharacterId,
} from '../../shared/config.ts';
import { clampToBounds, groundPace, insideBounds, walk } from '../../shared/movement.ts';
import { pushOut } from '../../shared/town.ts';
import { startBoss, stepBoss } from './boss.ts';
import { damageEnemy, sharksDue, stepEnemies, stepPoison, stepSpawns } from './enemies.ts';
import { EnemyGrid } from './grid.ts';
import { giveItem, statsOf } from './items.ts';
import { placeChests, stepGoldSpawns, stepPickups } from './pickups.ts';
import { autoPick, drawCards, gainWeapon, rerollsLeft, stepLevelUp, tryLevelUp } from './progression.ts';
import type { Boss, Chest, Choice, Coin, Effect, Enemy, Gain, Gem, Pack, Player, Power, Shot, Thrown, Zone } from './types.ts';
import { stepShots, stepThrown, stepWeapons, stepZones } from './weapons.ts';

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
  thrown: Thrown[] = [];
  gems: Gem[] = [];
  packs: Pack[] = [];
  coins: Coin[] = [];
  chests: Chest[] = [];
  powers: Power[] = [];
  gains: Gain[] = [];
  /** Free chests enemies have left so far. */
  chestsDropped = 0;
  goldTimer = 60 / GOLD.pilesPerMinute;
  effects: Effect[] = [];
  choices = new Map<string, Choice>();
  choiceTimer = 0;
  boss: Boss | null = null;
  bossTime = 0;
  minibossIndex = 0;
  sharksSent = 0;
  spawnTimer = 0;
  waveIndex = -1;
  swarmTries = 0;
  swarmTimer = 0;
  kills = 0;
  readonly grid = new EnemyGrid();
  nextId = 1;
  readonly rng: () => number;
  protected waves: boolean;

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
        hp, maxHp: hp, status: 'up', hurtTimer: 0, bleedOut: 0, reviveProgress: 0, revivesUsed: 0, revived: false, safe: 0,
        weapons: [{ id: weapon, level: 1, timer: 0 }],
        items: {}, gold: 0, rerolls: RUN.rerolls, chestsOpened: 0,
      });
    });
    placeChests(this);
  }

  /** Jumps ahead for testing: sets the clock and hands out the level-ups and items expected by then. */
  skipTo(seconds: number): void {
    this.clock = Math.min(seconds, RUN.bossAt);
    this.sharksSent = sharksDue(this.clock);
    this.minibossIndex = MINIBOSS_WAVES.filter((m) => m.at <= this.clock).length;
    const levelUps = Math.floor((EXPECTED_LEVEL_UPS * this.clock) / RUN.bossAt);
    this.level += levelUps;
    for (const p of this.players.values()) {
      for (let i = 0; i < levelUps; i++) {
        const cards = drawCards(p, this.rng);
        if (cards.length > 0) gainWeapon(p, cards[autoPick(p, cards)]!);
      }
      for (let i = 0; i < Math.floor((EXPECTED_ITEMS * this.clock) / RUN.bossAt); i++) giveItem(this, p);
      p.hp = p.maxHp;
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

  reroll(id: string): void {
    const p = this.players.get(id);
    const choice = this.choices.get(id);
    if (!p || !choice || choice.picked !== null || rerollsLeft(p, choice) === 0) return;
    p.rerolls--;
    choice.cards = drawCards(p, this.rng, choice.cards);
    this.choiceTimer = Math.max(this.choiceTimer, RUN.rerollSeconds);
  }

  removePlayer(id: string): void {
    this.players.delete(id);
    this.choices.delete(id);
    this.zones = this.zones.filter((z) => z.owner !== id);
    this.thrown = this.thrown.filter((t) => t.zone.owner !== id);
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
    return insideBounds(x, y, this.boss !== null);
  }

  clampToBounds(x: number, y: number): { x: number; y: number } {
    return clampToBounds(x, y, this.boss !== null);
  }

  /** Where a circle that overlaps a house has to go. The boss arena has no houses. */
  wallAt(x: number, y: number, radius: number): ReturnType<typeof pushOut> {
    return this.boss ? null : pushOut(x, y, radius);
  }

  bossDamageScale(): number {
    const { after, every, step } = BOSS.enrage;
    return 1 + step * Math.max(0, Math.floor((this.bossTime - after + 1e-6) / every));
  }

  hurtPlayer(p: Player, amount: number): void {
    if (p.status !== 'up' || p.safe > 1e-9) return;
    p.hp = Math.max(0, p.hp - Math.max(1, amount - statsOf(p).armor));
    if (p.hp > 0) return;
    if (p.items.revive && !p.revived) {
      this.useVest(p);
      return;
    }
    if (this.boss || p.revivesUsed >= PLAYER.maxRevives) {
      p.status = 'dead';
      return;
    }
    p.status = 'down';
    p.bleedOut = PLAYER.bleedOutSeconds;
    p.reviveProgress = 0;
  }

  /** Up again at once; the crowd that did it is thrown back. */
  private useVest(p: Player): void {
    p.revived = true;
    p.hp = p.maxHp * REVIVE.hp;
    p.safe = REVIVE.safeSeconds;
    for (const e of this.enemies) {
      const distance = Math.hypot(e.x - p.x, e.y - p.y);
      if (distance > REVIVE.radius || ENEMIES[e.kind].heavy) continue;
      e.push = { x: (e.x - p.x) / (distance || 1), y: (e.y - p.y) / (distance || 1), left: REVIVE.push };
    }
    this.effects.push({ kind: 'burst', x: p.x, y: p.y, radius: REVIVE.radius, power: 'clear' });
  }

  step(): void {
    if (this.phase === 'won' || this.phase === 'lost') return;
    this.effects = [];
    this.gains = [];
    for (const e of this.enemies) e.hit = Math.max(-HIT_FLASH_PAUSE, e.hit - DT);
    if (this.phase === 'levelup') {
      stepLevelUp(this, DT);
      return;
    }

    this.clock += DT;
    if (this.phase === 'boss') this.bossTime += this.boss?.safe ? 0 : DT;
    else if (this.clock >= RUN.bossAt - 1e-6 && this.standing().length > 0) startBoss(this);

    this.stepMovement();
    if (this.phase === 'run' && this.waves) {
      stepSpawns(this, DT);
      stepGoldSpawns(this, DT);
    }
    this.grid.rebuild(this.enemies);
    stepWeapons(this, DT);
    stepShots(this, DT);
    stepThrown(this, DT);
    stepZones(this, DT);
    stepPoison(this, DT);
    this.enemies = this.enemies.filter((e) => e.hp > 0);
    stepEnemies(this, DT);
    stepBoss(this, DT);
    this.stepContact();
    stepPickups(this, DT);
    for (const p of this.standing()) {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * statsOf(p).regen * DT);
      p.safe = Math.max(0, p.safe - DT);
    }
    this.stepFallen();

    if (this.standing().length === 0) this.phase = 'lost';
    else if (this.boss && this.boss.enemy.hp <= 0) this.phase = 'won';
    else tryLevelUp(this);
  }

  private stepMovement(): void {
    const ink = this.zones.filter((z) => z.kind === 'ink');
    for (const p of this.standing()) {
      if (p.inputX === 0 && p.inputY === 0) continue;
      p.facing = Math.atan2(p.inputY, p.inputX);
      const step = PLAYER.speed * statsOf(p).speed * groundPace(p.x, p.y, ink) * DT;
      Object.assign(p, walk(p.x, p.y, p.inputX * step, p.inputY * step, this.boss !== null));
    }
  }

  /** Every 0.5 s the strongest touching enemy hurts the player; a crowd does not stack. */
  private stepContact(): void {
    this.grid.rebuild(this.enemies);
    for (const p of this.standing()) {
      p.hurtTimer = Math.max(0, p.hurtTimer - DT);
      if (p.hurtTimer > 1e-9) continue;
      let damage = 0;
      const touching = this.grid.within(p, PLAYER.radius);
      for (const e of touching) {
        if (e.frozen <= 1e-9 && !e.net) damage = Math.max(damage, ENEMIES[e.kind].contact * (e.elite ? ELITE.contact : 1));
      }
      if (damage === 0) continue;
      p.hurtTimer = PLAYER.contactInterval;
      const { thorns } = statsOf(p);
      if (thorns > 0) for (const e of touching) damageEnemy(this, e, thorns, p.x, p.y, p.id, ITEMS.thorns.push);
      this.hurtPlayer(p, damage);
    }
    this.enemies = this.enemies.filter((e) => e.hp > 0 || e.kind === 'boss');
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
