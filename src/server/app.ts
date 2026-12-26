import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineRoom, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import express from "express";
import { MODES } from "../shared/constants.ts";
import { ArenaRoom } from "./ArenaRoom.ts";

const clientDir = fileURLToPath(new URL("../../dist", import.meta.url));

export function createServer() {
  return defineServer({
    rooms: Object.fromEntries(Object.keys(MODES).map((mode) => [mode, defineRoom(ArenaRoom)])),
    transport: new WebSocketTransport(),
    auth: false,
    greet: false,
    express: (app) => {
      // Built client; in development Vite serves it instead.
      if (existsSync(clientDir)) app.use(express.static(clientDir));
    },
  });
}
