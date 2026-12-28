import { assertBaseMemoryImport } from "@secondfire/adapters";
import type { Actor, AgentImportCreateInput } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { computerModeUnlessGuest } from "@secondfire/db";
import { requireSkillEditor } from "@secondfire/secondfire/data-levels";

export async function withComputerDefault(
  db: PrismaClient,
  actor: Actor,
  input: AgentImportCreateInput,
) {
  return { ...input, computerMode: await computerModeUnlessGuest(db, actor, input.computerMode) };
}

export async function requireAccess(
  db: PrismaClient,
  actor: Actor,
  skillIds: readonly string[],
  memoryIds: readonly string[],
) {
  if (skillIds.length) await requireSkillEditor(db, actor);
  if (memoryIds.length) await assertBaseMemoryImport(db, actor.spaceId);
}

export function importFailure(error: Error, data: Record<string, unknown> | undefined) {
  if (error instanceof ClientError) return { error: error.message, data: { code: error.code } };
  return { error: error.message, ...(data ? { data } : {}) };
}
