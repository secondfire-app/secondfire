import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { pilotWorkspaceInsider } from "@rakazo/koala-pilot/data-levels";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";

export async function koalaSkillAccess(prisma: PrismaClient, actor: Actor) {
  return pilotEnabled() ? { canCreateSkills: await pilotWorkspaceInsider(prisma, actor) } : {};
}
