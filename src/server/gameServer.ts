import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import { ROOM_NAME } from '../shared/protocol.ts';
import { SurvivorsRoom } from './survivorsRoom.ts';

export interface GameServerOptions {
  /** Folder with the built client. */
  clientDir?: string;
  /** Game clock at which runs start, in seconds; for trying late-game content. */
  startAt?: number;
  greet?: boolean;
}

export function createGameServer(opts: GameServerOptions = {}): Server {
  const server = new Server({
    transport: new WebSocketTransport(),
    greet: opts.greet ?? false,
    express: (app) => {
      if (opts.clientDir) app.use(express.static(opts.clientDir));
    },
  });
  server.define(ROOM_NAME, SurvivorsRoom, { startAt: opts.startAt ?? 0 });
  return server;
}
