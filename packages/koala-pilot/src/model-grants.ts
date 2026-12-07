import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { runAsTenant } from "@rakazo/db";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { companyModelLabel, gatewayModel, pilotModelConfigured } from "./models/config.js";
import { pilotEnabled } from "./runtime.js";

class PilotGrantError extends ClientError {
  constructor(kind: "BAD_REQUEST" | "FORBIDDEN", message: string) {
    super(kind, message, "KOALA_MODEL_GRANT_REFUSED", { details: { scope: "model-grant" } });
  }
}

export function assertPilotModelSetupAllowed() {
  if (!pilotEnabled()) return;
  throw new PilotGrantError(
    "FORBIDDEN",
    "I modelli di Koala si collegano dalle impostazioni dello spazio.",
  );
}

type Scope = { userId: string; spaceId: string };

export function canUsePilotModel(
  prisma: PrismaClient,
  use: Scope & { botId: string; modelId: string },
) {
  if (!pilotModelConfigured(use.modelId)) return Promise.resolve(false);
  return runAsTenant(use, async () => {
    const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT koala_pilot_can_use(${use.modelId}, ${use.botId}) AS allowed
    `;
    return row?.allowed === true;
  });
}

export async function pilotBackupAllowed(
  prisma: PrismaClient,
  use: Scope & { botId: string; modelId: string },
  main: { provider: string; id: string },
) {
  return (
    pilotEnabled() &&
    main.provider === "local" &&
    gatewayModel(main.id)?.backup === use.modelId &&
    canUsePilotModel(prisma, use)
  );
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
      SELECT koala_pilot_manages(${actor.spaceId}) AS allowed
    `;
      if (!owner?.allowed)
        throw new PilotGrantError(
          "FORBIDDEN",
          "Solo chi gestisce lo spazio può collegare questo modello.",
        );
      const [recipient] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT koala_pilot_can_grant_person(${actor.spaceId}, ${personId}) AND EXISTS (
        SELECT 1 FROM bots WHERE id = ${botId} AND "spaceId" = ${actor.spaceId} AND "archivedAt" IS NULL
      ) AS allowed
    `;
      if (!recipient?.allowed)
        throw new PilotGrantError(
          "FORBIDDEN",
          "La persona o l’agente non è abilitato nello spazio.",
        );
      await tx.$executeRaw`
      INSERT INTO koala_pilot_models (space_id, model_id) VALUES (${actor.spaceId}, ${modelId}) ON CONFLICT DO NOTHING
    `;
      await tx.$executeRaw`
      INSERT INTO koala_pilot_people VALUES (${actor.spaceId}, ${modelId}, ${personId}) ON CONFLICT DO NOTHING
    `;
      await tx.$executeRaw`
      INSERT INTO koala_pilot_agents VALUES (${actor.spaceId}, ${modelId}, ${botId}) ON CONFLICT DO NOTHING
    `;
    }),
  );
}

export async function companyModelIds(prisma: PrismaClient, actor: Scope, botId?: string) {
  return runAsTenant(actor, async () => {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT model_id AS id FROM koala_pilot_models
      WHERE space_id = ${actor.spaceId}
        AND (${botId ?? null}::text IS NULL OR koala_pilot_can_use(model_id, ${botId ?? null}))
    `;
    return new Set(rows.map(({ id }) => id).filter(pilotModelConfigured));
  });
}

export async function pilotCatalog<T extends { provider: string; id: string; label: string }>(
  prisma: PrismaClient,
  actor: Scope,
  catalog: T[],
): Promise<T[]> {
  if (!pilotEnabled()) return catalog;
  const ids = await companyModelIds(prisma, actor);
  return catalog
    .filter(({ provider, id }) => provider === "local" && ids.has(id))
    .map((entry) => ({ ...entry, label: companyModelLabel(entry.id) }));
}

export function mountPilotModelGrants(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    origin: string;
    sessionActor: (request: Request) => Promise<Scope | null>;
  },
) {
  if (!pilotEnabled()) return;
  app.get("/api/koala-pilot/models", async (c) => {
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
  app.post("/api/koala-pilot/model-grants", bodyLimit({ maxSize: 2048 }), async (c) => {
    c.header("cache-control", "no-store");
    if (c.req.header("origin") !== deps.origin)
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
    return c.json({ ok: true });
  });
}
