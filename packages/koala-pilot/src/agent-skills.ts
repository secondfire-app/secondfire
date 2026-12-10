import type { PrismaClient } from "@rakazo/db";
import {
  organizationItemIn,
  personalOrOrganizationItemIn,
  personalOrOrganizationItemListIn,
} from "@rakazo/db";
import type { PilotActor } from "./data-levels.js";
import { pilotWorkspaceInsider } from "./data-levels.js";

export async function agentSkillListIn(
  db: Pick<PrismaClient, "$queryRaw" | "space">,
  actor: PilotActor,
) {
  return (await pilotWorkspaceInsider(db, actor))
    ? personalOrOrganizationItemListIn(db, actor)
    : organizationItemIn(actor);
}

export async function agentSkillIn(db: Pick<PrismaClient, "$queryRaw">, actor: PilotActor) {
  return (await pilotWorkspaceInsider(db, actor))
    ? personalOrOrganizationItemIn(actor)
    : organizationItemIn(actor);
}
