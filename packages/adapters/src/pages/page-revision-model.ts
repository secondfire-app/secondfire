import type { PrismaClient } from "@rakazo/db";
import { appliedModelRole, runAsTenant, withKoalaAccessSubject } from "@rakazo/db";
import {
  companyModelForChoice,
  memberOrganizationMainModel,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
} from "../models/model-roles.js";

export const PAGE_REVISION_MODEL_REQUIRED =
  "Puoi leggere e commentare la pagina. Per farla riscrivere, l’azienda deve concedere lo stesso modello a te e all’agente.";

export type RevisionPage = {
  spaceId: string;
  userId: string;
  bot: { id: string; modelProvider: string | null; modelId: string | null } | null;
};

export type RevisionModelChoice = {
  connectionId: string;
  provider: string;
  modelId: string;
};

export function revisionModelKey(choice: RevisionModelChoice) {
  return JSON.stringify([choice.connectionId, choice.provider, choice.modelId]);
}

/** A verified page determines the payer. The person asking must be granted that same model with its agent. */
export async function pageRevisionModel(prisma: PrismaClient, page: RevisionPage, userId: string) {
  if (!page.bot) return null;
  const bot = page.bot;
  const owner = { spaceId: page.spaceId, userId: page.userId };
  // The author's saved default identifies the agent's model when it does not have a pin.
  // Entitlement to dispatch belongs to the requester and the Page agent in this office.
  const selected = await withKoalaAccessSubject(owner, () =>
    runAsTenant(owner, async () => {
      const { primary } = await appliedModelRole(prisma, owner, "main");
      if (primary?.credentialId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)) return primary;
      const former = await memberOrganizationMainModel(prisma, owner);
      return former?.organizationConnectionId
        ? {
            provider: former.provider,
            modelId: former.modelId,
            credentialId: ORGANIZATION_MODEL_CONNECTION_PREFIX + former.organizationConnectionId,
          }
        : null;
    }),
  );
  const provider = bot.modelProvider ?? selected?.provider;
  const modelId = bot.modelId ?? selected?.modelId;
  if (!provider || !modelId) return null;
  const pinned =
    selected?.provider === provider && selected.modelId === modelId
      ? selected.credentialId
      : undefined;
  const requester = { spaceId: page.spaceId, userId, botId: bot.id };
  const connectionId = await withKoalaAccessSubject(requester, () =>
    runAsTenant(requester, () =>
      companyModelForChoice(prisma, requester, provider, modelId, pinned),
    ),
  );
  return connectionId ? { connectionId, provider, modelId } : null;
}
