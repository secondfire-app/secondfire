import { stopThreadRuns } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { Hono } from "hono";
import type { RouterDeps } from "../router.js";

type StopWork = (actor: Actor, target: { botId: string; threadId: string }) => Promise<void>;

// HTTP routes and socket upgrades are mounted separately on the same app.
const stops = new WeakMap<Hono, StopWork>();

export function mountVoiceStop(app: Hono, { prisma, events, sandbox }: RouterDeps) {
  stops.set(app, (actor, target) =>
    stopThreadRuns({ prisma, events, sandbox }, actor, { kind: "bot", ...target }),
  );
}

export function voiceStopFor(app: Hono) {
  const stop = stops.get(app);
  if (!stop) throw new Error("Mount voice Stop before live calls.");
  return stop;
}
