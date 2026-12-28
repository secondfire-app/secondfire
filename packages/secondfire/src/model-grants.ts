import { ClientError } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { isOwnerRole, runAsTenant } from "@secondfire/db";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { companyModelLabel, gatewayModel, pilotModelConfigured } from "./models/config.js";
import { pilotEnabled } from "./runtime.js";
import type { WorkspaceChanges } from "./workspace-changes.js";
import { pilotWorkspaceChanged } from "./workspace-changes.js";

class PilotGrantError extends ClientError {
  constructor(kind: "BAD_REQUEST" | "FORBIDDEN", message: string) {
    super(kind, message, "KOALA_MODEL_GRANT_REFUSED", { details: { scope: "model-grant" } });
  }
}

type Scope = { userId: string; spaceId: string };

export async function personalModelSettings(prisma: PrismaClient, actor: Scope) {
  const [settings] = await prisma.$queryRaw<
    {
      organizationId: string;
      role: string;
      enabled: boolean;
    }[]
  >`
    SELECT s."organizationId" AS "organizationId", m.role,
      d.organization_id IS NULL AS enabled
    FROM spaces s
    JOIN member m ON m."organizationId" = s."organizationId" AND m."userId" = ${actor.userId}
    LEFT JOIN secondfire_personal_models_disabled d ON d.organization_id = s."organizationId"
    WHERE s.id = ${actor.spaceId} AND secondfire_pilot_space_visible(s.id)
  `;
  if (!settings) throw new PilotGrantError("FORBIDDEN", "Organizzazione non disponibile.");
  return { ...settings, canEdit: isOwnerRole(settings.role) };
}

export async function setPersonalModelsEnabled(
  prisma: PrismaClient,
  actor: Scope,
  enabled: boolean,
) {
  const settings = await personalModelSettings(prisma, actor);
  if (!settings.canEdit)
    throw new PilotGrantError("FORBIDDEN", "Solo il titolare può cambiare questa impostazione.");
  if (enabled) {
    await prisma.$executeRaw`
      DELETE FROM secondfire_personal_models_disabled WHERE organization_id = ${settings.organizationId}
    `;
  } else {
    await prisma.$executeRaw`
      INSERT INTO secondfire_personal_models_disabled (organization_id) VALUES (${settings.organizationId})
      ON CONFLICT DO NOTHING
    `;
  }
}

export function canUsePilotModel(
  prisma: PrismaClient,
  use: Scope & { botId: string; modelId: string },
) {
  if (!pilotModelConfigured(use.modelId)) return Promise.resolve(false);
  return runAsTenant(use, async () => {
    const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_can_use(${use.modelId}, ${use.botId}) AS allowed
    `;
    return row?.allowed === true;
  });
}

const grants = z
  .object({
    modelId: z.string().min(1).max(160),
    personId: z.string().min(1).max(160),
    botId: z.string().min(1).max(160),
  })
  .strict();

async function connectPilotModel(prisma: PrismaClient, actor: Scope, input: unknown) {
  const grant = grants.safeParse(input);
  if (!grant.success) throw new PilotGrantError("BAD_REQUEST", "Indica modello, persona e agente.");
  const { modelId, personId, botId } = grant.data;
  if (!pilotModelConfigured(modelId))
    throw new PilotGrantError("BAD_REQUEST", "Il modello locale non è disponibile.");
  await runAsTenant(actor, () =>
    prisma.$transaction(async (tx) => {
      const [owner] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_manages(${actor.spaceId}) AS allowed
    `;
      if (!owner?.allowed)
        throw new PilotGrantError(
          "FORBIDDEN",
          "Solo chi gestisce lo spazio può collegare questo modello.",
        );
      const [recipient] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_can_grant_person(${actor.spaceId}, ${personId}) AND EXISTS (
        SELECT 1 FROM bots WHERE id = ${botId} AND "spaceId" = ${actor.spaceId} AND "archivedAt" IS NULL
      ) AS allowed
    `;
      if (!recipient?.allowed)
        throw new PilotGrantError(
          "FORBIDDEN",
          "La persona o l’agente non è abilitato nello spazio.",
        );
      await tx.$executeRaw`
      INSERT INTO secondfire_pilot_models (space_id, model_id) VALUES (${actor.spaceId}, ${modelId}) ON CONFLICT DO NOTHING
    `;
      await tx.$executeRaw`
      INSERT INTO secondfire_pilot_people VALUES (${actor.spaceId}, ${modelId}, ${personId}) ON CONFLICT DO NOTHING
    `;
      await tx.$executeRaw`
      INSERT INTO secondfire_pilot_agents VALUES (${actor.spaceId}, ${modelId}, ${botId}) ON CONFLICT DO NOTHING
    `;
    }),
  );
}

export async function companyModelIds(prisma: PrismaClient, actor: Scope, botId?: string) {
  return runAsTenant(actor, async () => {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT model_id AS id FROM secondfire_pilot_models
      WHERE space_id = ${actor.spaceId}
        AND (${botId ?? null}::text IS NULL OR secondfire_pilot_can_use(model_id, ${botId ?? null}))
    `;
    return new Set(rows.map(({ id }) => id).filter(pilotModelConfigured));
  });
}

/** A personal connect or CLI probe stops when the company has turned personal models off. */
export async function assertPersonalConnectionAllowed(
  prisma: Pick<PrismaClient, "$queryRaw">,
  actor: Scope,
) {
  if (await personalConnectionsEnabled(prisma, actor)) return;
  throw new ClientError("FORBIDDEN", "L’azienda ha disattivato i modelli personali.");
}

/** Missing row means personal connections stay available. A hidden space is not a company block. */
export async function personalConnectionsEnabled(
  prisma: Pick<PrismaClient, "$queryRaw">,
  actor: Scope,
) {
  if (!pilotEnabled()) return true;
  const [row] = await prisma.$queryRaw<{ enabled: boolean }[]>`
    SELECT d.organization_id IS NULL AS enabled
    FROM spaces s
    LEFT JOIN secondfire_personal_models_disabled d ON d.organization_id = s."organizationId"
    WHERE s.id = ${actor.spaceId} AND secondfire_pilot_space_visible(s.id)
  `;
  return row?.enabled !== false;
}

export async function pilotCatalog<
  T extends { provider: string; id: string; label: string; auth?: string },
>(prisma: PrismaClient, actor: Scope, catalog: T[]): Promise<T[]> {
  if (!pilotEnabled()) return catalog;
  const ids = await companyModelIds(prisma, actor);
  const personal = await personalConnectionsEnabled(prisma, actor);
  return catalog
    .filter(
      ({ provider, id, auth }) =>
        (personal || auth !== "cli") &&
        (provider !== "local" || !pilotModelConfigured(id) || ids.has(id)),
    )
    .map((entry) =>
      ids.has(entry.id) && entry.provider === "local"
        ? { ...entry, label: companyModelLabel(entry.id) }
        : entry,
    );
}

export function companyUsageModelLabel(provider: string, model: string) {
  if (pilotEnabled() && provider === "local" && pilotModelConfigured(model)) {
    return companyModelLabel(model);
  }
}

export function mountPilotModelGrants(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    origin: string;
    events?: WorkspaceChanges;
    sessionActor: (request: Request) => Promise<Scope | null>;
  },
) {
  if (!pilotEnabled()) return;
  app.get("/api/secondfire/models", async (c) => {
    c.header("cache-control", "no-store");
    const actor = await deps.sessionActor(c.req.raw);
    if (!actor) return c.json({ error: "Accedi per continuare." }, 401);
    const botId = c.req.query("botId");
    const ids = await companyModelIds(deps.prisma, actor, botId);
    return c.json({
      models: [...ids]
        .map((id) => ({
          id,
          label: companyModelLabel(id),
          provider: gatewayModel(id)?.provider ?? "local",
          method: gatewayModel(id)?.method ?? "consumption",
          supportsImages: (process.env.RAKAZO_LOCAL_VISION_MODELS ?? "")
            .split(",")
            .some((value) => value.trim() === id),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "it")),
    });
  });
  app.post("/api/secondfire/model-grants", bodyLimit({ maxSize: 2048 }), async (c) => {
    c.header("cache-control", "no-store");
    const origin = c.req.header("origin");
    if (origin !== deps.origin && (origin !== "rakazo://" || c.req.header("cookie")))
      return c.json({ error: "Origine non ammessa." }, 403);
    const actor = await deps.sessionActor(c.req.raw);
    if (!actor) return c.json({ error: "Accedi per continuare." }, 401);
    let input: unknown;
    try {
      input = await c.req.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return c.json({ error: "La richiesta non è valida." }, 400);
    }
    await connectPilotModel(deps.prisma, actor, input);
    await pilotWorkspaceChanged(deps, actor.spaceId);
    return c.json({ ok: true });
  });
}
