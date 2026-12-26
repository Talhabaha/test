import { boot, type ColyseusTestServer } from "@colyseus/testing";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { ARENA_WIDTH, MAX_HP, MODES, type InputMessage } from "../src/shared/constants.ts";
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
  const room = await server.createRoom<ArenaRoom>("ffa");
  const a = await server.connectTo(room, { name: "Ada" });
  const b = await server.connectTo(room, { name: "Baha" });
  await sleep(150);
  expect(room.state.phase).toBe("playing");
  const before = b.state.players.get(a.sessionId)!.x;
  a.send("input", { ...NONE, dx: 1 });
  await sleep(400);
  const seen = b.state.players.get(a.sessionId)!;
  expect(seen.x).toBeGreaterThan(before + 20);
  expect(seen.name).toBe("Ada");
  expect(Object.keys(seen.toJSON()).sort()).toEqual(["action", "aim", "hp", "name", "slot", "x", "y"]);
});

it("ignores attempts to send position, health or malformed input", async () => {
  const room = await server.createRoom<ArenaRoom>("ffa");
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

it.each(Object.entries(MODES))("%s: caps the room and frees the place on leave", async (mode, { maxPlayers }) => {
  const room = await server.createRoom<ArenaRoom>(mode);
  const clients = [];
  for (let i = 0; i < maxPlayers; i++) clients.push(await server.connectTo(room));
  expect(room.state.mode).toBe(mode);
  expect(new Set([...room.state.players.values()].map((p) => p.slot)).size).toBe(maxPlayers);
  await expect(server.connectTo(room)).rejects.toThrow();
  await clients[0]!.leave();
  await sleep(100);
  expect(room.state.players.size).toBe(maxPlayers - 1);
  await server.connectTo(room);
  expect(room.state.players.size).toBe(maxPlayers);
});

it("matches players by mode", async () => {
  const a = await server.sdk.joinOrCreate("1v1");
  const b = await server.sdk.joinOrCreate("ffa");
  const c = await server.sdk.joinOrCreate("1v1");
  expect(c.roomId).toBe(a.roomId);
  expect(b.roomId).not.toBe(a.roomId);
  await expect(server.sdk.joinOrCreate("2v2")).rejects.toThrow();
});
