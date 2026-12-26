import type { BaseWeaponId, CharacterId, EnemyKind, PackKind, WeaponId } from '../../shared/config.ts';

export interface OwnedWeapon {
  id: WeaponId;
  level: number;
  /** Seconds until the next shot. */
  timer: number;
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
}

export interface Gem {
  id: number;
  x: number;
  y: number;
  xp: number;
  /** Player the gem is flying to. */
  target: string | null;
  speed: number;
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
  | { kind: 'jump'; x: number; y: number; toX: number; toY: number };
