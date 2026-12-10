import type { MemoryRevision } from "@rakazo/adapter-kit";
import { redactSecrets } from "@rakazo/core";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall } from "../runs/tools/run-tool-gate.js";
import { memorySavedMasked, memorySavedUnreadable } from "./koala-memory-tools.prompt.js";
import { RoutingMemoryStore } from "./routing-memory-store.js";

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

export async function organizationMemoryNoteCall(ctx: RunContext, call: ToolCall) {
  if (!(ctx.deps?.memory instanceof RoutingMemoryStore)) return undefined;
  if (!(await ctx.deps.memory.arkbrain(ctx.context, true))) return undefined;
  const content = redactSecrets(String(call.args.content ?? ""), ctx.secrets);
  return { ...call, args: { operations: [{ action: "add", content }] } };
}
