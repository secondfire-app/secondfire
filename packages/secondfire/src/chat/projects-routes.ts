import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import * as z from "zod";
import { PilotPermissionError, requireManager } from "../data-levels.js";
import { chatContent, readPilotSpaceRules } from "./content.js";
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
} from "./http.js";

const projectSchema = z.object({ name: title, client: title.optional() });
const teamSchema = z
  .object({
    name: title,
    leaderId: resourceId,
    agents: z.array(resourceId).min(2).max(10),
  })
  .refine(
    ({ agents, leaderId }) => new Set(agents).size === agents.length && agents.includes(leaderId),
  );

export function mountPilotProjects(app: Hono, deps: ChatDependencies) {
  const { prisma } = deps;
  const member = chatRequest(deps);

  app.get(
    `${chatPath}/projects`,
    member(async (c) => {
      const projects = await prisma.$queryRaw`
      SELECT id, name, client_name AS client,
        secondfire_pilot_project_manager(id) AS "canCreatePracticeChat"
      FROM secondfire_pilot_projects ORDER BY name, id LIMIT 200
    `;
      return c.json({ projects });
    }),
  );
  app.post(
    `${chatPath}/projects`,
    member(async (c, actor) => {
      const { name, client } = await parseBody(c, projectSchema);
      const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_insider(${actor.spaceId}) AS allowed
    `;
      if (!row?.allowed)
        throw new PilotPermissionError("FORBIDDEN", "Non puoi aprire una pratica.");
      const id = randomUUID();
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_projects (id, space_id, creator_id, name, client_name)
      VALUES (${id}::uuid, ${actor.spaceId}, ${actor.userId}, ${name}, ${client ?? null})
    `;
      return c.json({ id, name, client }, 201);
    }),
  );

  app.put(
    `${chatPath}/projects/:project/people/:person`,
    member(async (c, actor) => {
      const id = pathId(c, "project");
      const { person } = z.object({ person: resourceId }).parse(c.req.param());
      const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_project_manager(${id}::uuid) AND
        secondfire_pilot_shareable_person(${actor.spaceId}, ${person}) AS allowed
    `;
      if (!row?.allowed)
        throw new PilotPermissionError("NOT_FOUND", "Pratica o persona non trovata.");
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_project_people (project_id, user_id)
      VALUES (${id}::uuid, ${person}) ON CONFLICT DO NOTHING
    `;
      return c.body(null, 204);
    }),
  );
  app.delete(
    `${chatPath}/projects/:project/people/:person`,
    member(async (c) => {
      const id = pathId(c, "project");
      const person = found(c.req.param("person"));
      const deleted = await prisma.$executeRaw`
      DELETE FROM secondfire_pilot_project_people WHERE project_id = ${id}::uuid AND user_id = ${person}
    `;
      if (!deleted) found(undefined);
      return c.body(null, 204);
    }),
  );

  app.get(
    `${chatPath}/teams`,
    member(async (c) => {
      const teams = await prisma.$queryRaw`
      SELECT t.id, t.name, t.leader_id AS "leaderId",
        jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'role', r.role) ORDER BY b.name, b.id) AS agents
      FROM secondfire_pilot_teams t JOIN secondfire_pilot_team_agents a ON a.team_id = t.id
      JOIN bots b ON b.id = a.bot_id AND b."archivedAt" IS NULL
      LEFT JOIN secondfire_pilot_agent_roles r ON r.bot_id = b.id
      GROUP BY t.id ORDER BY t.name, t.id LIMIT 200
    `;
      return c.json({ teams });
    }),
  );
  app.post(
    `${chatPath}/teams`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const { name, leaderId, agents } = await parseBody(c, teamSchema);
      const id = randomUUID();
      await prisma.$transaction(async (tx) => {
        const count = await tx.bot.count({
          where: { id: { in: agents }, spaceId: actor.spaceId, archivedAt: null },
        });
        if (count !== agents.length)
          throw new PilotPermissionError("NOT_FOUND", "Agente non disponibile.");
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_teams (id, space_id, name, leader_id)
        VALUES (${id}::uuid, ${actor.spaceId}, ${name}, ${leaderId})
      `;
        await tx.$executeRaw`
        INSERT INTO secondfire_pilot_team_agents (team_id, bot_id)
        SELECT ${id}::uuid, agent FROM unnest(${agents}::text[]) agent
      `;
      });
      return c.json({ id, name, leaderId }, 201);
    }),
  );

  app.put(
    `${chatPath}/agents/:id/role`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const { role } = await parseBody(c, z.object({ role: title }));
      const bot = await prisma.bot.findFirst({
        where: { id: found(c.req.param("id")), spaceId: actor.spaceId, archivedAt: null },
        select: { id: true, name: true },
      });
      if (!bot) throw new PilotPermissionError("NOT_FOUND", "Agente non disponibile.");
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_agent_roles (bot_id, space_id, role) VALUES (${bot.id}, ${actor.spaceId}, ${role})
      ON CONFLICT (bot_id) DO UPDATE SET role = EXCLUDED.role
    `;
      return c.json({ ...bot, role });
    }),
  );

  app.get(
    `${chatPath}/space-rules`,
    member(async (c, actor) => {
      return c.json({ body: await readPilotSpaceRules(prisma, actor) });
    }),
  );
  app.put(
    `${chatPath}/space-rules`,
    member(async (c, actor) => {
      await requireManager(prisma, actor);
      const { body } = await parseBody(c, z.object({ body: z.union([textBody, z.literal("")]) }));
      const sealed = await chatContent(prisma, actor).seal(
        "koala_pilot_space_rules",
        actor.spaceId,
        actor.spaceId,
        body,
      );
      await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_space_rules (space_id, body) VALUES (${actor.spaceId}, ${sealed})
      ON CONFLICT (space_id) DO UPDATE SET body = EXCLUDED.body
    `;
      return c.json({ body });
    }),
  );
}
