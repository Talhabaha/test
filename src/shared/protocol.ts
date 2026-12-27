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
  /** Other level-up cards instead of the ones shown. */
  reroll: null;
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
export const ENEMY_WET_FLAG = 64;
export const ENEMY_POISON_FLAG = 128;
/** A normal enemy with more HP, drawn in its own colors. */
export const ENEMY_ELITE_FLAG = 256;
export const SHOT_STRIDE = 5;
export const SHOT_LOOKS = ['spark', 'hostile', 'knife', 'axe', 'ring', 'goldring', 'kurcer', 'pearl', 'needle'] as const;
export const ZONE_STRIDE = 6;
export const THROWN_STRIDE = 7;
/** What lands: the last value of a 'land' effect; bottle, barrel, ink ball and net are also the kinds in thrown. */
export const LANDINGS = ['oil', 'inferno', 'boss', 'water', 'ink', 'net', 'peck'] as const;
export const BIRD_STRIDE = 7;
export const GEM_STRIDE = 4;
export const GEM_KINDS = ['normal', 'elite', 'miniboss'] as const;
export type GemKind = (typeof GEM_KINDS)[number];
export const PACK_STRIDE = 3;
export const COIN_STRIDE = 3;
export const CHEST_STRIDE = 3;
export const POWER_STRIDE = 3;
export const PLAYER_STRIDE = 7;
export const MINIBOSS_STRIDE = 8;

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
  /** id, kind index (+ ENEMY_HIT_FLAG when just hit, + ENEMY_FROZEN_FLAG, + ENEMY_WET_FLAG, + ENEMY_POISON_FLAG, + ENEMY_ELITE_FLAG), x, y */
  enemies: number[];
  /** All minibosses and elites, also off screen: id, x, y, hp, maxHp, facing * 100, kind index, % of the octopus's throw prepared */
  minibosses: number[];
  /** Shots and things circling a player: id, index in SHOT_LOOKS, x, y, radius */
  shots: number[];
  /** id, 0 oil / 1 inferno / 2 aura / 3 ink / 4 net / 5 stork's net, x, y, radius, seconds left * 10 (0 for the aura) */
  zones: number[];
  /** Bottles, barrels, ink balls and nets in the air: id, index in LANDINGS, from x, y, to x, y, % of the flight done */
  thrown: number[];
  /** Birds of the players: id, 0 pelican / 1 stork, x, y on the ground, height, angle it flies * 100, 1 while it carries a net */
  birds: number[];
  /** id, x, y, index in GEM_KINDS */
  gems: number[];
  /** x, y, 0 small / 1 large */
  packs: number[];
  /** Gold: id, x, y */
  coins: number[];
  /** x, y, 0 costs gold / 1 free (a miniboss's also off screen) */
  chests: number[];
  /** x, y, index in POWER_IDS */
  powers: number[];
  self?: {
    gold: number;
    /** What the next map chest costs this player. */
    price: number;
    /** Nearest map chest, once it is affordable; with the treasure map always, until the boss. */
    chest?: [x: number, y: number];
    /** Items received this tick: new level, and the place of the chest. */
    gains: [id: ItemId, level: number, x: number, y: number][];
  };
  /**
   * ['arc', x, y, angle * 100, radius, 0 chain / 1 storm whip, a full turn] | ['bolt', x, y] | ['crit', x, y] | ['jump', x, y, toX, toY] | ['burst', x, y, radius, index in POWER_IDS]
   * | ['kill', x, y, kind index (+ ENEMY_ELITE_FLAG), angle it was thrown * 100] | ['land', x, y, radius, index in LANDINGS] | ['chest', x, y, 0 paid / 1 free]
   */
  effects: [kind: 'arc' | 'bolt' | 'jump' | 'burst' | 'kill' | 'land' | 'chest' | 'crit', ...values: number[]][];
  boss?: {
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    state: 'walk' | 'windup' | 'charge' | 'crouch' | 'leap' | 'dive' | 'water';
    angle: number;
    hit: boolean;
    /** Cannot be hurt right now. */
    safe: boolean;
    /** While crouching, leaping and diving (radius 0): where it lands, % of the whole warning gone, % of the flight done. */
    leap?: { x: number; y: number; radius: number; warning: number; air: number };
  };
  /** This client's level-up cards; level is the level the weapon would reach. */
  choice?: { cards: [id: BaseWeaponId, level: number][]; picked: number | null; rerolls: number };
  /** Seconds left to choose, while phase is 'levelup'. */
  choiceLeft?: number;
}
