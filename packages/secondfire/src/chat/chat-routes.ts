import { randomUUID } from "node:crypto";
import type { AgentRuntime } from "@secondfire/adapter-kit";
import type { Hono } from "hono";
import * as z from "zod";
import { PilotPermissionError, requireManager } from "../data-levels.js";
import type { JohnnyEvents } from "../johnny/cases.js";
import { changed, johnnyMessageKind, openCase } from "../johnny/cases.js";
import { canUsePilotModel } from "../model-grants.js";
import { currentWebAliasAccess } from "../web-alias-access.js";
import { mountPilotAnswers, practiceModel } from "./answers.js";
import { chatContent } from "./content.js";
import type { ChatDependencies } from "./http.js";
import {
  chatPath,
  chatRequest,
  found,
  parseBody,
  pathId,
  resourceId,
  textBody,
  title,
  uuid,
} from "./http.js";
import { roomMessages, visibleRoom } from "./rooms.js";

const chatSchema = z
  .object({
    name: title,
    projectId: uuid.optional(),
    teamId: uuid.optional(),
    practice: z.boolean().default(false),
    agents: z.array(resourceId).max(10).default([]),
    people: z.array(resourceId).max(50).default([]),
  })
  .refine(
    ({ practice, projectId, teamId, agents, people }) =>
      !practice ||
      (projectId !== undefined &&
        teamId === undefined &&
        agents.length <= 1 &&
        people.length === 0),
  );

export function mountPilotChats(
  app: Hono,
  deps: ChatDependencies & { runtime: AgentRuntime; events: JohnnyEvents },
) {
  const { prisma } = deps;
  const member = chatRequest(deps);
  const participant = chatRequest(deps, true);
  const roster = (id: string) =>
    prisma.$queryRaw`SELECT * FROM secondfire_pilot_chat_roster(${id}::uuid)`;
  app.get(
    `${chatPath}/chats`,
    participant(async (c) => {
      const webAlias = currentWebAliasAccess();
      const chats = await prisma.$queryRaw<
        {
          id: string;
          name: string;
          practice: boolean;
          projectId: string | null;
          teamId: string | null;
          canManageInvites: boolean;
        }[]
      >`
      SELECT id, name, practice,
        CASE WHEN secondfire_pilot_project_reader(project_id) THEN project_id END AS "projectId",
        CASE WHEN secondfire_pilot_insider(space_id) THEN team_id END AS "teamId",
        (practice AND secondfire_pilot_chat_manager(id)) AS "canManageInvites"
      FROM secondfire_pilot_chats ORDER BY name, id LIMIT 200
    `;
      return c.json({
        chats: webAlias ? chats.map((chat) => ({ ...chat, canManageInvites: false })) : chats,
      });
    }),
  );
  app.post(
    `${chatPath}/chats`,
    member(async (c, actor) => {
      const input = await parseBody(c, chatSchema);
      const id = randomUUID();
      await prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<{ allowed: boolean; exists: boolean }[]>`
        SELECT secondfire_pilot_insider(${actor.spaceId})
          AND (CASE WHEN ${input.practice}
            THEN secondfire_pilot_project_manager(${input.projectId ?? null}::uuid)
            ELSE ${input.projectId ?? null}::uuid IS NULL OR secondfire_pilot_project_reader(${input.projectId ?? null}::uuid)
          END)
          AND (${input.teamId ?? null}::uuid IS NULL OR EXISTS (
            SELECT 1 FROM secondfire_pilot_teams WHERE id = ${input.teamId ?? null}::uuid
          )) AS allowed,
          EXISTS (SELECT 1 FROM secondfire_pilot_chats WHERE project_id = ${input.projectId ?? null}::uuid AND practice) AS exists
      `;
        if (!row?.allowed)
          throw new PilotPermissionError("NOT_FOUND", "Pratica o squadra non disponibile.");
        if (row.exists && input.practice)
          throw new PilotPermissionError(
            "CONFLICT",
            "La pratica ha già una chat con il commercialista.",
          );
        const available = await tx.bot.count({
          where: {
            id: { in: input.agents },
            spaceId: actor.spaceId,
            archivedAt: null,
          },
        });
        if (available !== new Set(input.agents).size)
          throw new PilotPermissionError("NOT_FOUND", "Agente non disponibile.");
        const [people] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT COALESCE(bool_and(secondfire_pilot_shareable_person(${actor.spaceId}, person)), true) AS allowed
        FROM unnest(${input.people}::text[]) person
      `;
        if (!people?.allowed)
          throw new PilotPermissionError("NOT_FOUND", "Persona non disponibile.");
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_chats (id, space_id, creator_id, project_id, team_id, name, practice)
        VALUES (${id}::uuid, ${actor.spaceId}, ${actor.userId}, ${input.projectId ?? null}::uuid,
          ${input.teamId ?? null}::uuid, ${input.name}, ${input.practice})
      `;
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_chat_agents (chat_id, bot_id)
        SELECT ${id}::uuid, agent FROM unnest(${input.agents}::text[]) agent ON CONFLICT DO NOTHING
      `;
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_chat_people (chat_id, user_id)
        SELECT ${id}::uuid, person FROM unnest(${input.people}::text[]) person ON CONFLICT DO NOTHING
      `;
      });
      return c.json({ id, name: input.name }, 201);
    }),
  );

  app.get(
    `${chatPath}/chats/:chat`,
    participant(async (c, actor) => {
      const id = pathId(c, "chat");
      const { name, practice } = await visibleRoom(prisma, id);
      const agents = await roster(id);
      const model = practice ? await practiceModel(prisma, id) : undefined;
      const canAskPractice = Boolean(
        model && (await canUsePilotModel(prisma, { ...model, spaceId: actor.spaceId })),
      );
      return c.json({ id, name, practice, agents, canAskPractice });
    }),
  );
  app.get(
    `${chatPath}/chats/:chat/messages`,
    participant(async (c, actor) => {
      const id = pathId(c, "chat");
      await visibleRoom(prisma, id);
      return c.json({ messages: await roomMessages(prisma, actor, id, 100) });
    }),
  );
  app.post(
    `${chatPath}/chats/:chat/messages`,
    participant(async (c, actor) => {
      const chatId = pathId(c, "chat");
      const { body, replyTo } = await parseBody(
        c,
        z.object({ body: textBody, replyTo: uuid.optional() }),
      );
      await visibleRoom(prisma, chatId);
      if (replyTo) {
        const [row] = (await prisma.$queryRaw`
        SELECT 1 FROM secondfire_pilot_chat_messages WHERE chat_id = ${chatId}::uuid AND id = ${replyTo}::uuid
      `) as unknown[];
        found(row);
      }
      const id = randomUUID();
      const sealed = await chatContent(prisma, actor).seal(
        "koala_pilot_chat_messages",
        id,
        chatId,
        body,
      );
      const forwarded = await prisma.$transaction(async (tx) => {
        const chat = { id: chatId, kind: "room" as const };
        const kind = await johnnyMessageKind(tx, actor, chat, { text: body });
        await tx.$executeRaw`
          INSERT INTO secondfire_pilot_chat_messages (id, chat_id, author_id, author_name, body, reply_id)
          VALUES (${id}::uuid, ${chatId}::uuid, ${actor.userId}, ${actor.name}, ${sealed}, ${replyTo ?? null}::uuid)
        `;
        return (
          kind && openCase(tx, prisma, actor, chat, { kind, text: body, source: `message:${id}` })
        );
      });
      if (forwarded) await changed(deps.events, actor);
      return c.json({ id, body, replyTo }, 201);
    }),
  );

  app.put(
    `${chatPath}/chats/:chat/people/:person`,
    member(async (c, actor) => {
      const chat = pathId(c, "chat");
      const person = found(c.req.param("person"));
      const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_chat_manager(${chat}::uuid)
        AND secondfire_pilot_shareable_person(${actor.spaceId}, ${person})
        AND EXISTS (SELECT 1 FROM secondfire_pilot_chats WHERE id = ${chat}::uuid AND NOT practice) AS allowed
    `;
      if (!row?.allowed)
        throw new PilotPermissionError("NOT_FOUND", "Chat o persona non disponibile.");
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_chat_people (chat_id, user_id)
      VALUES (${chat}::uuid, ${person}) ON CONFLICT DO NOTHING
    `;
      return c.body(null, 204);
    }),
  );
  app.delete(
    `${chatPath}/chats/:chat/people/:person`,
    member(async (c) => {
      const chat = pathId(c, "chat");
      const person = found(c.req.param("person"));
      const deleted = await prisma.$executeRaw`
      DELETE FROM secondfire_pilot_chat_people WHERE chat_id = ${chat}::uuid AND user_id = ${person}
    `;
      if (!deleted) found(undefined);
      return c.body(null, 204);
    }),
  );

  const emailSchema = z
    .email()
    .max(254)
    .transform((email) => email.toLowerCase());
  app.get(
    `${chatPath}/chats/:chat/invites`,
    member(async (c) => {
      const chat = pathId(c, "chat");
      const invites = await prisma.$queryRaw`
      SELECT email, expires_at AS "expiresAt", accepted_user_id IS NOT NULL AS accepted
      FROM secondfire_pilot_chat_invites WHERE chat_id = ${chat}::uuid ORDER BY email
    `;
      return c.json({ invites });
    }),
  );
  app.post(
    `${chatPath}/chats/:chat/invites`,
    member(async (c) => {
      const chat = pathId(c, "chat");
      const { email } = await parseBody(c, z.object({ email: emailSchema }));
      const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT practice AND secondfire_pilot_chat_manager(id) AS allowed FROM secondfire_pilot_chats WHERE id = ${chat}::uuid
    `;
      if (!row?.allowed)
        throw new PilotPermissionError("NOT_FOUND", "Chat della pratica non disponibile.");
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_chat_invites (chat_id, email) VALUES (${chat}::uuid, ${email})
      ON CONFLICT (chat_id, email) DO UPDATE SET expires_at = EXCLUDED.expires_at
      WHERE secondfire_pilot_chat_invites.accepted_user_id IS NULL
    `;
      return c.body(null, 204);
    }),
  );
  app.post(
    `${chatPath}/chats/:chat/accept-invite`,
    participant(async (c) => {
      const chat = pathId(c, "chat");
      const [row] = await prisma.$queryRaw<{ accepted: boolean }[]>`
      SELECT secondfire_pilot_accept_practice_invite(${chat}::uuid) AS accepted
    `;
      if (!row?.accepted) throw new PilotPermissionError("NOT_FOUND", "Invito non disponibile.");
      return c.body(null, 204);
    }),
  );
  app.delete(
    `${chatPath}/chats/:chat/invites`,
    member(async (c) => {
      const chat = pathId(c, "chat");
      const { email } = await parseBody(c, z.object({ email: emailSchema }));
      const deleted = await prisma.$executeRaw`
      DELETE FROM secondfire_pilot_chat_invites WHERE chat_id = ${chat}::uuid AND email = ${email}
    `;
      if (!deleted) found(undefined);
      return c.body(null, 204);
    }),
  );

  app.put(
    `${chatPath}/chats/:chat/model`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const id = pathId(c, "chat");
      const { botId, modelId } = await parseBody(
        c,
        z.object({ botId: resourceId, modelId: resourceId }),
      );
      const room = await visibleRoom(prisma, id);
      const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_can_use(${modelId}, ${botId}) AND EXISTS (
        SELECT 1 FROM secondfire_pilot_chat_agents WHERE chat_id = ${id}::uuid AND bot_id = ${botId}
      ) AS allowed
    `;
      if (!room.practice || !row?.allowed)
        throw new PilotPermissionError(
          "FORBIDDEN",
          "La pratica richiede un modello aziendale concesso.",
        );
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_practice_models (chat_id, bot_id, payer_id, model_id)
      VALUES (${id}::uuid, ${botId}, ${actor.userId}, ${modelId})
      ON CONFLICT (chat_id) DO UPDATE SET bot_id = EXCLUDED.bot_id, payer_id = EXCLUDED.payer_id,
        model_id = EXCLUDED.model_id
    `;
      return c.json({ botId, modelId, payer: "company" });
    }),
  );
  mountPilotAnswers(app, deps, participant);
}
