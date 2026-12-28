import type { MemoryRevision } from "@secondfire/adapter-kit";
import type { RunContext } from "../runs/assembly/run-context.js";
import { RoutingMemoryStore } from "./routing-memory-store.js";
import { memorySavedMasked, memorySavedUnreadable } from "./secondfire-memory-tools.prompt.js";

export function memorySaveStatus(saved: MemoryRevision) {
  const unreadable = saved.readable === false;
  const note = [unreadable && memorySavedUnreadable, saved.masked && memorySavedMasked]
    .filter(Boolean)
    .join(" ");
  return {
    ...(unreadable && { readable: false }),
    ...(saved.masked && { masked: true }),
    ...(note && { note }),
  };
}

export async function proposeOrganizationMemory(ctx: RunContext, content: string) {
  if (!(ctx.deps.memory instanceof RoutingMemoryStore)) return false;
  const store = await ctx.deps.memory.arkbrain(ctx.context, true);
  if (!store) return false;
  await store.propose(ctx.bot.id, content, ctx.context);
  await ctx.deps.events.publishSpaceChange?.(ctx.run.spaceId, "memory");
  return true;
}
