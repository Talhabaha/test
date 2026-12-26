import type { BaseWeaponId, CharacterId, EnemyKind, ItemId, PackKind, PowerId, WeaponId } from '../../shared/config.ts';
import type { SHOT_LOOKS } from '../../shared/protocol.ts';

export interface OwnedWeapon {
  id: WeaponId;
  level: number;
  /** Seconds until the next shot. */
  timer: number;
  /** Only for weapons that circle the player. */
  spin?: Spin;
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
  weapons: OwnedWeapon[];
  items: Partial<Record<ItemId, number>>;
  gold: number;
  /** Map chests opened, which sets this player's next price. */
  chestsOpened: number;
  /** Seconds of fire breath left. */
  flame: number;
  flameTick: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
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
  hit: boolean;
  spawnTimer: number;
  /** Seconds left standing still. */
  frozen: number;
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
  owner: string;
  look: (typeof SHOT_LOOKS)[number];
  /** Enemies already hit, for shots that fly through; others stop at the first. */
  pierced?: Set<number>;
  gravity?: number;
  /** Circles its owner while moving outward, instead of flying straight. */
  spiral?: { angle: number; distance: number; turnRate: number; speed: number };
}

export interface Zone {
  id: number;
  kind: 'oil' | 'inferno';
  x: number;
  y: number;
  radius: number;
  life: number;
  tick: number;
  damage: number;
  owner: string;
  targetX: number;
  targetY: number;
  /** Which of its owner's burning areas this is. */
  slot: number;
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
  state: 'walk' | 'windup' | 'charge';
  stateTimer: number;
  chargeTimer: number;
  ringTimer: number;
  summonTimer: number;
  dirX: number;
  dirY: number;
  chargeHits: Set<string>;
}

/** Short-lived visual events of the current step: what happened and where. */
export type Effect =
  | { kind: 'arc'; x: number; y: number; angle: number; radius: number }
  | { kind: 'bolt'; x: number; y: number }
  | { kind: 'burst'; x: number; y: number; radius: number; power: PowerId }
  | { kind: 'jump'; x: number; y: number; toX: number; toY: number };
