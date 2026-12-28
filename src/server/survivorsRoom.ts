import { Room, type Client } from '@colyseus/core';
import { CHARACTER_IDS, MAX_PLAYERS, TICK_RATE, type CharacterId } from '../shared/config.ts';
import type { TeamMessage } from '../shared/protocol.ts';
import { World } from './sim/world.ts';
import { buildSnapshot, loadout } from './snapshot.ts';

const RECONNECT_SECONDS = 30;

interface Member {
  id: string;
  name: string;
  character: CharacterId;
  connected: boolean;
  portrait: boolean;
}

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().slice(0, 16) : '';
  return name || 'Oyuncu';
}

const isCharacter = (value: unknown): value is CharacterId => (CHARACTER_IDS as readonly unknown[]).includes(value);

/** Connects clients to one World: validates their messages, drives the clock, sends each its snapshot. */
export class SurvivorsRoom extends Room {
  override maxClients = MAX_PLAYERS;
  override maxMessagesPerSecond = 100;
  private members = new Map<string, Member>();
  private world: World | null = null;
  private tick = 0;
  private lastTeam = '';
  private startAt = 0;

  override onCreate(options: { startAt?: number }): void {
    this.startAt = options.startAt ?? 0;

    this.onMessage('hello', (client) => client.send('team', this.team()));
    this.onMessage('profile', (client, message: unknown) => {
      const member = this.members.get(client.sessionId);
      if (!member || this.world || typeof message !== 'object' || message === null) return;
      if ('name' in message) member.name = cleanName(message.name);
      if ('character' in message && isCharacter(message.character)) member.character = message.character;
      this.sendTeam();
    });
    this.onMessage('start', (client) => {
      if (client.sessionId === this.hostId() && !this.world) this.startRun();
    });
    this.onMessage('input', (client, message: unknown) => {
      if (Array.isArray(message)) this.world?.setInput(client.sessionId, Number(message[0]), Number(message[1]));
    });
    this.onMessage('portrait', (client, message: unknown) => {
      const member = this.members.get(client.sessionId);
      if (member) member.portrait = message === true;
    });
    this.onMessage('choose', (client, message: unknown) => {
      if (Number.isInteger(message)) this.world?.choose(client.sessionId, message as number);
    });
    this.onMessage('reroll', (client) => this.world?.reroll(client.sessionId));
    this.onMessage('lobby', () => {
      if (this.world && (this.world.phase === 'won' || this.world.phase === 'lost')) this.endRun();
    });

    this.setFixedTimestep(() => this.stepWorld(), TICK_RATE);
  }

  override onJoin(client: Client, options?: { name?: unknown }): void {
    const taken = new Set([...this.members.values()].map((m) => m.character));
    this.members.set(client.sessionId, {
      id: client.sessionId,
      name: cleanName(options?.name),
      character: CHARACTER_IDS.find((id) => !taken.has(id)) ?? CHARACTER_IDS[0],
      connected: true,
      portrait: false,
    });
    this.sendTeam();
  }

  override onDrop(client: Client): void {
    this.setConnected(client, false);
    // Rejects when the time runs out; onLeave then does the cleanup.
    this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  override onReconnect(client: Client): void {
    this.setConnected(client, true);
    client.send('team', this.team());
  }

  override onLeave(client: Client): void {
    this.members.delete(client.sessionId);
    this.world?.removePlayer(client.sessionId);
    this.sendTeam();
  }

  private setConnected(client: Client, connected: boolean): void {
    const member = this.members.get(client.sessionId);
    if (member) member.connected = connected;
    this.world?.setConnected(client.sessionId, connected);
    this.sendTeam();
  }

  private hostId(): string {
    const members = [...this.members.values()];
    return (members.find((m) => m.connected) ?? members[0])?.id ?? '';
  }

  private startRun(): void {
    this.world = new World({ players: [...this.members.values()] });
    for (const m of this.members.values()) if (!m.connected) this.world.setConnected(m.id, false);
    if (this.startAt > 0) this.world.skipTo(this.startAt);
    this.tick = 0;
    void this.lock();
    this.sendTeam();
  }

  private endRun(): void {
    this.world = null;
    void this.unlock();
    this.sendTeam();
  }

  private stepWorld(): void {
    const world = this.world;
    if (!world) return;
    const finished = world.phase === 'won' || world.phase === 'lost';
    if (finished && this.tick % TICK_RATE !== 0) {
      this.tick++;
      return; // the final picture is only repeated once a second, for reconnecting clients
    }
    world.step();
    this.tick++;
    this.sendTeam();
    for (const client of this.clients) client.send('snap', buildSnapshot(world, client.sessionId, this.tick, this.members.get(client.sessionId)?.portrait));
  }

  private team(): TeamMessage {
    return {
      hostId: this.hostId(),
      inGame: this.world !== null,
      players: [...this.members.values()].map(({ id, name, character, connected }) => ({
        id, name, character, connected, ...loadout(this.world?.players.get(id)),
      })),
    };
  }

  private sendTeam(): void {
    const team = this.team();
    const json = JSON.stringify(team);
    if (json === this.lastTeam) return;
    this.lastTeam = json;
    this.broadcast('team', team);
  }
}
