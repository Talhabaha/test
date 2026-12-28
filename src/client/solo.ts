import { TestWorld } from '../server/sim/testWorld.ts';
import { World } from '../server/sim/world.ts';
import { buildSnapshot, loadout } from '../server/snapshot.ts';
import { CHARACTER_IDS, DT, type CharacterId } from '../shared/config.ts';
import type { ClientMessages, TeamMessage } from '../shared/protocol.ts';
import type { GameRoom } from './online.ts';
import { TestRoom } from './testRoom.ts';
import { measure } from './timing.ts';

const ID = 'solo';

/** Runs the server's rules inside the page for one player: no network, for trying the game from a link. */
class SoloRoom implements GameRoom {
  sessionId = ID;
  reconnectionToken = '';
  private readonly name: string;
  private readonly listeners = new Map<string, (message: never) => void>();
  private character: CharacterId = CHARACTER_IDS[0];
  private world: World | null = null;
  private portrait = false;
  private tick = 0;
  private lastTeam = '';
  private owed = 0;
  private last = performance.now();
  private readonly testRoom = new TestRoom({
    start: () => {
      this.world ??= new TestWorld(this.players());
      this.sendTeam();
    },
    leave: () => this.send('lobby', null),
    changed: () => this.sendTeam(),
    world: () => (this.world instanceof TestWorld ? this.world : null),
  });

  constructor(name: string) {
    this.name = name.trim() || 'Oyuncu';
    setInterval(() => this.advance(), DT * 500);
  }

  onMessage<T>(type: string, callback: (message: T) => void): void {
    this.listeners.set(type, callback);
  }
  onDrop(): void {}
  onReconnect(): void {}
  onLeave(): void {}

  send<K extends keyof ClientMessages>(type: K, payload: ClientMessages[K]): void {
    const message = { type, payload } as { [T in keyof ClientMessages]: { type: T; payload: ClientMessages[T] } }[keyof ClientMessages];
    switch (message.type) {
      case 'hello':
        this.lastTeam = '';
        break;
      case 'profile':
        if (!this.world) this.character = message.payload.character ?? this.character;
        break;
      case 'start':
        this.world ??= new World(this.players());
        break;
      case 'lobby':
        this.world = null;
        this.tick = 0;
        this.testRoom.refresh();
        break;
      case 'input':
        this.world?.setInput(ID, ...message.payload);
        break;
      case 'choose':
        this.world?.choose(ID, message.payload);
        break;
      case 'reroll':
        this.world?.reroll(ID);
        break;
      case 'portrait':
        this.portrait = message.payload;
    }
    this.sendTeam();
  }

  private advance(): void {
    const now = performance.now();
    // Stands still while the page is hidden, and drops time it cannot catch up with.
    this.owed = document.hidden ? 0 : Math.min(this.owed + (now - this.last) / 1000, DT * 4);
    this.last = now;
    for (; this.owed >= DT; this.owed -= DT) this.step();
  }

  private step(): void {
    const { world } = this;
    if (!world || world.phase === 'won' || world.phase === 'lost') return;
    this.tick++;
    if (this.testRoom.open) {
      // Nothing moves, but what the cheats change is shown. A phase in which players stand still, without its cards.
      world.effects = [];
      world.gains = [];
      const { choice: _, ...snap } = buildSnapshot(world, ID, this.tick, this.portrait);
      this.emit('snap', { ...snap, phase: 'levelup' });
      return;
    }
    measure('rules', () => world.step());
    this.testRoom.refresh();
    this.sendTeam();
    this.emit('snap', measure('rules', () => buildSnapshot(world, ID, this.tick, this.portrait)));
  }

  private players(): { players: { id: string; name: string; character: CharacterId }[] } {
    return { players: [{ id: ID, name: this.name, character: this.character }] };
  }

  private sendTeam(): void {
    const team: TeamMessage = {
      hostId: ID,
      inGame: this.world !== null,
      players: [{ id: ID, name: this.name, character: this.character, connected: true, ...loadout(this.world?.players.get(ID)) }],
    };
    const json = JSON.stringify(team);
    if (json === this.lastTeam) return;
    this.lastTeam = json;
    this.emit('team', team);
  }

  private emit(type: string, message: unknown): void {
    this.listeners.get(type)?.(message as never);
  }
}

export const join = async (name: string): Promise<GameRoom> => new SoloRoom(name) as GameRoom;
export const rejoin = async (): Promise<GameRoom> => {
  throw new Error('A solo run cannot be resumed.');
};
