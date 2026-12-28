import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@secondfire/db";
import { recordAuditEvent } from "@secondfire/db";
import type { Hono } from "hono";
import * as z from "zod";
import type { ChatDependencies } from "../chat/http.js";
import {
  chatPath,
  chatRequest,
  found,
  parseBody,
  pathId,
  resourceId,
  title,
  uuid,
} from "../chat/http.js";
import { roomMessages, visibleRoom } from "../chat/rooms.js";
import type { PilotActor } from "../data-levels.js";
import { PilotPermissionError, requireManager } from "../data-levels.js";
import { mountJohnnyBridge } from "./bridge-routes.js";
import type { JohnnyChat, JohnnyEvents } from "./cases.js";
import { changed, chatReadable, followState } from "./cases.js";
import {
  johnnyConfirmWithin,
  johnnyEnabled,
  johnnyPhase,
  johnnyReviewer,
  johnnySilentAfter,
} from "./protocol.js";
import { requestReview, reviewSetting } from "./review.js";

type Dependencies = ChatDependencies & {
  events: JohnnyEvents;
  wakeJohnnyRun: (id: string) => Promise<void>;
};
const path = `${chatPath}/johnny`;
const chatBody = z.object({ id: resourceId, kind: z.enum(["room", "native"]) });

function pendingLessons(prisma: PrismaClient, actor: PilotActor, chat: JohnnyChat) {
  return prisma.$queryRaw<{ id: string; createdAt: Date }[]>`
    SELECT c.id, c.closed_at AS "createdAt" FROM secondfire_johnny_cases c
    JOIN bots b ON b.id = c.caller_bot_id AND b."userId" = ${actor.userId} AND b."archivedAt" IS NULL
    WHERE c.needs_approval AND c.teaching IS NOT NULL AND c.approved_at IS NULL
      AND CASE WHEN ${chat.kind} = 'room' THEN c.room_id::text ELSE c.thread_id END = ${chat.id}
    ORDER BY c.closed_at DESC LIMIT 10
  `;
}
async function status(prisma: PrismaClient, chat: JohnnyChat) {
  const [row] = await prisma.$queryRaw<
    {
      createdAt: Date;
      deliveredAt: Date | null;
      note: string | null;
      noteAt: Date | null;
      closedAt: Date | null;
      bridgeUntil: Date | null;
    }[]
  >`
    SELECT * FROM secondfire_johnny_latest_status(${chat.kind}, ${chat.id})
  `;
  const now = Date.now();
  if (!row || row.closedAt || now >= +row.createdAt + 86_400_000) return null;
  const phase = johnnyPhase(
    { ...row, connected: Boolean(row.bridgeUntil && +row.bridgeUntil > now) },
    now,
  );
  const silentAt =
    row.deliveredAt && Math.max(+row.deliveredAt, row.noteAt ? +row.noteAt : 0) + johnnySilentAfter;
  if (silentAt && now >= silentAt) return { phase: "silent" };
  return {
    phase,
    note: phase === "working" ? row.note : null,
    // These are display deadlines. The client never asks for new data on a timer.
    offlineIn: phase === "received" ? +row.createdAt + johnnyConfirmWithin - now : null,
    silentIn: silentAt ? silentAt - now : null,
  };
}

async function followEligible(prisma: PrismaClient, actor: PilotActor, chat: JohnnyChat) {
  const [eligible] =
    chat.kind === "native"
      ? await prisma.$queryRaw<{ ok: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM threads t JOIN chat_groups g ON g.id = t."groupId"
       WHERE t.id = ${chat.id} AND g."archivedAt" IS NULL AND (g."userId" = ${actor.userId} OR secondfire_pilot_manages(t."spaceId"))) AS ok`
      : await prisma.$queryRaw<{ ok: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM secondfire_pilot_chats c WHERE c.id = ${chat.id}::uuid AND NOT c.practice
        AND c.project_id IS NULL AND secondfire_pilot_chat_manager(c.id) AND EXISTS (
          SELECT 1 FROM secondfire_pilot_chat_people p WHERE p.chat_id = c.id AND p.user_id = ${johnnyReviewer() ?? ""})) AS ok`;
  return eligible?.ok === true;
}

async function setFollow(
  prisma: PrismaClient,
  actor: PilotActor,
  chat: JohnnyChat,
  enabled: boolean,
) {
  if (!(await followEligible(prisma, actor, chat))) found(undefined);
  if (enabled)
    await prisma.$executeRaw`
      INSERT INTO secondfire_johnny_followed (space_id, room_id, thread_id, reader_id)
      VALUES (${actor.spaceId}, ${chat.kind === "room" ? chat.id : null}::uuid,
        ${chat.kind === "native" ? chat.id : null},
        ${chat.kind === "room" ? (johnnyReviewer() ?? null) : null})
      ON CONFLICT DO NOTHING
    `;
  else
    await prisma.$executeRaw`
    DELETE FROM secondfire_johnny_followed WHERE NOT table_room AND
      CASE WHEN ${chat.kind} = 'room' THEN room_id::text ELSE thread_id END = ${chat.id}
  `;
}

export function mountJohnny(app: Hono, deps: Dependencies) {
  if (!johnnyEnabled()) return;
  const { prisma, events } = deps;
  const member = chatRequest(deps);
  const participant = chatRequest(deps, true);
  mountJohnnyBridge(app, deps);
  app.get(
    `${path}/settings`,
    member(async (c, actor) => {
      const settings = await reviewSetting(prisma, actor);
      return c.json({ ...settings, lastCheck: await lastCheck(prisma, actor) });
    }),
  );
  app.put(
    `${path}/settings`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const { enabled } = await parseBody(c, z.object({ enabled: z.boolean() }));
      if (enabled && !johnnyReviewer())
        throw new PilotPermissionError("BAD_REQUEST", "Configura l’account del revisore.");
      const updated = await prisma.$executeRaw`
      INSERT INTO secondfire_johnny_settings (space_id, review_enabled) VALUES (${actor.spaceId}, ${enabled})
      ON CONFLICT (space_id) DO UPDATE SET review_enabled = EXCLUDED.review_enabled
      WHERE secondfire_johnny_settings.review_enabled IS DISTINCT FROM EXCLUDED.review_enabled
    `;
      if (updated)
        await recordAuditEvent({
          action: "secondfire.johnny.review_settings",
          actor: { type: "user", id: actor.userId },
          spaceId: actor.spaceId,
          target: { type: "space", id: actor.spaceId },
          metadata: { enabled },
          outcome: "success",
        });
      await changed(events, actor);
      return c.json({ enabled });
    }),
  );
  app.post(
    `${path}/check`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      if (!(await requestReview(prisma, actor, "button")))
        throw new PilotPermissionError(
          "CONFLICT",
          "Controllo non disponibile. Riprova tra 15 minuti.",
        );
      await changed(events, actor);
      return c.json({ ok: true });
    }),
  );
  app.post(
    `${path}/status`,
    participant(async (c, actor) => {
      const chat = await parseBody(
        c,
        chatBody.refine(({ kind, id }) => kind !== "room" || uuid.safeParse(id).success),
      );
      if (!(await chatReadable(prisma, chat))) found(undefined);
      const follow = await followState(prisma, chat);
      const [setting, state, eligible, lessons, room] = await Promise.all([
        reviewSetting(prisma, actor),
        status(prisma, chat),
        followEligible(prisma, actor, chat),
        pendingLessons(prisma, actor, chat),
        chat.kind === "room" ? visibleRoom(prisma, chat.id) : undefined,
      ]);
      return c.json({
        state,
        followed: Boolean(follow),
        canFollow: eligible && !follow?.table,
        reviewEnabled:
          setting.enabled && setting.reviewerConfigured && !room?.practice && !room?.projectId,
        lessons,
      });
    }),
  );
  app.put(
    `${path}/follow`,
    member(async (c, actor) => {
      const chat = await parseBody(
        c,
        chatBody
          .extend({ enabled: z.boolean() })
          .refine(({ kind, id }) => kind !== "room" || uuid.safeParse(id).success),
      );
      if (!(await chatReadable(prisma, chat))) found(undefined);
      await setFollow(prisma, actor, chat, chat.enabled);
      await changed(events, actor);
      return c.json({ follows: Boolean(await followState(prisma, chat)) });
    }),
  );
  app.get(
    `${path}/tables`,
    member(async (c, actor) => {
      const tables = await prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT c.id, c.name FROM secondfire_johnny_followed f JOIN secondfire_pilot_chats c ON c.id = f.room_id
      WHERE f.table_room ORDER BY c.name, c.id LIMIT 200
    `;
      const [access] = await prisma.$queryRaw<{ canCreate: boolean }[]>`
      SELECT secondfire_pilot_insider(${actor.spaceId}) AS "canCreate"
    `;
      const canCreate = access?.canCreate === true;
      const people = canCreate
        ? await prisma.$queryRaw<{ id: string; name: string }[]>`
        SELECT u.id, u.name FROM space_members m JOIN "user" u ON u.id = m."userId"
        WHERE m."spaceId" = ${actor.spaceId} AND u.id <> ${actor.userId}
          AND secondfire_pilot_shareable_person(${actor.spaceId}, u.id) ORDER BY u.name LIMIT 100
      `
        : [];
      const agents = canCreate
        ? await prisma.bot.findMany({
            where: { spaceId: actor.spaceId, archivedAt: null },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
            take: 100,
          })
        : [];
      return c.json({ tables, canCreate, people, agents });
    }),
  );
  app.post(
    `${path}/tables`,
    member(async (c, actor) => {
      const { name, people, botId } = await parseBody(
        c,
        z.object({
          name: title,
          people: z.array(resourceId).max(50).default([]),
          botId: resourceId.optional(),
        }),
      );
      const id = randomUUID();
      await prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT secondfire_pilot_insider(${actor.spaceId}) AND
          COALESCE(bool_and(secondfire_pilot_shareable_person(${actor.spaceId}, person)), true) AS allowed
         FROM unnest(${people}::text[]) person
      `;
        if (!row?.allowed) found(undefined);
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_chats (id, space_id, creator_id, name) VALUES (${id}::uuid, ${actor.spaceId}, ${actor.userId}, ${name})
      `;
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_chat_people (chat_id, user_id)
        SELECT ${id}::uuid, person FROM unnest(${people}::text[]) person ON CONFLICT DO NOTHING
      `;
        if (botId) {
          const inserted = await tx.$executeRaw`
          INSERT INTO secondfire_pilot_chat_agents (chat_id, bot_id)
          SELECT ${id}::uuid, b.id FROM bots b
          WHERE b.id = ${botId} AND b."spaceId" = ${actor.spaceId} AND b."archivedAt" IS NULL
        `;
          if (!inserted) found(undefined);
        }
        await tx.$executeRaw`
        INSERT INTO secondfire_johnny_followed (space_id, room_id, table_room) VALUES (${actor.spaceId}, ${id}::uuid, true)
      `;
      });
      await changed(events, actor);
      return c.json({ id, name }, 201);
    }),
  );
  app.get(
    `${path}/tables/:chat`,
    member(async (c, actor) => {
      const id = pathId(c, "chat");
      const table = await followState(prisma, { id, kind: "room" });
      if (!table?.table) found(undefined);
      const room = await visibleRoom(prisma, id);
      const [messages, state, lessons, setting, choices] = await Promise.all([
        roomMessages(prisma, actor, id, 100),
        status(prisma, { id, kind: "room" }),
        pendingLessons(prisma, actor, { id, kind: "room" }),
        reviewSetting(prisma, actor),
        prisma.$queryRaw<{ botId: string; name: string; modelId: string }[]>`
        SELECT a."botId", a.name, m.model_id AS "modelId"
        FROM secondfire_pilot_chat_roster(${id}::uuid) a
        JOIN secondfire_pilot_models m ON m.space_id = ${actor.spaceId}
        WHERE secondfire_pilot_can_use(m.model_id, a."botId") ORDER BY m.model_id LIMIT 20
      `,
      ]);
      return c.json({
        ...room,
        ...table,
        messages,
        state,
        choices,
        lessons,
        reviewEnabled: setting.enabled && setting.reviewerConfigured,
      });
    }),
  );
  app.post(
    `${path}/tables/:chat/ack`,
    member(async (c, actor) => {
      const id = pathId(c, "chat");
      const table = await followState(prisma, { id, kind: "room" });
      if (!table?.table) found(undefined);
      await prisma.$executeRaw`
      INSERT INTO secondfire_johnny_acknowledgements (room_id, user_id)
      VALUES (${id}::uuid, ${actor.userId}) ON CONFLICT DO NOTHING
    `;
      return c.json({ acknowledged: true });
    }),
  );
  app.post(
    `${path}/lessons/:case/approve`,
    member(async (c, actor) => {
      const id = pathId(c, "case");
      const [row] = await prisma.$queryRaw<{ updated: boolean }[]>`
      SELECT secondfire_johnny_approve_lesson(${id}::uuid) AS updated
    `;
      if (!row?.updated) found(undefined);
      await recordAuditEvent({
        action: "secondfire.johnny.approve_lesson",
        actor: { type: "user", id: actor.userId },
        spaceId: actor.spaceId,
        target: { type: "johnny_case", id },
        outcome: "success",
      });
      return c.json({ ok: true });
    }),
  );
}

async function lastCheck(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<{ at: Date; status: string; source: string }[]>`
    SELECT requested_at AS at, check_source AS source, CASE WHEN check_state = 'running' AND requested_at < statement_timestamp() - interval '15 minutes'
      THEN 'failed' ELSE check_state END AS status FROM secondfire_johnny_settings WHERE space_id = ${actor.spaceId} AND check_id IS NOT NULL
  `;
  return row ? { ...row, at: row.at.toISOString() } : null;
}
