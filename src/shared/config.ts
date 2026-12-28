/**
 * Every balance number lives here. Units: u = one character diameter, seconds, HP.
 * Source: the design doc. Values marked [code] are not in the doc and were chosen
 * while coding the test version.
 */

export const TICK_RATE = 20; // [code] simulation steps and snapshots per second
export const DT = 1 / TICK_RATE;
export const MAX_PLAYERS = 6;

/** Half extents of the area a client can see; the server never sends more than this. [code] */
export const VIEW = { long: 18, short: 10.125, cullMargin: 2.5 };
/** What fits on a screen, as distances from its centre. A phone held upright sees the same area turned. */
export const viewSize = (portrait: boolean) =>
  portrait ? { halfWidth: VIEW.short, halfHeight: VIEW.long } : { halfWidth: VIEW.long, halfHeight: VIEW.short };

export const MAP_HALF_SIZE = 80; // [code] square map, 160 x 160 u

export const RUN = {
  bossAt: 600,
  levelUpSeconds: 8,
  cardsPerLevelUp: 3,
  rerolls: 2, // per player and run
  rerollSeconds: 4, // at least this long to read the new cards
  xpFactor: 6, // XP needed = xpFactor * level ^ xpExponent * living players
  xpExponent: 1.7,
};

export const PLAYER = {
  radius: 0.5,
  speed: 5.5,
  pickupRange: 3.5, // gems closer than this start flying to the player
  contactInterval: 0.5,
  reviveSeconds: 3,
  bleedOutSeconds: 15,
  reviveRange: 1.5, // [code]
  reviveHpRatio: 0.5,
  maxRevives: 1,
  weaponSlots: 5,
};

/** [code] An attracted gem speeds up until it touches the player, so nobody outruns it. */
export const GEM = { startSpeed: 4, acceleration: 30, touch: 0.6 };

export const CHARACTER_IDS = ['guardian', 'marksman', 'alchemist', 'pirate', 'fisher'] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];

export interface CharacterConfig {
  label: string;
  perk: string;
  weapon: BaseWeaponId;
  hp: number;
  cooldown: number;
  area: number;
  /** Chance that a chest gives this character a second item. */
  secondItem: number;
  /** Extra chance of a small health pack from enemies that die in this character's net. */
  netPack: number;
}

export const CHARACTERS: Record<CharacterId, CharacterConfig> = {
  guardian: { label: 'Harry', perk: 'Yüksek can (140)', weapon: 'chain', hp: 140, cooldown: 1, area: 1, secondItem: 0, netPack: 0 },
  marksman: { label: 'Flappy', perk: 'Bekleme süresi -%10', weapon: 'spark', hp: 100, cooldown: 0.9, area: 1, secondItem: 0, netPack: 0 },
  alchemist: { label: 'Don', perk: 'Etki alanı +%15', weapon: 'oil', hp: 100, cooldown: 1, area: 1.15, secondItem: 0, netPack: 0 },
  pirate: { label: 'Korsan', perk: 'Sandıktan %5 ihtimalle 2 item', weapon: 'knife', hp: 100, cooldown: 1, area: 1, secondItem: 0.05, netPack: 0 },
  fisher: { label: 'Balıkçı', perk: 'Ağda ölenler %2 ihtimalle can paketi bırakır', weapon: 'net', hp: 100, cooldown: 1, area: 1, secondItem: 0, netPack: 0.02 },
};

export const BASE_WEAPON_IDS = ['oil', 'spark', 'chain', 'lightning', 'orbit', 'knife', 'aura', 'axe', 'net', 'pelican'] as const;
export const EVOLVED_WEAPON_IDS = ['inferno', 'stormwhip', 'goldrings', 'kurcer', 'stork'] as const;
export type BaseWeaponId = (typeof BASE_WEAPON_IDS)[number];
export type EvolvedWeaponId = (typeof EVOLVED_WEAPON_IDS)[number];
export type WeaponId = BaseWeaponId | EvolvedWeaponId;

export const WEAPON_MAX_LEVEL = 5;
export const WEAPON_DAMAGE_PER_LEVEL = 0.4; // of base damage
export const EVOLVE_LEVEL = 3;

/** keeps = the one of the two that goes on attacking at its level, next to the evolved weapon. */
export const EVOLUTIONS: { from: readonly [BaseWeaponId, BaseWeaponId]; to: EvolvedWeaponId; keeps?: BaseWeaponId }[] = [
  { from: ['oil', 'spark'], to: 'inferno', keeps: 'spark' },
  { from: ['chain', 'lightning'], to: 'stormwhip' },
  { from: ['aura', 'orbit'], to: 'goldrings', keeps: 'aura' },
  { from: ['knife', 'axe'], to: 'kurcer' },
  { from: ['net', 'pelican'], to: 'stork' },
];

/** Hits by the hook and the storm whip wet enemies, bosses excepted. speed = share of their pace left. */
export const WET = { seconds: 0.5, speed: 0.5 }; // speed [code]

/** Daggers poison what they hit; a new hit starts it over. damage = per tick at weapon level 1. */
export const POISON = { seconds: 3, tick: 0.5, damage: 3 }; // [code]

export const HIT_FLASH_SECONDS = 0.1;
export const HIT_FLASH_PAUSE = 0.2; // before the next flash, so constant fire makes an enemy blink, not stay white

/**
 * Hits throw enemies back by the weapon's push in u, times the share for its kind. Poison-like weapons
 * (oil, fire pit, aura) have no push: they hit so often that nothing would ever get near the player.
 */
export const KNOCKBACK = {
  max: 0.8,
  /** An enemy can be pushed again only after this, so even constant hits leave a walker about 0.5 u/s. */
  pause: 0.9,
  tank: 0.4,
  miniboss: 0.1,
};

/**
 * damage and interval started from the doc and were balanced with bot runs; ranges, radii and speeds are [code].
 * Things that circle the player hit once per turn each. The ring's doc interval of 0.8 s is an average:
 * 3 rings at 1.6 s a turn, out for 4 of every 6 s. Items other than the projectile count and damage do not change rings.
 */
export const WEAPONS = {
  oil: { label: 'Yağ şişesi', text: 'Düşmana şişe atar, kırılınca 3 s kalan yağ yayılır', damage: 7, interval: 4, flight: 0.5, range: 8, radius: 2, duration: 3, tick: 0.5 },
  spark: { label: 'Fişek', text: 'En yakın düşmana tek mermi', damage: 15, push: 0.45, interval: 1, range: 14, speed: 14, radius: 0.25, life: 1.2 },
  chain: { label: 'Çapa', text: 'Önündeki yayı süpürür, ıslatıp yavaşlatır', damage: 12, push: 0.3, interval: 1.2, range: 2.8, arc: (180 * Math.PI) / 180 },
  lightning: { label: 'Yıldırım', text: 'Rastgele bir düşmana düşer', damage: 30, push: 0.4, interval: 2, range: 12 },
  orbit: { label: 'Simiiit', text: 'Çevrende döner, 4 s çıkar, 2 s kaybolur', damage: 12, push: 0.4, count: 3, turn: 1.6, active: 4, pause: 2, distance: 2, radius: 0.7 },
  knife: { label: 'Hançer', text: 'En yakın düşmana hızlı atış, 3 s zehirler', damage: 7, push: 0.3, interval: 0.6, range: 14, speed: 18, radius: 0.2, life: 0.9 },
  aura: { label: 'Aura', text: 'Yakın çevrene sürekli hasar', damage: 5, interval: 0.5, radius: 2.7 },
  axe: { label: 'Kürek', text: 'Yukarı atılır, düşerken düşmanları deler', damage: 24, push: 0.8, interval: 2, range: 8, speed: 14, gravity: 22, maxSideSpeed: 7, radius: 0.6, life: 2 },
  net: { label: 'Balık Ağı', text: 'Kalabalığa ağ atar, altındakileri 1,5 s tutar', damage: 8, interval: 2.8, flight: 0.45, range: 6, radius: 2, duration: 1.5, tick: 0.5 },
  // Birds rest beside the player at a height, fly out, hit or drop their net, and fly back; interval is from start to start.
  pelican: { label: 'Pelikan', text: 'Yanında uçar, en yakın düşmana dalar', damage: 18, push: 0.4, interval: 1.5, range: 8, radius: 0.8, out: 0.3, back: 0.55, rest: 1.7, height: 1.5 },
  inferno: { label: 'Molotof', text: 'Kalabalığa molotof atar, düştüğü yer 3 s yanar; Fişek de sürer', damage: 29.7, interval: 3, flight: 0.6, range: 10, radius: 3, duration: 3, tick: 0.5, heavyWeight: 5 },
  stormwhip: { label: 'Fırtına Kırbacı', text: 'Çevrende tam tur döner, 3 düşmana sıçrar', damage: 40.5, push: 0.8, interval: 1, range: 4.5, arc: Math.PI * 2, jumps: 3, jumpsPerAmount: 1, jumpRange: 6, jumpDamage: 0.5 },
  goldrings: { label: 'Simiiiiiiiiiiit', text: 'Can simitleri hiç durmadan döner, Aura sürer', damage: 27, push: 0.5, count: 3, turn: 2.4, distance: 2.2, radius: 0.9 },
  // The net shrinks to this share of its size and takes everyone in it along.
  stork: { label: 'Ak Leylek', text: 'Dev ağı kalabalığa bırakır, ağ herkesi ortasına toplar; pelikan gibi dalar', damage: 45, interval: 3.4, range: 9, radius: 3.1, shrink: 0.55, duration: 1.7, tick: 0.5, out: 1, back: 0.9, rest: 1.7, height: 2.4,
    dive: { damage: 32.4, push: 0.4, range: 8, radius: 0.8, out: 0.3, back: 0.55 } },
  kurcer: { label: 'Kürçer', text: 'Zehirli kürek gider, döner, herkesi deler', damage: 39.6, push: 0.8, interval: 1.6, range: 9, reach: 8.5, out: 0.65, back: 0.7, curve: 1.2, radius: 1 },
} as const;

export const ENEMY_KINDS = ['walker', 'runner', 'weaver', 'tank', 'swarm', 'shielded', 'hive', 'boss', 'octopus', 'elite'] as const;
export type EnemyKind = (typeof ENEMY_KINDS)[number];
export type WaveKind = 'walker' | 'runner' | 'weaver' | 'tank'; // spawned by quota; 'swarm' comes in groups

export interface EnemyConfig {
  hp: number;
  speed: number;
  contact: number;
  xp: number;
  radius: number; // [code]
  heavy: boolean; // not pushed around by the crowd
}

export const ENEMIES: Record<EnemyKind, EnemyConfig> = {
  walker: { hp: 10, speed: 2, contact: 4, xp: 1, radius: 0.45, heavy: false },
  runner: { hp: 6, speed: 5.5, contact: 3, xp: 1, radius: 0.35, heavy: false },
  weaver: { hp: 15, speed: 3, contact: 5, xp: 2, radius: 0.45, heavy: false },
  tank: { hp: 80, speed: 1.5, contact: 9, xp: 5, radius: 0.8, heavy: false },
  swarm: { hp: 5, speed: 6, contact: 3, xp: 1, radius: 0.35, heavy: false },
  // Miniboss and boss HP comes from MINIBOSS_WAVES and BOSS. Their speeds are [code].
  shielded: { hp: 0, speed: 2.5, contact: 12, xp: 0, radius: 1.2, heavy: true },
  hive: { hp: 0, speed: 1.2, contact: 8, xp: 0, radius: 1.5, heavy: true },
  octopus: { hp: 0, speed: 2.6, contact: 10, xp: 0, radius: 1.4, heavy: true },
  elite: { hp: 0, speed: 4.4, contact: 15, xp: 0, radius: 0.95, heavy: true }, // HP from SHARKS; all [code]
  boss: { hp: 0, speed: 2.9, contact: 0, xp: 0, radius: 2, heavy: true },
};

export const WEAVER = { sideSpeed: 4, frequency: 4 }; // [code]

export interface Wave {
  /** Enemies kept alive per player, before team scaling. */
  minimum: number;
  /** Seconds between spawn checks. */
  interval: number;
  mix: Partial<Record<WaveKind, number>>;
  /** Swarms crossing the screen during this wave: chance of each and how many tries. */
  swarm?: { chance: number; tries: number };
}

export const WAVE_SECONDS = 20;

/**
 * Vampire Survivors, Mad Forest: 30 one-minute waves squeezed into 10 minutes, one row per original
 * minute (https://vampire-survivors.fandom.com/wiki/Mad_Forest). The comment gives the original
 * "minimum / interval". Ours: minimums above 50 are flattened to 50 + 40% of the rest and dips are
 * raised to 30; intervals are at least 0.25 s; enemy types are mapped to our own kinds.
 */
export const WAVES: Wave[] = [
  { minimum: 20, interval: 1, mix: { walker: 1 } }, // 15 / 1.0
  { minimum: 30, interval: 1, mix: { walker: 1 } }, // 30 / 1.0
  { minimum: 40, interval: 0.5, mix: { walker: 12, runner: 1 }, swarm: { chance: 0.5, tries: 1 } }, // 50 / 0.5, 3 swarms; softened, players are at level 2-3
  { minimum: 40, interval: 0.25, mix: { walker: 1 }, swarm: { chance: 0.1, tries: 2 } }, // 40 / 0.25
  { minimum: 30, interval: 1, mix: { walker: 3, weaver: 1 }, swarm: { chance: 0.1, tries: 2 } }, // 30 / 1.0
  { minimum: 30, interval: 1, mix: { walker: 6, tank: 1 } }, // 10 / 1.0
  { minimum: 30, interval: 0.5, mix: { walker: 6, tank: 1 }, swarm: { chance: 0.1, tries: 2 } }, // 20 / 0.5
  { minimum: 45, interval: 0.5, mix: { walker: 12, runner: 1, tank: 1 }, swarm: { chance: 0.8, tries: 2 } }, // 80 / 0.5, 6 swarms; softened, most bot runs ended here
  { minimum: 50, interval: 1.5, mix: { walker: 1 }, swarm: { chance: 0.8, tries: 2 } }, // 100 / 1.5, 3 swarms; softened
  { minimum: 30, interval: 0.5, mix: { walker: 4, runner: 1 }, swarm: { chance: 0.7, tries: 2 } }, // 30 / 0.5, 3 swarms
  { minimum: 30, interval: 0.5, mix: { walker: 4, tank: 1 } }, // 10 / 0.5
  { minimum: 110, interval: 0.25, mix: { walker: 1 }, swarm: { chance: 0.1, tries: 2 } }, // 300 / 0.1; softened
  { minimum: 30, interval: 0.25, mix: { weaver: 1 }, swarm: { chance: 0.1, tries: 2 } }, // 20 / 0.25
  { minimum: 90, interval: 0.5, mix: { weaver: 1, walker: 2 }, swarm: { chance: 0.7, tries: 4 } }, // 150 / 0.5
  { minimum: 30, interval: 0.25, mix: { walker: 5, runner: 1 } }, // 20 / 0.1
  { minimum: 70, interval: 0.25, mix: { weaver: 2, runner: 1, walker: 3, tank: 1 } }, // 100 / 0.1
  { minimum: 70, interval: 0.25, mix: { walker: 6, tank: 1 } }, // 100 / 0.1
  { minimum: 30, interval: 1, mix: { walker: 3, tank: 1 } }, // 20 / 1.0
  { minimum: 54, interval: 0.5, mix: { walker: 5, tank: 1 } }, // 60 / 0.5
  { minimum: 70, interval: 0.5, mix: { walker: 5, tank: 1 } }, // 100 / 0.5
  { minimum: 70, interval: 0.25, mix: { walker: 10, runner: 1, tank: 1 }, swarm: { chance: 0.7, tries: 4 } }, // 100 / 0.1
  { minimum: 150, interval: 0.25, mix: { walker: 1 } }, // 300 / 0.1
  { minimum: 110, interval: 0.25, mix: { walker: 8, tank: 1 } }, // 200 / 0.1
  { minimum: 150, interval: 0.25, mix: { walker: 8, tank: 1 } }, // 300 / 0.1
  { minimum: 150, interval: 0.25, mix: { walker: 8, tank: 1 } }, // 300 / 0.1
  { minimum: 70, interval: 0.25, mix: { weaver: 3, tank: 1 } }, // 100 / 0.1
  { minimum: 90, interval: 0.25, mix: { walker: 3, weaver: 2, tank: 1 } }, // 150 / 0.1
  { minimum: 150, interval: 0.25, mix: { walker: 8, weaver: 2, tank: 1 }, swarm: { chance: 1, tries: 5 } }, // 300 / 0.1
  { minimum: 150, interval: 0.25, mix: { walker: 10, runner: 1, weaver: 3 } }, // 300 / 0.1
  { minimum: 150, interval: 0.25, mix: { walker: 10, runner: 1, weaver: 5 }, swarm: { chance: 1, tries: 5 } }, // 300 / 0.1
];

/** Wave enemy HP multiplier, growing linearly from start to end over the 10 minutes. */
export const ENEMY_HP_GROWTH = { start: 1, end: 2.25 };

export const SPAWN = {
  capPerPlayer: 160, // [code] the original allows 300 for its single player, on a larger screen
  capTotal: 500, // [code]
  /**
   * Wave minimum per player for 1..6 living players. Small teams have less overlapping fire, and in big
   * teams everyone sees the others' crowd too. The total still grows with every player.
   */
  teamShare: [0.75, 0.8, 0.8, 0.78, 0.74, 0.7],
  overflow: 1.25, // [code] trickle above the minimum stops at this multiple of it
  refillShare: 0.35, // [code] at most this share of the minimum appears per check
  swarmSize: 12, // [code] the original group size is not published
  swarmLife: 12, // [code]
  ringMin: 21.5, // [code] just outside the visible area
  ringMax: 25,
  relocateBeyond: 27, // [code] stragglers farther than this from everyone reappear ahead of the nearest player
  maxGems: 800, // [code] beyond this, new XP is added to an existing gem
};

/** Health packs: only the player who touches one is healed; not collectable at full HP. */
export const PACKS = {
  small: { heal: 0.1, radius: 0.3 }, // heal = share of the collector's max HP, radius [code]
  large: { heal: 0.5, radius: 0.5 },
  dropChance: 0.005, // small pack, per normal wave enemy
};
export type PackKind = 'small' | 'large';

/**
 * How often a chest gives an item: its weight against the weights of all items that are not maxed yet.
 * Both a single item and a whole color must get rarer in this order (Yusuf), so check after moving items between colors.
 */
export const RARITIES = {
  blue: { weight: 20, glow: '#4aa3ff' },
  green: { weight: 17, glow: '#5fd16a' },
  purple: { weight: 8, glow: '#a56bff' },
  pink: { weight: 7, glow: '#ff6ec7' },
  red: { weight: 2.5, glow: '#ff4d4d' },
} as const;

/** Chest items, with Vampire Survivors values. step = change per level. */
export const ITEMS = {
  damage: { label: 'Bum', text: '+%5 hasar', step: 0.05, max: 3, rarity: 'purple' },
  cooldown: { label: 'Dune', text: '-%5 bekleme', step: -0.05, max: 3, rarity: 'purple' },
  area: { label: 'Zil', text: '+%7 alan', step: 0.07, max: 3, rarity: 'pink' },
  shotSpeed: { label: 'Yelkenli', text: '+%10 mermi hızı', step: 0.1, max: 5, rarity: 'blue' },
  duration: { label: 'Fener', text: '+%10 süre', step: 0.1, max: 3, rarity: 'green' },
  amount: { label: 'Gülleler', text: '+1 mermi', step: 1, max: 1, rarity: 'red' },
  armor: { label: 'Zırh', text: 'alınan hasar -1', step: 1, max: 3, rarity: 'purple' },
  health: { label: 'Can', text: '+%10 maksimum can', step: 0.1, max: 5, rarity: 'green' },
  speed: { label: 'Hareket hızı', text: '+%5 hız', step: 0.05, max: 3, rarity: 'green' },
  pickup: { label: 'Toplama mesafesi', text: '+%20 mesafe', step: 0.2, max: 2, rarity: 'blue' },
  regen: { label: 'Balık Çorbası', text: 'saniyede +%0,5 can', step: 0.005, max: 3, rarity: 'blue' }, // share of max HP per second, a little every tick; not a Vampire Survivors value
  // The five below are our own ideas and numbers.
  treasure: { label: 'Define Haritası', text: '+%10 altın, en yakın sandığı gösterir', step: 0.1, max: 2, rarity: 'purple' },
  thorns: { label: 'Kirpi Balığı', text: 'değen düşmana 8 hasar, onu iter', step: 8, max: 3, push: 0.6, rarity: 'blue' }, // to everything touching, each time contact hurts
  crit: { label: 'Pusula', text: '+%8 ihtimalle 2 kat hasar', step: 0.08, max: 3, rarity: 'purple' }, // per hit; poison does not count
  rage: { label: 'Rom', text: 'can yarının altındayken +%7 hasar', step: 0.07, max: 3, rarity: 'blue' },
  revive: { label: 'Can Yeleği', text: 'ölünce bir kez yarım canla kalkarsın', step: 1, max: 1, rarity: 'red' },
} as const;
export const CRITS_SHOWN = 6; // [code] doubled hits drawn per player and tick
/** The life vest: share of max HP it leaves, seconds nothing hurts after it, and how far it throws normal enemies back. */
export const REVIVE = { hp: 0.5, safeSeconds: 2, radius: 4, push: 3 }; // [code]
export type ItemId = keyof typeof ITEMS;
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const EXPECTED_ITEMS = 20; // per player by 10:00; used by --start-at

export const GOLD = {
  perEnemy: 1, // from every wave enemy (Yusuf's rule)
  mergeDistance: 1.5, // [code] gold landing this close to other gold is added to it
  maxCoins: 300, // [code] on the whole map
  pileValue: 5,
  pilesPerMinute: 3, // per living player
  minDistance: 10, // [code] piles appear this far from the player they are meant for
  maxDistance: 30, // [code]
};

export const CHESTS = {
  perPlayer: 12,
  dropEvery: 60, // seconds; then the next enemy that dies leaves a free chest, one per player
  firstPrice: 10, // personal; only map chests raise it
  priceStep: 40, // a player kills ~80 enemies in the first minute, ~3000 in a run
  openRange: 1.2, // [code]
  minFromCentre: 12, // [code]
  minSpacing: 10, // [code]
};

/** Powers dropped by normal enemies. weight = relative drop chance. */
export const POWERS = {
  freeze: { label: 'Donmuş Saat', weight: 2, radius: 25, seconds: 7 },
  magnet: { label: 'Mıknatıs', weight: 2 },
  clear: { label: 'Arınma', weight: 1, radius: 25 },
} as const;
export type PowerId = keyof typeof POWERS;
export const POWER_IDS = Object.keys(POWERS) as PowerId[];
/** 8 powers per player in a run, over the ~4000 enemies that die per player once items and powers help. */
export const POWER_DROP_CHANCE = 8 / 4000;
export const POWER_RADIUS = 0.5; // [code]

export const MINIBOSS = {
  xpShare: 0.3, // [code] its red gem, as a share of the XP the current level needs
  bigTeamSize: 4, // from this many players on, two minibosses come at once
  shieldTurnRate: (75 * Math.PI) / 180, // [code] rad/s
  hiveInterval: 2,
  hiveCount: 3,
  /** [code] The octopus stays this far from its target and lobs ink that slows whoever stands in it. */
  keepDistance: { near: 7, far: 10 },
  ink: { every: 3, windup: 0.6, flight: 1.1, balls: 3, spread: 4, radius: 2.2, damage: 12, seconds: 5, slow: 0.55 },
};

export const MINIBOSS_WAVES: { at: number; kind: 'shielded' | 'hive' | 'octopus'; hp: number }[] = [
  { at: 180, kind: 'shielded', hp: 1400 },
  { at: 300, kind: 'hive', hp: 2500 },
  { at: 360, kind: 'octopus', hp: 3000 },
  { at: 420, kind: 'shielded', hp: 3400 },
  { at: 540, kind: 'hive', hp: 4700 },
];

/** Some of the normal enemies come as elites, in another color. hp, contact, xp and gold multiply the normal values; all [code]. */
export const ELITE = { from: 240, chance: 0.1, hp: 5, contact: 2, xp: 3, gold: 5, packChance: 0.1 };

/** Miniboss kind 'elite', the shark with a chest: one that runs after the players, at the half minutes between the minibosses; it leaves a free chest. */
export const SHARKS = { from: 270, every: 60, until: 570, hp: { start: 800, end: 2400 } }; // hp [code], linear over from..until

export const BOSS = {
  hpPerPlayer: 12000, // for a fight of about 1.5 min plus the minute in the water; bots arrive at level ~20 with about 20 items
  arenaRadius: 20,
  playerRing: 12, // [code] where players are placed when the fight starts
  returnHpRatio: 0.5,
  charge: { every: 7, windup: 0.8, damage: 25, speed: 24, duration: 0.7 }, // speed, duration [code]
  /** Two rings waveGap apart, the second aimed between the bullets of the first. */
  ring: { every: 4.5, count: 18, waves: 2, waveGap: 0.5, damage: 8, speed: 5.5, radius: 0.35 }, // radius [code]
  /** [code] Jumps onto where a player stands when it crouches; 1.4 s to walk 4 u away takes 0.75 s. */
  leap: { every: 11, crouch: 0.5, flight: 0.9, radius: 3.5, damage: 25, ringPause: 0.8 },
  summon: { every: 20, perPlayer: 4 },
  /**
   * At half its HP the boss jumps into the water above the arena, cannot be hurt and fires for a minute, then leaps
   * back and does everything haste times as fast. look = share of half a screen the camera moves up meanwhile.
   */
  water: {
    at: 0.5, seconds: 60, haste: 1.3, damage: 6, // haste, damage [code]
    dive: 0.9, y: -24, muzzle: 2, drift: 8, driftPeriod: 20, rest: 1.3, look: 0.5, // [code]
    radius: { hostile: 0.35, pearl: 0.4, needle: 0.28 }, // [code]
  },
  enrage: { after: 180, every: 10, step: 0.1 },
};

/** Level-ups the doc expects by 10:00; used by --start-at to hand out weapons. */
export const EXPECTED_LEVEL_UPS = 14;
