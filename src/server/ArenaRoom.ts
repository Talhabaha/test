import { Room, type Client } from "@colyseus/core";
import * as C from "../shared/constants.ts";
import { addPlayer, applyInput, parseInput, removePlayer, step } from "./simulation.ts";
import { ArenaState } from "./state.ts";

export class ArenaRoom extends Room<{ state: ArenaState }> {
  override state = new ArenaState();
  override patchRate = C.PATCH_RATE_MS;
  override maxMessagesPerSecond = C.MAX_MESSAGES_PER_SECOND;

  override onCreate(): void {
    this.state.mode = this.roomName as C.Mode; // rooms are registered under their mode
    this.maxClients = C.MODES[this.state.mode].maxPlayers;
    this.onMessage("input", (client: Client, raw: unknown) => {
      const player = this.state.players.get(client.sessionId);
      const input = parseInput(raw);
      if (player && input) applyInput(player, input);
    });
    this.setFixedTimestep(() => step(this.state, 1 / C.TICK_RATE), C.TICK_RATE);
  }

  override onJoin(client: Client, options?: { name?: unknown }): void {
    addPlayer(this.state, client.sessionId, options?.name);
  }

  override onLeave(client: Client): void {
    removePlayer(this.state, client.sessionId);
  }
}
