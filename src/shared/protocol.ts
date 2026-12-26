import type { BaseWeaponId, CharacterId, ItemId, WeaponId } from './config.ts';

export const ROOM_NAME = 'survivors';

/** Client to server. Everything is re-validated on the server. */
export interface ClientMessages {
  /** Asks for the current lobby state; sent once the client is listening. */
  hello: null;
  profile: { name?: string; character?: CharacterId };
  start: null;
  /** Movement direction [x, y], sent only when it changes. */
  input: [number, number];
  /** Whether this client's screen is taller than wide, which turns the area it is sent. */
  portrait: boolean;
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
    items: [id: ItemId, level: number][];
  }[];
}

/** World coordinates are sent as integers: round(u * COORD_SCALE). */
export const COORD_SCALE = 50;

export const PLAYER_STATUS = ['up', 'down', 'dead'] as const;
export const ENEMY_STRIDE = 4;
export const ENEMY_HIT_FLAG = 16;
export const ENEMY_FROZEN_FLAG = 32;
export const SHOT_STRIDE = 5;
export const SHOT_LOOKS = ['spark', 'hostile', 'knife', 'axe', 'ring', 'blade'] as const;
export const ZONE_STRIDE = 5;
export const GEM_STRIDE = 3;
export const PACK_STRIDE = 3;
export const COIN_STRIDE = 3;
export const CHEST_STRIDE = 3;
export const POWER_STRIDE = 3;
export const FLAME_STRIDE = 2;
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
  /** id, kind index (+ ENEMY_HIT_FLAG when just hit, + ENEMY_FROZEN_FLAG), x, y */
  enemies: number[];
  /** All minibosses, also off screen: id, x, y, hp, maxHp, facing * 100 */
  minibosses: number[];
  /** Shots and things circling a player: id, index in SHOT_LOOKS, x, y, radius */
  shots: number[];
  /** id, 0 oil / 1 inferno / 2 aura, x, y, radius */
  zones: number[];
  /** id, x, y */
  gems: number[];
  /** x, y, 0 small / 1 large */
  packs: number[];
  /** Gold piles: id, x, y */
  coins: number[];
  /** x, y, 0 map chest / 1 miniboss chest (those also off screen) */
  chests: number[];
  /** x, y, index in POWER_IDS */
  powers: number[];
  /** Players breathing fire: index in players, direction * 100 */
  flames: number[];
  self?: {
    gold: number;
    /** What the next map chest costs this player. */
    price: number;
    /** Nearest map chest, once it is affordable. */
    chest?: [x: number, y: number];
    /** Items received this tick, with their new level. */
    gains: [id: ItemId, level: number][];
  };
  /** ['arc', x, y, angle * 100, radius] | ['bolt', x, y] | ['jump', x, y, toX, toY] | ['burst', x, y, radius, index in POWER_IDS] */
  effects: [kind: 'arc' | 'bolt' | 'jump' | 'burst', ...values: number[]][];
  boss?: { x: number; y: number; hp: number; maxHp: number; state: 'walk' | 'windup' | 'charge'; angle: number };
  /** This client's level-up cards; level is the level the weapon would reach. */
  choice?: { cards: [id: BaseWeaponId, level: number][]; picked: number | null };
  /** Seconds left to choose, while phase is 'levelup'. */
  choiceLeft?: number;
}
