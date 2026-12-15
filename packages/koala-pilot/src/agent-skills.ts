import type { PrismaClient } from "@rakazo/db";
import { availableSkillsIn, organizationItemIn } from "@rakazo/db";
import type { PilotActor } from "./data-levels.js";
import { pilotWorkspaceInsider } from "./data-levels.js";

type SkillDb = Pick<PrismaClient, "$queryRaw" | "space">;

/** Insiders see the upstream skill filter. Guests see only organization skills. */
async function visibleSkillsIn(db: SkillDb, actor: PilotActor) {
  return (await pilotWorkspaceInsider(db, actor))
    ? availableSkillsIn(db, actor)
    : organizationItemIn(actor);
}

export async function agentSkillListIn(db: SkillDb, actor: PilotActor) {
  return visibleSkillsIn(db, actor);
}

export async function agentSkillIn(db: SkillDb, actor: PilotActor) {
  return visibleSkillsIn(db, actor);
}
