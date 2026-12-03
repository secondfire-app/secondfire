import type { PrismaClient } from "@rakazo/db";
import { runAsTenant, withKoalaAccessSubject } from "@rakazo/db";
import {
  companyModelForChoice,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  resolveMemberMainModel,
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
  const payer = await withKoalaAccessSubject(owner, () =>
    runAsTenant(owner, async () => {
      const main = await resolveMemberMainModel({ prisma }, owner);
      const provider = bot.modelProvider ?? main?.provider;
      const modelId = bot.modelId ?? main?.modelId;
      if (!provider || !modelId) return null;
      const selected =
        main?.provider === provider && main.modelId === modelId && main.organizationConnectionId
          ? ORGANIZATION_MODEL_CONNECTION_PREFIX + main.organizationConnectionId
          : undefined;
      const connectionId = await companyModelForChoice(prisma, owner, provider, modelId, selected);
      return connectionId ? { connectionId, provider, modelId } : null;
    }),
  );
  if (!payer) return null;
  const requester = { spaceId: page.spaceId, userId, botId: bot.id };
  return (await withKoalaAccessSubject(requester, () =>
    companyModelForChoice(prisma, requester, payer.provider, payer.modelId, payer.connectionId),
  ))
    ? payer
    : null;
}
