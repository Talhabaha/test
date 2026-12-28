import type { BaseWeaponId, CharacterId, EnemyKind, ItemId, PackKind, PowerId, WeaponId } from '../../shared/config.ts';
import type { GemKind, LANDINGS, SHOT_LOOKS } from '../../shared/protocol.ts';

export interface OwnedWeapon {
  id: WeaponId;
  level: number;
  /** Seconds until the next shot. */
  timer: number;
  /** Only for weapons that circle the player. */
  spin?: Spin;
  /** Weapon that went into this one and keeps working. */
  keeps?: OwnedWeapon;
  /** Only for pelicans and storks. */
  birds?: Bird[];
}

export interface Bird {
  /** The point on the ground it is above. */
  x: number;
  y: number;
  height: number;
  /** Direction it flies in; at rest the one its player faces. */
  angle: number;
  /** The stork, while it has the net. */
  carrying: boolean;
  state: 'rest' | 'out' | 'back';
  /** The stork, on a dive without its net. */
  diving?: boolean;
  /** Seconds since it set off or turned back. */
  time: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  target?: Enemy;
}

export interface Spin {
  angle: number;
  clock: number;
  out: boolean;
  /** When each circling body may hit each enemy again, by enemy id and body, on this clock. */
  rehit: Map<string, number>;
}

export type PlayerStatus = 'up' | 'down' | 'dead';

export interface Player {
  id: string;
  name: string;
  character: CharacterId;
  connected: boolean;
  x: number;
  y: number;
  inputX: number;
  inputY: number;
  /** Last movement direction, radians. */
  facing: number;
  hp: number;
  maxHp: number;
  status: PlayerStatus;
  hurtTimer: number;
  bleedOut: number;
  reviveProgress: number;
  revivesUsed: number;
  /** The life vest was used; there is one per run. */
  revived: boolean;
  /** Seconds left in which nothing hurts. */
  safe: number;
  weapons: OwnedWeapon[];
  items: Partial<Record<ItemId, number>>;
  gold: number;
  /** Times they can still ask for other level-up cards. */
  rerolls: number;
  /** Map chests opened, which sets this player's next price. */
  chestsOpened: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  /** A tougher version of a normal enemy, in another color; see ELITE. */
  elite: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  age: number;
  facing: number;
  /** Drops XP and maybe a health pack. False for enemies made by the hive or the boss. */
  loot: boolean;
  /** Player whose spawn budget this enemy uses. */
  owner: string | null;
  /** Seconds the hit still shows; below 0 the pause before the next flash. */
  hit: number;
  /** Being thrown back: direction and what is left of the way. */
  push?: { x: number; y: number; left: number };
  /** Seconds until it can be thrown back again. */
  steady: number;
  /** Hive: until the next walkers. Octopus: until the next throw. */
  spawnTimer: number;
  /** Seconds left standing still. */
  frozen: number;
  /** Whose net it lies under, which holds it; null when free. Minibosses and the boss are never held. */
  net: string | null;
  /** Seconds left walking slower. */
  wet: number;
  poison?: { left: number; next: number; damage: number; by: string };
  /** Way around a house block while touching one: 1, -1, or 0 when free. */
  slide: number;
  /** Minibosses only: who earned a share of the chest. */
  damagedBy: Set<string>;
}

export interface Shot {
  id: number;
  hostile: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  damage: number;
  /** How far a hit throws an enemy back, u. */
  push?: number;
  /** Poison damage per tick it leaves in what it hits. */
  poison?: number;
  owner: string;
  look: (typeof SHOT_LOOKS)[number];
  /** Enemies already hit, for shots that fly through; others stop at the first. */
  pierced?: Set<number>;
  gravity?: number;
  /** Flies out to a point and back to wherever its owner is by then, on a slight curve, instead of straight. */
  boomerang?: { time: number; out: number; back: number; fromX: number; fromY: number; tipX: number; tipY: number; bend: number; returning: boolean };
}

export interface Zone {
  id: number;
  kind: 'oil' | 'inferno' | 'ink' | 'net' | 'stork';
  x: number;
  y: number;
  radius: number;
  life: number;
  /** Seconds to the next damage, and between two. */
  tick: number;
  every: number;
  damage: number;
  owner: string;
  /** Size and seconds the stork's net began with; it shrinks from there. */
  start?: { radius: number; life: number };
}

/** A bottle or barrel in the air; becomes its zone where it lands. */
export interface Thrown {
  fromX: number;
  fromY: number;
  /** Seconds in the air so far, and in all. */
  time: number;
  flight: number;
  zone: Zone & { kind: Exclude<Zone['kind'], 'stork'> };
}

/** Something that flies to a player once they are close. */
export interface Attracted {
  id: number;
  x: number;
  y: number;
  /** Player it is flying to. */
  target: string | null;
  speed: number;
}

export interface Gem extends Attracted {
  kind: GemKind;
  xp: number;
}

export interface Coin extends Attracted {
  value: number;
}

export interface Chest {
  x: number;
  y: number;
  /** Null for a map chest that costs gold; for a free one, the players it rewards, or whoever opens it. */
  eligible: Set<string> | 'opener' | null;
}

export interface Power {
  x: number;
  y: number;
  kind: PowerId;
}

/** An item received this step, for the notice on that player's screen. */
export interface Gain {
  player: string;
  item: ItemId;
  level: number;
  /** The chest it came from. */
  x: number;
  y: number;
}

export interface Pack {
  x: number;
  y: number;
  kind: PackKind;
}

export interface Choice {
  cards: BaseWeaponId[];
  picked: number | null;
}

export interface Boss {
  enemy: Enemy;
  state: 'walk' | 'windup' | 'charge' | 'crouch' | 'leap' | 'dive' | 'water';
  /** Cannot be hurt: from half HP until it is back from the water. */
  safe: boolean;
  /** Set once it has been in the water: seconds there, until the next volley, volleys of this pattern, gap in the last wall. */
  water?: { time: number; next: number; volley: number; gap: number };
  stateTimer: number;
  chargeTimer: number;
  ringTimer: number;
  /** Which ring of a volley comes next, and the angle the volley started at. */
  ringWave: number;
  ringAngle: number;
  leapTimer: number;
  /** Where the current leap starts and lands. */
  leap: { fromX: number; fromY: number; x: number; y: number };
  summonTimer: number;
  dirX: number;
  dirY: number;
  chargeHits: Set<string>;
}

/** Short-lived visual events of the current step: what happened and where. */
export type Effect =
  | { kind: 'arc'; x: number; y: number; angle: number; radius: number; storm: boolean }
  | { kind: 'bolt'; x: number; y: number }
  | { kind: 'crit'; x: number; y: number; by: string }
  | { kind: 'kill'; x: number; y: number; enemy: EnemyKind; elite: boolean; angle: number }
  | { kind: 'land'; x: number; y: number; radius: number; what: (typeof LANDINGS)[number] }
  | { kind: 'chest'; x: number; y: number; free: boolean }
  | { kind: 'burst'; x: number; y: number; radius: number; power: PowerId }
  | { kind: 'jump'; x: number; y: number; toX: number; toY: number };
