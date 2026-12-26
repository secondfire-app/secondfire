import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { pilotWorkspaceInsider } from "@rakazo/secondfire/data-levels";
import { pilotEnabled, pilotWorkspaceAppEnabled } from "@rakazo/secondfire/runtime";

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
