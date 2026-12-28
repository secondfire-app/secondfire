import { WindowWatchOutcomeSchema } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import { accountPreferencesChangesScope } from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";
import { HEARTBEAT, withHeartbeats } from "../routes/shared.js";
import { windowFrames, windowWatchRequest } from "./secondfire-window-watch-relay.js";

const WATCH_PLATFORMS = new Set(["darwin", "win32"]);

async function first(values: AsyncIterable<unknown>): Promise<unknown> {
  for await (const value of values) return value;
}

/**
 * Relays one shared window from the person's own computer to their phone. Requests reach only
 * the signed-in person's devices and carry the current Space, which the computer checks.
 */
export function secondfireWindowWatchRoutes({ authed, deps }: RouterContext) {
  function gateway() {
    if (!deps.windowWatchDevices)
      throw new ClientError("NOT_FOUND", "Computers can't connect to this server.");
    return deps.windowWatchDevices;
  }
  const changed = (userId: string) =>
    deps.events.publishSpaceChange?.(accountPreferencesChangesScope(userId), "windowWatch");

  return {
    computers: authed.windowWatch.computers.handler(async ({ context }) => {
      const devices = await gateway().list(context.actor.userId);
      return {
        computers: devices
          .filter((device) => device.connected && WATCH_PLATFORMS.has(device.platform ?? ""))
          .map(({ deviceId, name }) => ({ deviceId, name })),
      };
    }),
    frames: authed.windowWatch.frames.handler(async function* ({ context, input }) {
      const { actor } = context;
      await changed(actor.userId);
      try {
        const relay = withHeartbeats(context, (signal) =>
          windowFrames(
            gateway().request(
              actor.userId,
              windowWatchRequest(actor, { method: "windowWatch" }),
              signal,
              input.deviceId,
            ),
          ),
        );
        for await (const next of relay) {
          yield next === HEARTBEAT
            ? { type: "heartbeat" as const }
            : { type: "frame" as const, jpeg: next };
        }
      } finally {
        await changed(actor.userId);
      }
    }),
    propose: authed.windowWatch.propose.handler(async ({ context, input, signal }) => {
      const { actor } = context;
      const answer = await first(
        gateway().request(
          actor.userId,
          windowWatchRequest(actor, { method: "windowWatchPropose", proposal: input.proposal }),
          signal ?? AbortSignal.timeout(2 * 60_000),
          input.deviceId,
        ),
      );
      const outcome = WindowWatchOutcomeSchema.safeParse(answer);
      if (!outcome.success) throw new ClientError("BAD_REQUEST", "The computer gave no answer.");
      await changed(actor.userId);
      return { outcome: outcome.data };
    }),
    stop: authed.windowWatch.stop.handler(async ({ context, input, signal }) => {
      const { actor } = context;
      await first(
        gateway().request(
          actor.userId,
          windowWatchRequest(actor, { method: "windowWatchStop" }),
          signal ?? AbortSignal.timeout(30_000),
          input.deviceId,
        ),
      );
      await changed(actor.userId);
      return { stopped: true as const };
    }),
  };
}
