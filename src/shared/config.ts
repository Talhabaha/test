/**
 * Every balance number lives here. Units: u = one character diameter, seconds, HP.
 * Source: the design doc. Values marked [code] are not in the doc and were chosen
 * while coding the test version.
 */

export const TICK_RATE = 20; // [code] simulation steps and snapshots per second
export const DT = 1 / TICK_RATE;
export const MAX_PLAYERS = 6;

/** Half extents of the area a client can see; the server never sends more than this. [code] */
export const VIEW = { halfWidth: 18, halfHeight: 10.125, cullMargin: 2.5 };

export const MAP_HALF_SIZE = 80; // [code] square map, 160 x 160 u

export const RUN = {
  bossAt: 600,
  levelUpSeconds: 3,
  cardsPerLevelUp: 3,
  xpFactor: 8, // XP needed = xpFactor * level * living players
};

export const PLAYER = {
  radius: 0.5,
  speed: 5,
  pickupRange: 2,
  contactInterval: 0.5,
  reviveSeconds: 3,
  bleedOutSeconds: 15,
  reviveRange: 1.5, // [code]
  reviveHpRatio: 0.5,
  maxRevives: 1,
  weaponSlots: 5,
};

export const CHARACTER_IDS = ['guardian', 'marksman', 'alchemist'] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];

export interface CharacterConfig {
  label: string;
  perk: string;
  weapon: BaseWeaponId;
  hp: number;
  cooldown: number;
  area: number;
}

export const CHARACTERS: Record<CharacterId, CharacterConfig> = {
  guardian: { label: 'Muhafız', perk: 'Yüksek can (140)', weapon: 'chain', hp: 140, cooldown: 1, area: 1 },
  marksman: { label: 'Nişancı', perk: 'Bekleme süresi -%10', weapon: 'spark', hp: 100, cooldown: 0.9, area: 1 },
  alchemist: { label: 'Simyacı', perk: 'Etki alanı +%15', weapon: 'oil', hp: 100, cooldown: 1, area: 1.15 },
};

export const BASE_WEAPON_IDS = ['oil', 'spark', 'chain', 'lightning'] as const;
export const EVOLVED_WEAPON_IDS = ['inferno', 'stormwhip'] as const;
export type BaseWeaponId = (typeof BASE_WEAPON_IDS)[number];
export type EvolvedWeaponId = (typeof EVOLVED_WEAPON_IDS)[number];
export type WeaponId = BaseWeaponId | EvolvedWeaponId;

export const WEAPON_MAX_LEVEL = 5;
export const WEAPON_DAMAGE_PER_LEVEL = 0.4; // of base damage
export const EVOLVE_LEVEL = 3;

export const EVOLUTIONS: { from: readonly [BaseWeaponId, BaseWeaponId]; to: EvolvedWeaponId }[] = [
  { from: ['oil', 'spark'], to: 'inferno' },
  { from: ['chain', 'lightning'], to: 'stormwhip' },
];

/** damage and interval come from the doc; ranges, radii and speeds are [code]. */
export const WEAPONS = {
  oil: { label: 'Yağ şişesi', text: 'Yakındaki düşmanın altına 3 s kalan birikinti', damage: 6, interval: 4, range: 8, radius: 2, duration: 3, tick: 0.5 },
  spark: { label: 'Kıvılcım', text: 'En yakın düşmana tek mermi', damage: 15, interval: 1, range: 14, speed: 14, radius: 0.25, life: 1.2 },
  chain: { label: 'Zincir', text: 'Önündeki yayı süpürür', damage: 12, interval: 1.2, range: 3.5, arc: (120 * Math.PI) / 180 },
  lightning: { label: 'Yıldırım', text: 'Rastgele bir düşmana düşer', damage: 30, interval: 2.5, range: 12 },
  inferno: { label: 'Cehennem Çukuru', text: 'Düşman kümesinin altında yanan alan', damage: 33, interval: 0.5, range: 10, radius: 3, moveSpeed: 8, heavyWeight: 5 },
  stormwhip: { label: 'Fırtına Kırbacı', text: 'Savuruş 3 düşmana sıçrar', damage: 60, interval: 1, range: 4.5, arc: (120 * Math.PI) / 180, jumps: 3, jumpRange: 6, jumpDamage: 0.5 },
} as const;

export const ENEMY_KINDS = ['walker', 'runner', 'weaver', 'tank', 'shielded', 'hive', 'boss'] as const;
export type EnemyKind = (typeof ENEMY_KINDS)[number];
export type WaveKind = 'walker' | 'runner' | 'weaver' | 'tank';

export interface EnemyConfig {
  hp: number;
  speed: number;
  contact: number;
  xp: number;
  radius: number; // [code]
  heavy: boolean; // not pushed around by the crowd
}

export const ENEMIES: Record<EnemyKind, EnemyConfig> = {
  walker: { hp: 10, speed: 2, contact: 5, xp: 1, radius: 0.45, heavy: false },
  runner: { hp: 6, speed: 5.5, contact: 4, xp: 1, radius: 0.35, heavy: false },
  weaver: { hp: 15, speed: 3, contact: 6, xp: 2, radius: 0.45, heavy: false },
  tank: { hp: 80, speed: 1.5, contact: 12, xp: 5, radius: 0.8, heavy: false },
  // Miniboss and boss HP comes from MINIBOSS_WAVES and BOSS. Their speeds are [code].
  shielded: { hp: 0, speed: 2.5, contact: 15, xp: 0, radius: 1.2, heavy: true },
  hive: { hp: 0, speed: 1.2, contact: 10, xp: 0, radius: 1.5, heavy: true },
  boss: { hp: 0, speed: 2.5, contact: 0, xp: 0, radius: 2, heavy: true },
};

export const WEAVER = { sideSpeed: 4, frequency: 4 }; // [code]

/** One row per minute of game clock. The doc's "swarm" enemy is not in yet, so its 10% goes to walkers. */
export const WAVES: { perMinute: number; hp: number; mix: Partial<Record<WaveKind, number>> }[] = [
  { perMinute: 30, hp: 1, mix: { walker: 100 } },
  { perMinute: 40, hp: 1.25, mix: { walker: 75, runner: 25 } },
  { perMinute: 50, hp: 1.5, mix: { walker: 75, runner: 25 } },
  { perMinute: 60, hp: 1.75, mix: { walker: 60, runner: 25, weaver: 15 } },
  { perMinute: 70, hp: 2, mix: { walker: 60, runner: 25, weaver: 15 } },
  { perMinute: 80, hp: 2.25, mix: { walker: 50, runner: 20, weaver: 20, tank: 10 } },
  { perMinute: 90, hp: 2.5, mix: { walker: 50, runner: 20, weaver: 20, tank: 10 } },
  { perMinute: 100, hp: 2.75, mix: { walker: 50, runner: 20, weaver: 20, tank: 10 } },
  { perMinute: 110, hp: 3, mix: { walker: 50, runner: 20, weaver: 20, tank: 10 } },
  { perMinute: 120, hp: 3.25, mix: { walker: 50, runner: 20, weaver: 20, tank: 10 } },
];

export const SPAWN = {
  capPerPlayer: 50,
  capTotal: 300,
  ringMin: 21.5, // [code] just outside the visible area
  ringMax: 25,
  relocateBeyond: 35, // [code] stragglers farther than this from everyone are moved back to a ring
  maxGems: 400, // [code] beyond this, new XP is added to an existing gem
};

/** Health packs: only the player who touches one is healed; not collectable at full HP. */
export const PACKS = {
  small: { heal: 0.1, radius: 0.3 }, // heal = share of the collector's max HP, radius [code]
  large: { heal: 0.5, radius: 0.5 },
  dropChance: 0.01, // small pack, per normal wave enemy
};
export type PackKind = 'small' | 'large';

export const MINIBOSS = {
  bigTeamSize: 4, // from this many players on, two minibosses come at once
  shieldTurnRate: (75 * Math.PI) / 180, // [code] rad/s
  hiveInterval: 2,
  hiveCount: 3,
};

export const MINIBOSS_WAVES: { at: number; kind: 'shielded' | 'hive'; hp: number }[] = [
  { at: 180, kind: 'shielded', hp: 1400 },
  { at: 300, kind: 'hive', hp: 2500 },
  { at: 420, kind: 'shielded', hp: 3400 },
  { at: 540, kind: 'hive', hp: 4700 },
];

export const BOSS = {
  hpPerPlayer: 12000,
  arenaRadius: 20,
  playerRing: 12, // [code] where players are placed when the fight starts
  returnHpRatio: 0.5,
  charge: { every: 8, windup: 1, damage: 30, speed: 18, duration: 0.9 }, // speed, duration [code]
  ring: { every: 6, count: 16, damage: 12, speed: 4, radius: 0.35 }, // radius [code]
  summon: { every: 20, perPlayer: 4 },
  enrage: { after: 180, every: 10, step: 0.1 },
};

/** Level-ups the doc expects by 10:00; used by --start-at to hand out weapons. */
export const EXPECTED_LEVEL_UPS = 14;
