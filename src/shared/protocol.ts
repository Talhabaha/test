import type { BaseWeaponId, CharacterId, WeaponId } from './config.ts';

export const ROOM_NAME = 'survivors';

/** Client to server. Everything is re-validated on the server. */
export interface ClientMessages {
  /** Asks for the current lobby state; sent once the client is listening. */
  hello: null;
  profile: { name?: string; character?: CharacterId };
  start: null;
  /** Movement direction [x, y], sent only when it changes. */
  input: [number, number];
  /** Index of the chosen level-up card. */
  choose: number;
  /** Back to the lobby after a finished run. */
  lobby: null;
}

/** Slow-changing data, sent to everyone when it changes. */
export interface TeamMessage {
  hostId: string;
  inGame: boolean;
  players: {
    id: string;
    name: string;
    character: CharacterId;
    connected: boolean;
    weapons: [id: WeaponId, level: number][];
  }[];
}

/** World coordinates are sent as integers: round(u * COORD_SCALE). */
export const COORD_SCALE = 50;

export const PLAYER_STATUS = ['up', 'down', 'dead'] as const;
export const ENEMY_STRIDE = 4;
export const ENEMY_HIT_FLAG = 16;
export const SHOT_STRIDE = 4;
export const ZONE_STRIDE = 5;
export const GEM_STRIDE = 3;
export const PACK_STRIDE = 3;
export const PLAYER_STRIDE = 7;
export const MINIBOSS_STRIDE = 6;

/**
 * Sent to each client every tick, cut down to what that client can see.
 * Lists are flat number arrays to keep the message small:
 */
export interface Snapshot {
  phase: 'run' | 'levelup' | 'boss' | 'won' | 'lost';
  /** Simulation tick, for interpolation. */
  tick: number;
  clock: number;
  level: number;
  xp: number;
  xpNeeded: number;
  /** All players in team order: x, y, hp, maxHp, status, bleedOut s * 10, revive % */
  players: number[];
  /** Index in players of whoever the camera follows: yourself, or a teammate once you are dead. */
  view: number;
  /** id, kind index (+ ENEMY_HIT_FLAG when just hit), x, y */
  enemies: number[];
  /** All minibosses, also off screen: id, x, y, hp, maxHp, facing * 100 */
  minibosses: number[];
  /** id, hostile 0/1, x, y */
  shots: number[];
  /** id, 0 oil / 1 inferno, x, y, radius */
  zones: number[];
  /** id, x, y */
  gems: number[];
  /** x, y, 0 small / 1 large */
  packs: number[];
  /** ['arc', x, y, angle * 100, radius] | ['bolt', x, y] | ['jump', x, y, toX, toY] */
  effects: [kind: 'arc' | 'bolt' | 'jump', ...values: number[]][];
  boss?: { x: number; y: number; hp: number; maxHp: number; state: 'walk' | 'windup' | 'charge'; angle: number };
  /** This client's level-up cards; level is the level the weapon would reach. */
  choice?: { cards: [id: BaseWeaponId, level: number][]; picked: number | null };
  /** Seconds left to choose, while phase is 'levelup'. */
  choiceLeft?: number;
}
