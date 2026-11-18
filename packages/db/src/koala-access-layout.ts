import type { PrismaClient } from "./database/client.js";
import type { KoalaAccessScope } from "./koala-access.js";
import { requireKoalaCompanyManager } from "./koala-access.js";
import { runAsSystem } from "./database/row-security.js";

/** Section deletion sets Bot.sectionId to null, including agents hidden from this member. */
export async function koalaGuardSectionDelete(
  db: PrismaClient,
  scope: KoalaAccessScope,
  sectionId: string,
) {
  const agents = await runAsSystem("check whether deleting a shared section changes agents", () =>
    db.bot.count({ where: { spaceId: scope.spaceId, sectionId } }),
  );
  if (agents) await requireKoalaCompanyManager(db, scope);
}
