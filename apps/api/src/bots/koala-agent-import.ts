import { assertBaseMemoryImport } from "@rakazo/adapters";
import type { Actor, AgentImportCreateInput } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { computerModeUnlessGuest } from "@rakazo/db";
import { requireSkillEditor } from "@rakazo/koala-pilot/data-levels";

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
