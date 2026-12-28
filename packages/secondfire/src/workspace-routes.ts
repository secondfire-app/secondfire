import type { MenuStatus } from "@secondfire/secondfire-brand/menu";
import type { Hono } from "hono";
import * as z from "zod";
import type { ChatDependencies } from "./chat/http.js";
import { chatPath, chatRequest, parseBody, resourceId } from "./chat/http.js";
import { canChangeDocumentLevel, requireManager } from "./data-levels.js";
import { configuredPilotDeliveries, pilotDeliveryMaxBytes } from "./deliveries.js";
import { personalModelSettings, setPersonalModelsEnabled } from "./model-grants.js";
import {
  companyModelLabel,
  configuredLocalModels,
  gatewayModel,
  pilotModelConfigured,
} from "./models/config.js";

import { readPilotNews } from "./news.js";
import { currentWebAliasAccess, webAliasRestrictedFor } from "./web-alias-access.js";

export function mountPilotWorkspace(app: Hono, deps: ChatDependencies) {
  const { prisma } = deps;
  const member = chatRequest(deps);
  app.get(
    `${chatPath}/menu`,
    member(async (c, actor) => {
      const [news, [row]] = await Promise.all([
        // A missing or malformed bulletin must not hide pending deliveries.
        readPilotNews().catch(() => []),
        prisma.$queryRaw<{ pending: boolean }[]>`
          SELECT EXISTS (
            SELECT FROM secondfire_document_deliveries
            WHERE space_id = ${actor.spaceId} AND status = 'pending'
          ) AS pending
        `,
      ]);
      return c.json({
        hasNews: news.length > 0,
        pendingDeliveries: row?.pending === true,
      } satisfies MenuStatus);
    }),
  );
  app.get(
    `${chatPath}/workspace`,
    chatRequest(
      deps,
      true,
    )(async (c, actor) => {
      const [access] = await prisma.$queryRaw<{ manage: boolean; member: boolean }[]>`
      SELECT secondfire_pilot_manages(${actor.spaceId}) AS manage, secondfire_pilot_insider(${actor.spaceId}) AS member
    `;
      const agents = access?.member
        ? await prisma.bot.findMany({
            where: { spaceId: actor.spaceId, archivedAt: null },
            select: { id: true, name: true, color: true },
            orderBy: { name: "asc" },
          })
        : [];
      const personal = access?.member ? await personalModelSettings(prisma, actor) : undefined;
      return c.json({
        access,
        agents,
        personalModels: personal?.canEdit ? { enabled: personal.enabled } : undefined,
        ...(webAliasRestrictedFor(currentWebAliasAccess(), actor.userId)
          ? { restrictedWebAlias: true }
          : {}),
      });
    }),
  );

  app.get(
    `${chatPath}/model-grants`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const [people, grants] = await Promise.all([
        prisma.$queryRaw<{ id: string; name: string }[]>`
        SELECT u.id, u.name || ' · ' || u.email AS name
        FROM space_members m JOIN "user" u ON u.id = m."userId"
        WHERE m."spaceId" = ${actor.spaceId} AND secondfire_pilot_can_grant_person(m."spaceId", m."userId")
        ORDER BY name, u.id
      `,
        prisma.$queryRaw<{ modelId: string; id: string; type: "person" | "agent"; name: string }[]>`
        SELECT p.model_id AS "modelId", p.user_id AS id, 'person' AS type, u.name || ' · ' || u.email AS name
        FROM secondfire_pilot_people p JOIN "user" u ON u.id = p.user_id WHERE p.space_id = ${actor.spaceId}
        UNION ALL
        SELECT a.model_id, a.bot_id, 'agent', b.name
        FROM secondfire_pilot_agents a JOIN bots b ON b.id = a.bot_id WHERE a.space_id = ${actor.spaceId}
        ORDER BY name, id
      `,
      ]);
      const models = [
        ...new Set([
          ...configuredLocalModels().filter(pilotModelConfigured),
          ...grants.map(({ modelId }) => modelId),
        ]),
      ].map((id) => ({
        id,
        name: companyModelLabel(id),
        method: gatewayModel(id)?.method ?? "consumption",
      }));
      return c.json({ people, grants, models });
    }),
  );

  app.put(
    `${chatPath}/personal-models`,
    member(async (c, actor) => {
      const { enabled } = await parseBody(c, z.object({ enabled: z.boolean() }).strict());
      await setPersonalModelsEnabled(prisma, actor, enabled);
      return c.body(null, 204);
    }),
  );

  app.delete(
    `${chatPath}/model-grants`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const { modelId, id, type } = await parseBody(
        c,
        z.object({
          modelId: resourceId,
          id: resourceId,
          type: z.enum(["person", "agent"]),
        }),
      );
      if (type === "person")
        await prisma.$executeRaw`
        DELETE FROM secondfire_pilot_people WHERE space_id = ${actor.spaceId} AND model_id = ${modelId} AND user_id = ${id}
      `;
      else
        await prisma.$executeRaw`
        DELETE FROM secondfire_pilot_agents WHERE space_id = ${actor.spaceId} AND model_id = ${modelId} AND bot_id = ${id}
      `;
      return c.body(null, 204);
    }),
  );

  app.get(
    `${chatPath}/levels-and-approvals`,
    member(async (c, actor) => {
      const destinations = configuredPilotDeliveries();
      const [documents, deliveries, blocked, erasureReceipts] = await Promise.all([
        prisma.$queryRaw`
        SELECT a.id, a.name, COALESCE(l.level, 'privato')::text AS level,
          ${canChangeDocumentLevel} AS "canChangeLevel",
          (${destinations.length > 0} AND secondfire_pilot_insider(a."spaceId")
            AND a.size <= ${pilotDeliveryMaxBytes} AND l.level IS DISTINCT FROM 'riservato') AS "canRequestDelivery"
        FROM artifacts a LEFT JOIN secondfire_document_levels l ON l.artifact_id = a.id
        WHERE a."spaceId" = ${actor.spaceId} ORDER BY a."createdAt" DESC, a.id LIMIT 100
      `,
        prisma.$queryRaw`
        SELECT d.id, a.name, d.destination, d.level::text, d.status,
          (d.status = 'pending' AND d.destination = ANY(${destinations.map(({ href }) => href)}::text[])
            AND a.size <= ${pilotDeliveryMaxBytes} AND COALESCE(l.level, 'privato') = d.level
            AND d.level <> 'riservato') AS "canApprove"
        FROM secondfire_document_deliveries d JOIN artifacts a ON a.id = d.artifact_id
        LEFT JOIN secondfire_document_levels l ON l.artifact_id = a.id
        WHERE d.space_id = ${actor.spaceId} ORDER BY (d.status = 'pending') DESC, d.created_at DESC LIMIT 100
      `,
        prisma.$queryRaw`
        SELECT level::text FROM secondfire_model_level_blocks WHERE space_id = ${actor.spaceId}
      `,
        prisma.$queryRaw`
        SELECT r.id::text, r.deleted_personal AS "deletedPersonal",
          r.anonymized_shared AS "anonymizedShared", r.created_at AS "createdAt",
          COALESCE(
            CASE WHEN r.space_id IS NOT NULL THEN s.name END,
            NULLIF(r.space_name, ''),
            'spazio eliminato'
          ) AS "spaceName"
        FROM secondfire_pilot_erasure_receipts r
        JOIN spaces s ON s.id = ${actor.spaceId}
        WHERE r.space_id = s.id
          OR (r.space_id IS NULL AND r.organization_id = s."organizationId")
        ORDER BY r.created_at DESC, r.id DESC LIMIT 100
      `,
      ]);
      return c.json({ documents, deliveries, blocked, erasureReceipts });
    }),
  );
}
