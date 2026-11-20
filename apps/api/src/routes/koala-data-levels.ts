import { ORPCError } from "@orpc/server";
import type { KoalaDocumentLevelDto, KoalaLevelRuleDto } from "@rakazo/contracts";
import type { KoalaDocumentLevel, KoalaLevelRule } from "@rakazo/db";
import {
  KoalaDataLevelError,
  koalaChangeDocumentLevel,
  koalaDocumentLevel,
  koalaLevelRules,
  koalaUpdateLevelRule,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/**
 * Koala fork, livelli di riservatezza: the level of a document (seen by whoever sees the file,
 * changed by its uploader, the owner or an administrator) and the space's rule per level
 * (changed only by the owner and the administrators). The database decides; this maps errors.
 */
async function levelCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof KoalaDataLevelError)) throw error;
    if (error.code === "FORBIDDEN") throw new ORPCError("FORBIDDEN", { message: error.message });
    throw new ORPCError("NOT_FOUND", { message: "Documento non trovato" });
  }
}

function documentDto(level: KoalaDocumentLevel): KoalaDocumentLevelDto {
  return {
    ...level,
    events: level.events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
  };
}

function ruleDto(rule: KoalaLevelRule): KoalaLevelRuleDto {
  return { ...rule, updatedAt: rule.updatedAt.toISOString() };
}

export function dataLevelRoutes({ authed, deps }: RouterContext) {
  const actor = (context: { actor: { spaceId: string; userId: string } }) => ({
    spaceId: context.actor.spaceId,
    userId: context.actor.userId,
  });
  return {
    koalaDataLevels: {
      document: authed.koalaDataLevels.document.handler(async ({ context, input }) =>
        documentDto(
          await levelCall(() => koalaDocumentLevel(deps.prisma, actor(context), input.artifactId)),
        ),
      ),
      change: authed.koalaDataLevels.change.handler(async ({ context, input }) =>
        documentDto(
          await levelCall(() =>
            koalaChangeDocumentLevel(deps.prisma, actor(context), input.artifactId, input.level),
          ),
        ),
      ),
      rules: authed.koalaDataLevels.rules.handler(async ({ context }) => {
        const result = await koalaLevelRules(deps.prisma, actor(context));
        return { rules: result.rules.map(ruleDto), canChange: result.canChange };
      }),
      updateRule: authed.koalaDataLevels.updateRule.handler(async ({ context, input }) =>
        ruleDto(await levelCall(() => koalaUpdateLevelRule(deps.prisma, actor(context), input))),
      ),
    },
  };
}
