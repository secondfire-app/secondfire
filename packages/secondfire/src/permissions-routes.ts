import type { AgentRuntime, ArtifactStore } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import {
  accountPreferencesChangesScope,
  auditActionFilter,
  recordAuditEvent,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { mountPilotAppearance } from "./appearance-routes.js";
import { mountPilotChats } from "./chat/chat-routes.js";
import { mountPilotProjects } from "./chat/projects-routes.js";
import { mountPilotSources } from "./chat/sources-routes.js";
import type { PilotActor } from "./data-levels.js";
import {
  dataLevels,
  PilotPermissionError,
  requireManager,
  setDocumentLevel,
  visibleArtifact,
} from "./data-levels.js";
import { approveDelivery, deliveryChoices, requestDelivery } from "./deliveries.js";
import type { JohnnyEvents } from "./johnny/cases.js";
import { mountJohnny } from "./johnny/routes.js";
import type { OrganizationMemoryResolver } from "./memory/arkbrain-secondfire-memory.js";
import { mountPilotMemory } from "./memory/memory-routes.js";
import { mountPilotMobileUpdates } from "./mobile-updates.js";
import { mountPilotModelGrants } from "./model-grants.js";
import { mountPilotNews } from "./news.js";
import { createProgramKey, programWorkNonce, useProgramKey } from "./program-keys.js";
import { pilotEnabled } from "./runtime.js";
import { pilotWorkspaceChanged } from "./workspace-changes.js";
import { mountPilotWorkspace } from "./workspace-routes.js";

const resourceId = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => !value.includes("\u0000"));
const path = "/api/secondfire";

type ProgramActor = PilotActor & { email: string; isDeploymentOwner: boolean };
type Dependencies = {
  prisma: PrismaClient;
  artifacts: ArtifactStore;
  runtime: AgentRuntime;
  organizationDocuments?: OrganizationMemoryResolver;
  origin: string;
  sessionActor: (request: Request) => Promise<PilotActor | null>;
  sessionUser: (request: Request) => Promise<{ id: string; name: string } | null>;
  requestSession: (request: Request) => Promise<{ actor: PilotActor; sessionId: string } | null>;
  auth: {
    hasRecentIdentityConfirmation: (input: {
      sessionId: string;
      userId: string;
    }) => Promise<boolean>;
  };
  events: JohnnyEvents;
  wakeJohnnyRun: (id: string) => Promise<void>;
  startWork: (
    actor: ProgramActor,
    botId: string,
    text: string,
    signal: AbortSignal,
    clientNonce: string,
  ) => Promise<{ runId: string }>;
};

async function readInput<T>(c: Context, schema: z.ZodType<T>) {
  try {
    return schema.safeParse(await c.req.json());
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return schema.safeParse(undefined);
  }
}

export function mountPilotPermissions(app: Hono, deps: Dependencies) {
  if (!pilotEnabled()) return;
  const { prisma, artifacts } = deps;
  mountPilotModelGrants(app, deps);
  app.use(`${path}/*`, bodyLimit({ maxSize: 16_384 }));
  app.use(`${path}/*`, async (c, next) => {
    c.header("cache-control", "no-store");
    await next();
  });
  mountPilotAppearance(app, deps);
  mountPilotNews(app, deps);
  mountPilotWorkspace(app, deps);
  mountPilotProjects(app, deps);
  mountPilotChats(app, deps);
  mountPilotSources(app, deps);
  mountPilotMemory(app, deps);
  mountPilotMobileUpdates(app);
  mountJohnny(app, deps);

  const member =
    (handler: (c: Context, actor: PilotActor) => Promise<Response>) => async (c: Context) => {
      const expectedOrigin = c.req.header("origin");
      const hasCookie = Boolean(c.req.header("cookie"));
      if (
        (expectedOrigin && expectedOrigin !== deps.origin && expectedOrigin !== "rakazo://") ||
        (c.req.method !== "GET" && hasCookie && expectedOrigin !== deps.origin)
      )
        return c.json({ error: "Origine non ammessa." }, 403);
      const actor = await deps.sessionActor(c.req.raw);
      if (!actor) return c.json({ error: "Accedi per continuare." }, 401);
      const response = await runAsTenant(actor, () => handler(c, actor));
      if (response.ok && c.req.method !== "GET") await pilotWorkspaceChanged(deps, actor.spaceId);
      return response;
    };

  app.get(
    `${path}/documents/:id`,
    member(async (c) => {
      const { level } = await visibleArtifact(prisma, c.req.param("id")!);
      return c.json({ level });
    }),
  );
  app.put(
    `${path}/documents/:id`,
    member(async (c, actor) => {
      const input = await readInput(c, z.object({ level: dataLevels }));
      if (!input.success) return c.json({ error: "Scegli il livello del documento." }, 400);
      const id = c.req.param("id")!;
      await setDocumentLevel(prisma, id, input.data.level);
      await recordAuditEvent({
        action: "secondfire.document_level.changed",
        actor: { type: "user", id: actor.userId },
        spaceId: actor.spaceId,
        target: { type: "artifact", id },
        metadata: { level: input.data.level },
      });
      return c.json(input.data);
    }),
  );
  app.put(
    `${path}/model-levels/:level`,
    member(async (c, actor) => {
      const level = dataLevels.exclude(["pubblico", "riservato"]).safeParse(c.req.param("level"));
      const input = await readInput(c, z.object({ blocked: z.boolean() }));
      if (!input.success || !level.success) return c.json({ error: "Regola non valida." }, 400);
      await requireManager(prisma, actor);
      if (input.data.blocked)
        await prisma.$executeRaw`
        INSERT INTO secondfire_model_level_blocks VALUES (${actor.spaceId}, ${level.data}::secondfire_data_level)
        ON CONFLICT DO NOTHING
      `;
      else
        await prisma.$executeRaw`
        DELETE FROM secondfire_model_level_blocks
        WHERE space_id = ${actor.spaceId} AND level = ${level.data}::secondfire_data_level
      `;
      return c.json(input.data);
    }),
  );

  app.post(
    `${path}/deliveries`,
    member(async (c, actor) => {
      const input = await readInput(
        c,
        z.object({ requestId: z.uuid(), artifactId: resourceId, destination: z.url().max(512) }),
      );
      if (!input.success) return c.json({ error: "Indica documento e destinazione." }, 400);
      const delivery = await requestDelivery(
        prisma,
        artifacts,
        actor,
        input.data,
        c.req.raw.signal,
      );
      return c.json(delivery, delivery.status === "pending" ? 202 : 200);
    }),
  );
  app.post(
    `${path}/deliveries/:id/approve`,
    member(async (c, actor) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      const input = await readInput(c, z.object({ choice: deliveryChoices }));
      if (!input.success || !id.success) return c.json({ error: "Scelta non valida." }, 400);
      return c.json(
        await approveDelivery(
          prisma,
          artifacts,
          actor,
          id.data,
          input.data.choice,
          c.req.raw.signal,
        ),
      );
    }),
  );

  app.put(
    `${path}/program-keys/settings`,
    member(async (c, actor) => {
      const input = await readInput(c, z.object({ membersCanCreate: z.boolean() }));
      if (!input.success) return c.json({ error: "Scelta non valida." }, 400);
      const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_role() = 'owner' AS allowed
    `;
      if (!row?.allowed)
        throw new PilotPermissionError("FORBIDDEN", "Solo il titolare può cambiare questa regola.");
      await prisma.$executeRaw`
      INSERT INTO secondfire_key_settings VALUES (${actor.spaceId}, ${input.data.membersCanCreate})
      ON CONFLICT (space_id) DO UPDATE SET members_can_create = EXCLUDED.members_can_create
    `;
      return c.json(input.data);
    }),
  );
  app.get(
    `${path}/program-keys/notices`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const notices = await runAsSystem(
        "read Koala program access notices for the space manager",
        () =>
          prisma.auditEvent.findMany({
            where: {
              spaceId: actor.spaceId,
              action: auditActionFilter("secondfire.program_access.created"),
            },
            orderBy: { createdAt: "desc" },
            take: 50,
            select: { id: true, actorLabel: true, targetId: true, createdAt: true, metadata: true },
          }),
      );
      return c.json({ notices });
    }),
  );
  app.get(
    `${path}/program-keys`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const keys = await prisma.$queryRaw`
        SELECT id, user_id AS "userId", bot_id AS "botId", access, expires_at AS "expiresAt"
        FROM secondfire_manageable_program_keys()
      `;
      return c.json({ keys });
    }),
  );
  app.post(
    `${path}/program-keys`,
    member(async (c, actor) => {
      const session = await deps.requestSession(c.req.raw);
      if (
        !session ||
        !(await deps.auth.hasRecentIdentityConfirmation({
          sessionId: session.sessionId,
          userId: actor.userId,
        }))
      )
        throw new PilotPermissionError(
          "FORBIDDEN",
          "Conferma la tua identità prima di creare una chiave.",
        );
      const input = await readInput(
        c,
        z.object({
          botId: resourceId,
          access: z.enum(["read", "work"]),
          expiresAt: z.iso
            .datetime({ offset: true })
            .transform((value) => new Date(value))
            .nullable(),
        }),
      );
      if (!input.success) return c.json({ error: "Indica agente, accesso e scadenza." }, 400);
      const key = await createProgramKey(prisma, actor, input.data);
      const owners = await prisma.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM secondfire_pilot_notice_owners()
    `;
      await Promise.all(
        owners.map(({ user_id }) =>
          deps.events.publishSpaceChange?.(accountPreferencesChangesScope(user_id), "preferences"),
        ),
      );
      return c.json(key, 201);
    }),
  );
  app.delete(
    `${path}/program-keys/:id`,
    member(async (c) => {
      const id = z.uuid().safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "Chiave non trovata." }, 404);
      const [row] = await prisma.$queryRaw<{ revoked: boolean }[]>`
        SELECT secondfire_revoke_program_key(${id.data}::uuid) AS revoked
      `;
      return row?.revoked ? c.body(null, 204) : c.json({ error: "Chiave non trovata." }, 404);
    }),
  );

  const authenticate = (c: Context, operation: "read" | "work") => {
    const token = c.req.header("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? "";
    return useProgramKey(prisma, token, operation);
  };
  app.get(`${path}/program/agent`, async (c) => {
    const grant = await authenticate(c, "read");
    if (!grant) return c.json({ error: "Chiave non valida." }, 401);
    const agent = await runAsTenant(grant.actor, () =>
      prisma.bot.findFirst({
        where: { id: grant.botId, spaceId: grant.actor.spaceId, archivedAt: null },
        select: { id: true, name: true, description: true },
      }),
    );
    return agent ? c.json(agent) : c.json({ error: "Agente non disponibile." }, 404);
  });
  app.post(`${path}/program/work`, async (c) => {
    const grant = await authenticate(c, "work");
    if (!grant) return c.json({ error: "Chiave non valida." }, 401);
    const input = await readInput(
      c,
      z.object({ text: z.string().trim().min(1).max(8000) }).strict(),
    );
    if (!input.success) return c.json({ error: "Indica il lavoro da avviare." }, 400);
    const work = await deps.startWork(
      grant.actor,
      grant.botId,
      input.data.text,
      c.req.raw.signal,
      programWorkNonce(),
    );
    return c.json({ runId: work.runId }, 202);
  });
}
