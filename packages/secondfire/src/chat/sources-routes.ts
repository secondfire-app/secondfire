import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@secondfire/db";
import { lockOwner } from "@secondfire/db";
import type { Hono } from "hono";
import * as z from "zod";
import type { DataLevel } from "../data-levels.js";
import { dataLevels, PilotPermissionError } from "../data-levels.js";
import { chatContent } from "./content.js";
import type { ChatActor, ChatDependencies } from "./http.js";
import { chatPath, chatRequest, found, parseBody, pathId, textBody, title, uuid } from "./http.js";
import { roomMessages, visibleRoom } from "./rooms.js";

type SourceBody = {
  id: string;
  sourceId: string;
  name: string;
  version: number;
  level: DataLevel;
  body: string;
};
export async function visibleSourceBody(
  prisma: PrismaClient,
  actor: ChatActor,
  id: string,
  chatId?: string,
) {
  const [row] = await prisma.$queryRaw<SourceBody[]>`
    SELECT v.id, s.id AS "sourceId", s.name, v.version, v.level::text, v.body
    FROM secondfire_pilot_source_versions v JOIN secondfire_pilot_sources s ON s.id = v.source_id
    WHERE v.id = ${id}::uuid AND (${chatId ?? null}::uuid IS NULL OR s.chat_id = ${chatId ?? null}::uuid OR EXISTS (
      SELECT 1 FROM secondfire_pilot_chats c WHERE c.id = ${chatId ?? null}::uuid
        AND NOT c.practice AND c.project_id = s.project_id
    ))
  `;
  const source = found(row);
  return {
    ...source,
    body: await chatContent(prisma, actor).open(
      "koala_pilot_source_versions",
      id,
      source.sourceId,
      source.body,
    ),
  };
}

const contentSchema = z.object({ body: textBody, level: dataLevels.default("privato") });
const sourceSchema = contentSchema
  .extend({ name: title, projectId: uuid.optional(), chatId: uuid.optional() })
  .refine(({ projectId, chatId }) => Boolean(projectId) !== Boolean(chatId));

async function createSource(
  prisma: PrismaClient,
  actor: ChatActor,
  input: z.infer<typeof sourceSchema>,
) {
  const sourceId = randomUUID();
  const id = randomUUID();
  const body = await chatContent(prisma, actor).seal(
    "koala_pilot_source_versions",
    id,
    sourceId,
    input.body,
  );
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_sources (id, project_id, chat_id, creator_id, name)
      VALUES (${sourceId}::uuid, ${input.projectId ?? null}::uuid, ${input.chatId ?? null}::uuid,
        ${actor.userId}, ${input.name})
    `;
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_source_versions (id, source_id, version, level, body)
      VALUES (${id}::uuid, ${sourceId}::uuid, 1, ${input.level}::secondfire_data_level, ${body})
    `;
  });
  return { id, sourceId, version: 1, level: input.level };
}

async function appendVersion(
  prisma: PrismaClient,
  actor: ChatActor,
  sourceId: string,
  input: z.infer<typeof contentSchema>,
) {
  const id = randomUUID();
  const body = await chatContent(prisma, actor).seal(
    "koala_pilot_source_versions",
    id,
    sourceId,
    input.body,
  );
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, sourceId, "secondfire-source-version");
    const [row] = await tx.$queryRaw<{ id: string; practice: boolean }[]>`
      SELECT s.id, COALESCE(c.practice, false) AS practice FROM secondfire_pilot_sources s
      LEFT JOIN secondfire_pilot_chats c ON c.id = s.chat_id
      WHERE s.id = ${sourceId}::uuid AND s.creator_id = ${actor.userId}
    `;
    if (found(row).practice && input.level === "riservato")
      throw new PilotPermissionError(
        "FORBIDDEN",
        "La chat del commercialista non accetta documenti riservati.",
      );
    const [inserted] = await tx.$queryRaw<{ version: number }[]>`
      INSERT INTO secondfire_pilot_source_versions (id, source_id, version, level, body)
      SELECT ${id}::uuid, ${sourceId}::uuid, COALESCE(max(version), 0) + 1,
        ${input.level}::secondfire_data_level, ${body} FROM secondfire_pilot_source_versions WHERE source_id = ${sourceId}::uuid
      RETURNING version
    `;
    return { id, sourceId, version: found(inserted).version, level: input.level };
  });
}
export function mountPilotSources(app: Hono, deps: ChatDependencies) {
  const { prisma } = deps;
  const participant = chatRequest(deps, true);
  app.get(
    `${chatPath}/sources`,
    participant(async (c) => {
      const selector = z
        .object({ projectId: uuid.optional(), chatId: uuid.optional() })
        .refine(({ projectId, chatId }) => Boolean(projectId) !== Boolean(chatId))
        .safeParse(c.req.query());
      if (!selector.success)
        throw new PilotPermissionError("BAD_REQUEST", "Scegli una chat o una pratica.");
      const { projectId, chatId } = selector.data;
      const sources = await prisma.$queryRaw`
      SELECT s.id, s.name, v.id AS "versionId", v.version, v.level::text
      FROM secondfire_pilot_sources s JOIN secondfire_pilot_source_versions v ON v.source_id = s.id
      WHERE s.project_id = ${projectId ?? null}::uuid OR s.chat_id = ${chatId ?? null}::uuid
      ORDER BY s.name, s.id, v.version DESC LIMIT 200
    `;
      return c.json({ sources });
    }),
  );
  app.get(
    `${chatPath}/source-versions/:version`,
    participant(async (c, actor) =>
      c.json(await visibleSourceBody(prisma, actor, pathId(c, "version"))),
    ),
  );
  app.post(
    `${chatPath}/sources`,
    participant(async (c, actor) => {
      const input = await parseBody(c, sourceSchema);
      const { projectId, chatId } = input;
      const [row] = await prisma.$queryRaw<{ allowed: boolean; practice: boolean }[]>`
      SELECT (secondfire_pilot_project_reader(${projectId ?? null}::uuid) OR
        secondfire_pilot_chat_reader(${chatId ?? null}::uuid)) AS allowed,
        EXISTS (SELECT 1 FROM secondfire_pilot_chats WHERE id = ${chatId ?? null}::uuid AND practice) AS practice
    `;
      if (!row?.allowed)
        throw new PilotPermissionError("NOT_FOUND", "Destinazione non disponibile.");
      if (row.practice && input.level === "riservato")
        throw new PilotPermissionError(
          "FORBIDDEN",
          "La chat del commercialista non accetta documenti riservati.",
        );
      return c.json(await createSource(prisma, actor, input), 201);
    }),
  );
  app.post(
    `${chatPath}/projects/:project/excerpts`,
    chatRequest(deps)(async (c, actor) => {
      const projectId = pathId(c, "project");
      const { chatId, messageId, body, name } = await parseBody(
        c,
        z.object({ chatId: uuid, messageId: uuid, name: title, body: textBody }),
      );
      const [project] = (await prisma.$queryRaw`
      SELECT id FROM secondfire_pilot_projects WHERE id = ${projectId}::uuid
    `) as unknown[];
      found(project);
      const room = await visibleRoom(prisma, chatId);
      const [message] = await roomMessages(prisma, actor, chatId, 1, messageId);
      if (room.practice || message?.authorId !== actor.userId || !message.body.includes(body))
        throw new PilotPermissionError("FORBIDDEN", "Scegli un estratto di un tuo messaggio.");
      return c.json(
        await createSource(prisma, actor, { projectId, name, body, level: message.level }),
        201,
      );
    }),
  );
  app.post(
    `${chatPath}/sources/:source/versions`,
    participant(async (c, actor) =>
      c.json(
        await appendVersion(prisma, actor, pathId(c, "source"), await parseBody(c, contentSchema)),
        201,
      ),
    ),
  );
}
