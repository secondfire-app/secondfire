import type { AdapterContext, MemoryStore } from "@rakazo/adapter-kit";
import { RoutingMemoryStore } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { IsolationError } from "@rakazo/db";

export async function listOrganizationNotes(
  memory: MemoryStore,
  input: { scope?: "user" | "bot" | "member"; botId?: string },
  context: AdapterContext,
) {
  if (!(memory instanceof RoutingMemoryStore)) return undefined;
  const store = await memory.arkbrain(context);
  return store?.list(input, context);
}

export async function organizationNote(
  memory: MemoryStore,
  actor: Actor,
  id: string,
  context: AdapterContext,
) {
  if (!(memory instanceof RoutingMemoryStore)) return;
  const store = await memory.arkbrain(actor, true);
  if (!store) return;
  const rows = await store.list({}, context);
  const shared = rows.find((row) => row.id === id);
  if (shared) return shared;
  const note = await store.findPrivateNote(id, context);
  if (!note) throw new IsolationError();
  return note;
}

export async function usesOrganizationNotes(memory: MemoryStore, actor: Actor) {
  return memory instanceof RoutingMemoryStore && Boolean(await memory.arkbrain(actor));
}
