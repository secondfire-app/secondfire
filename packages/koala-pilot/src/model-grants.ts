import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { runAsTenant } from "@rakazo/db";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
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
  return runAsTenant(use, async () => {
    const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT koala_pilot_can_use(${use.modelId}, ${use.botId}) AS allowed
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
  const localIds = (process.env.RAKAZO_LOCAL_MODELS ?? "").split(",").map((id) => id.trim());
  if (!localIds.includes(modelId))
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
      INSERT INTO koala_pilot_models VALUES (${actor.spaceId}, ${modelId}) ON CONFLICT DO NOTHING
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

export function mountPilotModelGrants(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    origin: string;
    sessionActor: (request: Request) => Promise<Scope | null>;
  },
) {
  if (!pilotEnabled()) return;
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
