export const SERVER_PORT = 2567;

/** Each mode is its own room type. A round starts with MIN_PLAYERS. */
export const MODES = {
  "1v1": { label: "1v1", maxPlayers: 2 },
  ffa: { label: "Free for all", maxPlayers: 6 },
} as const;
export type Mode = keyof typeof MODES;
export const MIN_PLAYERS = 2;
export const NAME_MAX_LENGTH = 16;

export const TICK_RATE = 30; // Hz, server simulation
export const PATCH_RATE_MS = 50; // state broadcast period
export const INPUT_RATE_MS = 33; // client sends at most this often, and only on change
export const MAX_MESSAGES_PER_SECOND = 60;

export const ARENA_WIDTH = 1200; // px
export const ARENA_HEIGHT = 800; // px
export const PLAYER_RADIUS = 22; // px

export const ACCELERATION = 1400; // px/s^2
export const DRAG = 3.5; // 1/s, terminal speed = ACCELERATION / DRAG = 400 px/s
export const WALL_RESTITUTION = 0.6;

export const MAX_HP = 5; // hits

export const ATTACK_REACH = 64; // px, from the attacker's center to the tip of the swing
export const ATTACK_HALF_ARC = Math.PI / 3; // rad, 120 degree swing
export const ATTACK_DURATION = 0.2; // s
export const ATTACK_COOLDOWN = 0.45; // s, from swing start to swing start
export const KNOCKBACK_SPEED = 450; // px/s, added to the target, or to the attacker on a block

export const SHIELD_HALF_ARC = Math.PI / 3; // rad, blocks hits from the front 120 degrees
export const SHIELD_SPEED_FACTOR = 0.5;

export const ROLL_SPEED = 800; // px/s
export const ROLL_DURATION = 0.3; // s
export const ROLL_COOLDOWN = 1.5; // s, from roll start to roll start

export const ROUND_SECONDS = 120;
// Late in the round a safe circle starts to shrink; leaving it eliminates. When the round
// time runs out, sudden death gives the survivors SUDDEN_DEATH_SECONDS more. After that
// everyone standing loses one hit point per HP_DRAIN_INTERVAL, all at once.
export const SHRINK_START = 105; // s after the round starts
export const SUDDEN_DEATH_SECONDS = 15;
export const SHRINK_SECONDS = ROUND_SECONDS - SHRINK_START + SUDDEN_DEATH_SECONDS; // ends as the drain starts
export const HP_DRAIN_INTERVAL = 1; // s
export const SAFE_RADIUS_START = Math.hypot(ARENA_WIDTH, ARENA_HEIGHT) / 2; // px, reaches the corners
export const SAFE_RADIUS_END = 150; // px
export const RESULT_SECONDS = 8;

export type Phase = "waiting" | "playing" | "suddenDeath" | "ended";

/** What a player is doing. Drives both the rules and the drawing. */
export type Action = "idle" | "attack" | "shield" | "roll" | "dead";

/** The only message a client sends: which controls are active and where the mouse aims. */
export interface InputMessage {
  dx: number;
  dy: number;
  aim: number; // rad, 0 = right, clockwise on screen
  attack: boolean;
  shield: boolean;
  roll: boolean;
}
