import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { pilotWorkspaceInsider } from "@secondfire/secondfire/data-levels";
import { pilotEnabled, pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";

export async function secondfireSkillAccess(prisma: PrismaClient, actor: Actor) {
  if (!pilotEnabled()) return {};
  const insider = await pilotWorkspaceInsider(prisma, actor);
  return {
    canCreateSkills: insider,
    collectionsEnabled: insider && pilotWorkspaceAppEnabled("collections"),
  };
}

export async function collectionsAllowed(prisma: PrismaClient, actor: Actor) {
  return pilotWorkspaceAppEnabled("collections") && (await pilotWorkspaceInsider(prisma, actor));
}
