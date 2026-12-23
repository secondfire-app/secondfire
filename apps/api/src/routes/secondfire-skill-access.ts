import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { pilotWorkspaceInsider } from "@rakazo/secondfire/data-levels";
import { pilotEnabled } from "@rakazo/secondfire/runtime";

export async function secondfireSkillAccess(prisma: PrismaClient, actor: Actor) {
  return pilotEnabled() ? { canCreateSkills: await pilotWorkspaceInsider(prisma, actor) } : {};
}
