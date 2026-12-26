import { schema, t, type SchemaType } from "@colyseus/schema";
import { MAX_HP, SAFE_RADIUS_START, type Action, type Mode, type Phase } from "../shared/constants.ts";

export const Player = schema(
  {
    name: t.string().default(""),
    slot: t.uint8().default(0), // 0..maxPlayers-1, selects color and spawn point
    x: t.float32().default(0),
    y: t.float32().default(0),
    aim: t.float32().default(0),
    hp: t.uint8().default(MAX_HP),
    action: t.string<Action>().default("idle"),
    // Server-only simulation data, never sent to clients.
    vx: t.number().noSync().default(0),
    vy: t.number().noSync().default(0),
    inputX: t.number().noSync().default(0),
    inputY: t.number().noSync().default(0),
    attackHeld: t.boolean().noSync().default(false),
    shieldHeld: t.boolean().noSync().default(false),
    // Latched presses: survive until the next tick even if released before it.
    attackPressed: t.boolean().noSync().default(false),
    rollPressed: t.boolean().noSync().default(false),
    actionTime: t.number().noSync().default(0), // s left in attack or roll
    attackCooldown: t.number().noSync().default(0),
    rollCooldown: t.number().noSync().default(0),
    rollX: t.number().noSync().default(0),
    rollY: t.number().noSync().default(0),
  },
  "Player",
);
export type Player = SchemaType<typeof Player>;

export const ArenaState = schema(
  {
    mode: t.string<Mode>().default("ffa"),
    phase: t.string<Phase>().default("waiting"),
    secondsLeft: t.uint8().default(0),
    safeRadius: t.float32().default(SAFE_RADIUS_START), // px, shrinks late in the round
    players: t.map(Player),
    winner: t.string().default(""), // set when phase is "ended"; empty means a draw
    timeLeft: t.number().noSync().default(0),
  },
  "ArenaState",
);
export type ArenaState = SchemaType<typeof ArenaState>;
