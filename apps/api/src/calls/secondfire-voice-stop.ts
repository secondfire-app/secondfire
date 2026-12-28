import { stopThreadRuns } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import type { Hono } from "hono";
import type { RouterDeps } from "../router.js";
import { resolveThreadTarget } from "../threads/thread-target.js";

type StopWork = (actor: Actor, botId: string) => Promise<void>;

// HTTP routes and socket upgrades are mounted separately on the same app.
const stops = new WeakMap<Hono, StopWork>();

export function mountVoiceStop(app: Hono, { prisma, events, sandbox }: RouterDeps) {
  stops.set(app, async (actor, botId) => {
    const { threadId } = await resolveThreadTarget(prisma, actor, { botId });
    await stopThreadRuns({ prisma, events, sandbox }, actor, {
      kind: "bot",
      botId,
      threadId,
      onlyUserId: actor.userId,
    });
  });
}

export function voiceStopFor(app: Hono) {
  const stop = stops.get(app);
  if (!stop) throw new Error("Mount voice Stop before live calls.");
  return stop;
}
