import { Client, type Room } from '@colyseus/sdk';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createGameServer } from '../src/server/gameServer.ts';
import { CHARACTERS, DT, PLAYER } from '../src/shared/config.ts';
import { COORD_SCALE, ROOM_NAME, type Snapshot, type TeamMessage } from '../src/shared/protocol.ts';

const PORT = 26571;
const server = createGameServer({ greet: false });

beforeAll(() => server.listen(PORT));
afterAll(() => server.gracefullyShutdown(false));

interface Peer {
  room: Room;
  team?: TeamMessage;
  snap?: Snapshot;
}

async function join(name: unknown): Promise<Peer> {
  const room = await new Client(`http://localhost:${PORT}`).joinOrCreate(ROOM_NAME, { name });
  const peer: Peer = { room };
  room.onMessage('team', (m: TeamMessage) => (peer.team = m));
  room.onMessage('snap', (m: Snapshot) => (peer.snap = m));
  room.send('hello');
  return peer;
}

async function until(check: () => unknown, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out: ${check}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('lobby, start by host only, server-side movement, and a drop mid-run', async () => {
  const a = await join('  Ada  ');
  const b = await join(42);
  await until(() => a.team?.players.length === 2 && b.team);
  expect(a.team!.hostId).toBe(a.room.sessionId);
  expect(a.team!.players.map((p) => p.name)).toEqual(['Ada', 'Oyuncu']);

  b.room.send('profile', { character: 'alchemist' });
  b.room.send('profile', { character: '__proto__' });
  await until(() => a.team!.players[1]!.character === 'alchemist');

  b.room.send('start');
  await new Promise((r) => setTimeout(r, 150));
  expect(a.team!.inGame).toBe(false);

  a.room.send('start');
  await until(() => a.snap && b.snap && a.team!.inGame);

  const startX = a.snap!.players[0]!;
  a.room.send('input', [100, 0]); // clamped to walking speed
  const tick = a.snap!.tick;
  await until(() => a.snap!.tick >= tick + 20);
  const moved = (a.snap!.players[0]! - startX) / COORD_SCALE;
  const allowed = PLAYER.speed * CHARACTERS.guardian.speed * DT * (a.snap!.tick - tick); // the poll may see a tick more than 20
  expect(moved).toBeGreaterThan(allowed * 0.7);
  expect(moved).toBeLessThan(allowed + 0.05);
  a.room.send('input', 'garbage');
  a.room.send('choose', { evil: true });

  // A run in progress takes no new players.
  const late = await join('Late');
  expect(late.room.roomId).not.toBe(a.room.roomId);
  await late.room.leave();

  await b.room.leave();
  await until(() => a.team!.players.length === 1);
  await a.room.leave();
});
