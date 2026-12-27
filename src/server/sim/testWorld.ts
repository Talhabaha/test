import {
  BASE_WEAPON_IDS, BOSS, CHARACTERS, CHESTS, DT, ELITE, ENEMIES, EVOLUTIONS, EVOLVE_LEVEL, ITEMS, MINIBOSS_WAVES, RUN, SHARKS, SPAWN, WEAPON_MAX_LEVEL,
  type BaseWeaponId, type EnemyKind, type EvolvedWeaponId, type ItemId, type PowerId, type WaveKind, type WeaponId,
} from '../../shared/config.ts';
import { startBoss } from './boss.ts';
import { enemyHpScale, sharksDue, spawnEnemy } from './enemies.ts';
import { placeChests } from './pickups.ts';
import { usePower } from './powers.ts';
import { gainWeapon, xpNeeded } from './progression.ts';
import type { Player } from './types.ts';
import { World, type WorldOptions } from './world.ts';

export type MinibossKind = 'shielded' | 'hive' | 'octopus' | 'elite';
export type NormalKind = WaveKind | 'swarm';

const SPAWN_DISTANCE = 9; // u, on screen and still out of reach

/**
 * A run for trying things out, for a single player: the normal rules plus cheats. It starts without waves and
 * with a standing clock, never ends, and the boss only comes when called.
 */
export class TestWorld extends World {
  immortal = false;
  /** Times the player would have lost the run. */
  deaths = 0;
  /** Seconds the last boss lasted, counted like the game clock. */
  lastBoss: number | null = null;
  private owedLevels = 0;
  private runClock = 0;
  private readonly usedPowers: PowerId[] = [];

  constructor(opts: WorldOptions) {
    super({ ...opts, waves: false });
  }

  get player(): Player {
    return [...this.players.values()][0]!;
  }

  get wavesOn(): boolean {
    return this.waves;
  }

  setWaves(on: boolean): void {
    this.waves = on;
  }

  /** Moves the clock, which sets the waves, enemy health and miniboss health. What was due before then does not come any more. */
  setMinute(minute: number): void {
    if (this.boss) return;
    this.clock = Math.max(0, Math.min(RUN.bossAt - 60, minute * 60));
    this.minibossIndex = MINIBOSS_WAVES.filter((m) => m.at < this.clock).length;
    this.sharksSent = sharksDue(this.clock - DT);
    this.chestsDropped = Math.floor(this.clock / CHESTS.dropEvery);
    this.spawnTimer = 0;
  }

  /** Level-ups with their cards, one after the other. They wait while the boss is there. */
  addLevels(count: number): void {
    this.owedLevels += count;
  }

  /** Sets a normal weapon's level, 0 to take it away. Like in the game, it cannot be there next to what it evolves into. */
  setWeapon(id: BaseWeaponId, level: number): void {
    const p = this.player;
    const wanted = Math.max(0, Math.min(WEAPON_MAX_LEVEL, level));
    const owned = p.weapons.find((o) => o.id === id);
    if (wanted === 0) p.weapons = p.weapons.filter((o) => o !== owned);
    else if (owned) owned.level = wanted;
    else {
      const evolved = EVOLUTIONS.find((e) => e.from.includes(id))?.to;
      p.weapons = p.weapons.filter((o) => o.id !== evolved);
      p.weapons.push({ id, level: wanted, timer: 0 });
    }
  }

  /** Gives an evolved weapon by finishing its pair, or takes it away. */
  setEvolved(id: EvolvedWeaponId, on: boolean): void {
    const p = this.player;
    const has = p.weapons.some((o) => o.id === id);
    const evolution = EVOLUTIONS.find((e) => e.to === id);
    if (has === on || !evolution) return;
    if (!on) {
      p.weapons = p.weapons.filter((o) => o.id !== id);
      return;
    }
    const [first, second] = evolution.from;
    this.setWeapon(first, Math.max(EVOLVE_LEVEL, this.weaponLevel(first)));
    this.setWeapon(second, Math.max(EVOLVE_LEVEL, this.weaponLevel(second)));
    gainWeapon(p, second);
  }

  weaponLevel(id: WeaponId): number {
    return this.player.weapons.find((o) => o.id === id)?.level ?? 0;
  }

  setItem(id: ItemId, level: number): void {
    const p = this.player;
    const wanted = Math.max(0, Math.min(ITEMS[id].max, level));
    if (wanted === 0) delete p.items[id];
    else p.items[id] = wanted;
    if (id === 'revive') p.revived = false;
    if (id !== 'health') return;
    p.maxHp = CHARACTERS[p.character].hp * (1 + wanted * ITEMS.health.step);
    p.hp = Math.min(p.hp, p.maxHp);
  }

  /** Everything at its highest level, evolved; or nothing at all. */
  setAll(full: boolean): void {
    for (const { to, from } of EVOLUTIONS) {
      this.setEvolved(to, full);
      if (!full) for (const id of from) this.setWeapon(id, 0);
    }
    for (const id of BASE_WEAPON_IDS) if (!EVOLUTIONS.some((e) => e.from.includes(id))) this.setWeapon(id, full ? WEAPON_MAX_LEVEL : 0);
    for (const id of Object.keys(ITEMS) as ItemId[]) this.setItem(id, full ? ITEMS[id].max : 0);
    if (full) this.heal();
  }

  heal(): void {
    this.player.hp = this.player.maxHp;
  }

  /** Works at the end of the next step, so that its picture is sent. */
  callPower(id: PowerId): void {
    this.usedPowers.push(id);
  }

  dropChest(): void {
    this.chests.push({ ...this.placeNear(4), eligible: 'opener' });
  }

  /** Health a miniboss has at this time of the run, or its first one if it has not come yet. */
  minibossHp(kind: MinibossKind): number {
    if (kind === 'elite') {
      const { from, until, hp } = SHARKS;
      const part = Math.max(0, Math.min(1, (this.clock - from) / (until - from)));
      return Math.round(hp.start + (hp.end - hp.start) * part);
    }
    const all = MINIBOSS_WAVES.filter((m) => m.kind === kind);
    return (all.findLast((m) => m.at <= this.clock) ?? all[0]!).hp;
  }

  spawnMiniboss(kind: MinibossKind): void {
    const at = this.placeNear(SPAWN_DISTANCE);
    spawnEnemy(this, kind, at.x, at.y, this.minibossHp(kind));
  }

  spawnNormal(kind: NormalKind, count: number, elite: boolean): void {
    const hp = ENEMIES[kind].hp * enemyHpScale(this.clock) * (elite ? ELITE.hp : 1);
    for (let i = 0; i < count && this.enemies.length < SPAWN.capTotal; i++) {
      const at = this.placeNear(SPAWN_DISTANCE);
      const enemy = spawnEnemy(this, kind, at.x, at.y, hp, { elite });
      enemy.facing = Math.atan2(this.player.y - at.y, this.player.x - at.x); // swarms never turn
    }
  }

  count(kind: EnemyKind): number {
    return this.enemies.reduce((sum, e) => sum + (e.kind === kind ? 1 : 0), 0);
  }

  /** The whole boss fight from its start, also when one is going on. */
  callBoss(): void {
    if (!this.boss) this.runClock = this.clock;
    this.choices.clear();
    this.clock = RUN.bossAt; // what the boss calls has the health of that time
    startBoss(this);
  }

  /** On land: into the water. In the water: the leap back. Nothing after that. */
  get nextBossPhase(): 'water' | 'back' | null {
    const { boss } = this;
    if (!boss) return null;
    if (boss.state === 'water') return 'back';
    return boss.safe || boss.water ? null : 'water';
  }

  skipBossPhase(): void {
    const { boss, nextBossPhase } = this;
    if (!boss || !nextBossPhase) return;
    if (nextBossPhase === 'back') boss.water!.time = BOSS.water.seconds;
    else {
      boss.enemy.hp = Math.min(boss.enemy.hp, boss.enemy.maxHp * BOSS.water.at);
      boss.safe = true;
    }
  }

  /** Empties the field without loot, and sends the boss away. */
  clearField(): void {
    this.enemies = [];
    this.shots = this.shots.filter((s) => !s.hostile);
    this.zones = this.zones.filter((z) => z.kind !== 'ink');
    this.thrown = this.thrown.filter((t) => t.zone.kind !== 'ink');
    if (this.boss) this.leaveBoss();
  }

  override hurtPlayer(p: Player, amount: number): void {
    if (!this.immortal) super.hurtPlayer(p, amount);
  }

  override step(): void {
    if (this.phase === 'run') {
      if (this.owedLevels > 0) {
        this.owedLevels--;
        this.xp = Math.max(this.xp, xpNeeded(this));
      }
      if (!this.waves) this.clock -= DT;
      this.clock = Math.min(this.clock, RUN.bossAt - DT * 2.5); // at that time a normal run would start the boss
    }
    super.step();

    if (this.phase === 'lost') {
      this.deaths++;
      const p = this.player;
      Object.assign(p, { status: 'up', hp: p.maxHp, revivesUsed: 0, revived: false });
      this.phase = this.boss ? 'boss' : 'run';
    }
    // Both can happen in the same step, so the boss is looked at on its own.
    if (this.boss && this.boss.enemy.hp <= 0) {
      this.lastBoss = this.clock - RUN.bossAt;
      this.leaveBoss();
    }
    for (const id of this.usedPowers.splice(0)) usePower(this, this.player, id);
  }

  private leaveBoss(): void {
    this.boss = null;
    this.phase = 'run';
    this.clock = this.runClock;
    this.enemies = [];
    this.shots = [];
    this.zones = [];
    this.thrown = [];
    placeChests(this);
    Object.assign(this.player, { x: 0, y: 0 }); // the arena has no houses, the town does
  }

  private placeNear(distance: number): { x: number; y: number } {
    const p = this.player;
    let at = { x: p.x, y: p.y };
    for (let attempt = 0; attempt < 16; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      at = { x: p.x + Math.cos(angle) * distance, y: p.y + Math.sin(angle) * distance };
      if (this.insideBounds(at.x, at.y) && !this.wallAt(at.x, at.y, 1.5)) return at;
    }
    return this.clampToBounds(at.x, at.y);
  }
}
