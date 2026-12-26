import { boot, type ColyseusTestServer } from "@colyseus/testing";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { ARENA_WIDTH, MAX_HP, MAX_PLAYERS, ROOM_NAME, type InputMessage } from "../src/shared/constants.ts";
import type { ArenaRoom } from "../src/server/ArenaRoom.ts";
import { createServer } from "../src/server/app.ts";

let server: ColyseusTestServer;
beforeAll(async () => {
  server = await boot(createServer(), 2599);
});
afterEach(() => server.cleanup());
afterAll(() => server.shutdown());

const NONE: InputMessage = { dx: 0, dy: 0, aim: 0, attack: false, shield: false, roll: false };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

it("synchronizes server-computed movement to every client and hides internals", async () => {
  const room = await server.createRoom<ArenaRoom>(ROOM_NAME);
  const a = await server.connectTo(room, { name: "Ada" });
  const b = await server.connectTo(room, { name: "Baha" });
  await sleep(150);
  expect(room.state.phase).toBe("playing");
  const before = b.state.players.get(a.sessionId)!.x;
  a.send("input", { ...NONE, dx: -1 });
  await sleep(400);
  const seen = b.state.players.get(a.sessionId)!;
  expect(seen.x).toBeLessThan(before - 20);
  expect(seen.name).toBe("Ada");
  expect(Object.keys(seen.toJSON()).sort()).toEqual(["action", "aim", "hp", "name", "slot", "x", "y"]);
});

it("ignores attempts to send position, health or malformed input", async () => {
  const room = await server.createRoom<ArenaRoom>(ROOM_NAME);
  const a = await server.connectTo(room);
  await sleep(100);
  const x = room.state.players.get(a.sessionId)!.x;
  a.send("input", { ...NONE, x: 5, hp: 99 });
  a.send("input", "garbage");
  a.send("input", { ...NONE, dx: 1e9 });
  await sleep(200);
  const p = room.state.players.get(a.sessionId)!;
  expect(p.hp).toBe(MAX_HP);
  expect(p.x - x).toBeLessThan(400 * 0.4);
  expect(p.x).toBeLessThan(ARENA_WIDTH);
});

it("caps the room at MAX_PLAYERS and frees the place on leave", async () => {
  const room = await server.createRoom<ArenaRoom>(ROOM_NAME);
  const clients = [];
  for (let i = 0; i < MAX_PLAYERS; i++) clients.push(await server.connectTo(room));
  expect(new Set([...room.state.players.values()].map((p) => p.slot)).size).toBe(MAX_PLAYERS);
  await expect(server.connectTo(room)).rejects.toThrow();
  await clients[0]!.leave();
  await sleep(100);
  expect(room.state.players.size).toBe(MAX_PLAYERS - 1);
  await server.connectTo(room);
  expect(room.state.players.size).toBe(MAX_PLAYERS);
});
