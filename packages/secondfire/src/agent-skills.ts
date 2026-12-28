import type { PrismaClient } from "@secondfire/db";
import { availableSkillsIn, organizationItemIn } from "@secondfire/db";
import type { PilotActor } from "./data-levels.js";
import { pilotWorkspaceInsider } from "./data-levels.js";

type SkillDb = Pick<PrismaClient, "$queryRaw" | "space">;

type UpstreamSkillFilter = Awaited<ReturnType<typeof availableSkillsIn>>;

/** Insiders see the upstream skill filter. Guests see only organization skills. */
async function visibleSkillsIn(db: SkillDb, actor: PilotActor, upstream?: UpstreamSkillFilter) {
  return (await pilotWorkspaceInsider(db, actor))
    ? (upstream ?? availableSkillsIn(db, actor))
    : organizationItemIn(actor);
}

/** `upstream` is the filter a turn already read, so that insiders do not read it again. */
export async function agentSkillListIn(
  db: SkillDb,
  actor: PilotActor,
  upstream?: UpstreamSkillFilter,
) {
  return visibleSkillsIn(db, actor, upstream);
}

export async function agentSkillIn(db: SkillDb, actor: PilotActor) {
  return visibleSkillsIn(db, actor);
}
