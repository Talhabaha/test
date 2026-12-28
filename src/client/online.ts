import { Client } from '@colyseus/sdk';
import { ROOM_NAME } from '../shared/protocol.ts';

/** The part of a Colyseus room the client uses, so that the solo build can stand in for it. */
export interface GameRoom {
  sessionId: string;
  reconnectionToken: string;
  send(type: string, payload: unknown): void;
  onMessage<T>(type: string, callback: (message: T) => void): unknown;
  onDrop(callback: () => void): unknown;
  onReconnect(callback: () => void): unknown;
  onLeave(callback: () => void): unknown;
}

const endpoint = import.meta.env.DEV ? `http://${location.hostname}:2567` : location.origin;
const client = new Client(endpoint);

export const join = (name: string): Promise<GameRoom> => client.joinOrCreate(ROOM_NAME, { name });
export const rejoin = (token: string): Promise<GameRoom> => client.reconnect(token);
