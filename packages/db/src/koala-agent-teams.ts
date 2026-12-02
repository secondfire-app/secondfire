import { randomUUID } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import type { KoalaAccessScope } from "./koala-access.js";
import { koalaAccessForBot, koalaCompanyRole } from "./koala-access.js";

/**
 * Koala fork, team (21/11/2026), proposal approved by the owner (case b00c4373): a team is like an
 * agent made of agents, with a name, its members, a leader among them and who created it. It has
 * many chats (koala_chats with "teamId", the leader as the chat's agent) and a whole team can join
 * any chat (koala_chats_teams). The owner and administrators create teams; they and the creator
 * change and delete them. A person sees a team only if they can use every agent in it.
 */
type Tx = Prisma.TransactionClient;
export type KoalaAgentTeam = {
  id: string;
  name: string;
  leaderBotId: string;
  members: Array<{ id: string; name: string }>;
  createdByName: string;
  canEdit: boolean;
};

export const KOALA_TEAM_MEMBERS_MAX = 10;

/** People who see a chat of this team (or with it) but could not use the agents it would have. */
export class KoalaTeamRefusedError extends Error {
  constructor(
    readonly userIds: string[],
    readonly reason: "readers" = "readers",
  ) {
    super("Everyone who sees the team's chats must be able to use its agents");
    this.name = "KoalaTeamRefusedError";
  }
}

const managers = new Set(["owner", "companyAdmin"]);

export async function koalaUsesAgents(
  tx: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  userId: string,
  botIds: readonly string[],
) {
  for (const botId of botIds)
    if ((await koalaAccessForBot(tx, { ...scope, userId }, botId)).level === "hidden") return false;
  return true;
}

/** The team's current agents, in the order they joined. */
export function koalaTeamMembers(tx: Pick<PrismaClient, "$queryRaw">, teamId: string) {
  return tx.$queryRaw<Array<{ id: string; name: string }>>`
    SELECT b.id,b.name FROM koala_agent_team_members m JOIN bots b ON b.id=m."botId"
    WHERE m."teamId"=${teamId} AND b."archivedAt" IS NULL ORDER BY m."createdAt",b.id`;
}

/** Everyone who can read a chat that has this team in it. */
async function teamChatReaders(tx: Tx, scope: KoalaAccessScope, teamId: string) {
  const rows = await tx.$queryRaw<Array<{ userId: string }>>`
    SELECT DISTINCT m."userId" FROM koala_chats_teams kt JOIN space_members m ON m."spaceId"=kt."spaceId"
    WHERE kt."teamId"=${teamId} AND m."spaceId"=${scope.spaceId}
      AND koala_can_read_thread(kt."threadId",m."userId")`;
  return rows.map((row) => row.userId);
}

export function createKoalaAgentTeamsService(prisma: PrismaClient) {
  const transaction = <T>(scope: KoalaAccessScope, work: (tx: Tx) => Promise<T>) =>
    runAsSystem("Koala agent teams with explicit role and agent access checks", () =>
      prisma.$transaction(async (tx) => {
        if (!(await koalaCompanyRole(tx, scope))) throw new IsolationError();
        return work(tx);
      }),
    );
  const role = async (tx: Tx, scope: KoalaAccessScope) => koalaCompanyRole(tx, scope);
  const view = async (
    tx: Tx,
    scope: KoalaAccessScope,
    row: {
      id: string;
      name: string;
      leaderBotId: string;
      createdByUserId: string;
      createdByName: string;
    },
  ): Promise<KoalaAgentTeam | null> => {
    const members = await koalaTeamMembers(tx, row.id);
    if (
      !(await koalaUsesAgents(
        tx,
        scope,
        scope.userId,
        members.map((member) => member.id),
      ))
    )
      return null;
    const mine = await role(tx, scope);
    return {
      id: row.id,
      name: row.name,
      leaderBotId: row.leaderBotId,
      members,
      createdByName: row.createdByName,
      canEdit: managers.has(mine ?? "") || row.createdByUserId === scope.userId,
    };
  };
  const load = async (tx: Tx, scope: KoalaAccessScope, teamId: string) => {
    const [row] = await tx.$queryRaw<
      Array<{
        id: string;
        name: string;
        leaderBotId: string;
        createdByUserId: string;
        createdByName: string;
      }>
    >`SELECT id,name,"leaderBotId","createdByUserId","createdByName" FROM koala_agent_teams
      WHERE id=${teamId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
    const team = row ? await view(tx, scope, row) : null;
    if (!row || !team) throw new IsolationError();
    return { row, team };
  };
  /** Agents of the space the person can use, in the order asked; nothing else. */
  const agents = async (tx: Tx, scope: KoalaAccessScope, botIds: readonly string[]) => {
    const unique = [...new Set(botIds)];
    if (!unique.length || unique.length > KOALA_TEAM_MEMBERS_MAX)
      throw new ClientError("BAD_REQUEST", `A team has 1 to ${KOALA_TEAM_MEMBERS_MAX} agents`);
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM bots WHERE id=ANY(${unique}::text[]) AND "spaceId"=${scope.spaceId} AND "archivedAt" IS NULL`;
    if (rows.length !== unique.length || !(await koalaUsesAgents(tx, scope, scope.userId, unique)))
      throw new IsolationError();
    return unique;
  };
  const name = (value: string) => {
    const text = value.trim();
    if (!text || text.length > 80) throw new ClientError("BAD_REQUEST", "Choose a team name");
    return text;
  };
  const taken = async (tx: Tx, scope: KoalaAccessScope, text: string, except?: string) => {
    const [row] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_agent_teams WHERE "spaceId"=${scope.spaceId} AND lower(btrim(name))=lower(${text})
        AND (${except ?? null}::text IS NULL OR id<>${except ?? null})`;
    if (row) throw new ClientError("CONFLICT", "A team with this name already exists");
  };
  return {
    list: (scope: KoalaAccessScope) =>
      transaction(scope, async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            name: string;
            leaderBotId: string;
            createdByUserId: string;
            createdByName: string;
          }>
        >`SELECT id,name,"leaderBotId","createdByUserId","createdByName" FROM koala_agent_teams
          WHERE "spaceId"=${scope.spaceId} ORDER BY lower(name),id`;
        const teams: KoalaAgentTeam[] = [];
        for (const row of rows) {
          const team = await view(tx, scope, row);
          if (team) teams.push(team);
        }
        return {
          teams,
          canCreate: managers.has((await role(tx, scope)) ?? ""),
        };
      }),
    get: (scope: KoalaAccessScope, teamId: string) =>
      transaction(scope, async (tx) => (await load(tx, scope, teamId)).team),
    create: (
      scope: KoalaAccessScope,
      input: { name: string; botIds: string[]; leaderBotId: string },
    ) =>
      transaction(scope, async (tx) => {
        if (!managers.has((await role(tx, scope)) ?? ""))
          throw new ClientError(
            "FORBIDDEN",
            "Only the owner and company administrators can create teams",
          );
        const text = name(input.name);
        const members = await agents(tx, scope, input.botIds);
        if (!members.includes(input.leaderBotId))
          throw new ClientError("BAD_REQUEST", "The leader must be one of the team's agents");
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`koala-teams:${scope.spaceId}`},0))`;
        await taken(tx, scope, text);
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO koala_agent_teams (id,"spaceId",name,"leaderBotId","createdByUserId","createdByName")
          SELECT ${id},${scope.spaceId},${text},${input.leaderBotId},${scope.userId},name FROM "user" WHERE id=${scope.userId}`;
        for (const botId of members)
          await tx.$executeRaw`INSERT INTO koala_agent_team_members ("teamId","spaceId","botId") VALUES (${id},${scope.spaceId},${botId})`;
        return (await load(tx, scope, id)).team;
      }),
    update: (
      scope: KoalaAccessScope,
      input: { teamId: string; name?: string; botIds?: string[]; leaderBotId?: string },
    ) =>
      transaction(scope, async (tx) => {
        const { row, team } = await load(tx, scope, input.teamId);
        if (!team.canEdit)
          throw new ClientError(
            "FORBIDDEN",
            "Only who created the team, the owner and administrators can change it",
          );
        if (input.name !== undefined) {
          const text = name(input.name);
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`koala-teams:${scope.spaceId}`},0))`;
          await taken(tx, scope, text, row.id);
          await tx.$executeRaw`UPDATE koala_agent_teams SET name=${text},"updatedAt"=clock_timestamp() WHERE id=${row.id}`;
        }
        const members = input.botIds
          ? await agents(tx, scope, input.botIds)
          : team.members.map((member) => member.id);
        const leader = input.leaderBotId ?? row.leaderBotId;
        if (!members.includes(leader))
          throw new ClientError("BAD_REQUEST", "The leader must be one of the team's agents");
        if (input.botIds) {
          const added = members.filter((id) => !team.members.some((member) => member.id === id));
          // Who reads a chat of this team must be able to use every agent that joins it.
          const refused: string[] = [];
          for (const userId of await teamChatReaders(tx, scope, row.id))
            if (!(await koalaUsesAgents(tx, scope, userId, added))) refused.push(userId);
          if (refused.length) throw new KoalaTeamRefusedError(refused);
          await tx.$executeRaw`DELETE FROM koala_agent_team_members WHERE "teamId"=${row.id} AND NOT ("botId"=ANY(${members}::text[]))`;
          for (const botId of added)
            await tx.$executeRaw`INSERT INTO koala_agent_team_members ("teamId","spaceId","botId") VALUES (${row.id},${scope.spaceId},${botId})`;
        }
        if (leader !== row.leaderBotId)
          await tx.$executeRaw`UPDATE koala_agent_teams SET "leaderBotId"=${leader},"updatedAt"=clock_timestamp() WHERE id=${row.id}`;
        return (await load(tx, scope, row.id)).team;
      }),
    remove: (scope: KoalaAccessScope, teamId: string) =>
      transaction(scope, async (tx) => {
        const { row, team } = await load(tx, scope, teamId);
        if (!team.canEdit)
          throw new ClientError(
            "FORBIDDEN",
            "Only who created the team, the owner and administrators can delete it",
          );
        // Its chats stay, as chats with its leader; other chats just lose the team.
        await tx.$executeRaw`DELETE FROM koala_agent_teams WHERE id=${row.id}`;
        return { ok: true as const };
      }),
  };
}

/**
 * Koala fork, team (21/11/2026), decision of the direction: a group made before teams existed
 * becomes a team with the same agents, and its chat becomes the team's first chat with its history
 * as it is (same thread). Who saw the group keeps seeing the chat (it is shared with them). The
 * group row goes away, since a group without its chat cannot be listed. Refused when the group
 * still owns files, pages or model choices, which would be lost with it.
 */
export async function koalaConvertGroupToTeam(
  prisma: PrismaClient,
  input: { spaceId: string; groupId: string; leaderBotId: string; title?: string },
) {
  return runAsSystem("Koala team: convert a group of the direction's choice into a team", () =>
    prisma.$transaction(async (tx) => {
      const [group] = await tx.$queryRaw<Array<{ id: string; name: string; userId: string }>>`
        SELECT id,name,"userId" FROM chat_groups WHERE id=${input.groupId} AND "spaceId"=${input.spaceId} FOR UPDATE`;
      if (!group) throw new IsolationError();
      const [thread] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM threads WHERE "groupId"=${group.id} FOR UPDATE`;
      if (!thread) throw new IsolationError();
      const [owned] = await tx.$queryRaw<Array<{ n: number }>>`
        SELECT ((SELECT count(*) FROM artifacts WHERE "groupId"=${group.id})
          +(SELECT count(*) FROM pages WHERE "groupId"=${group.id})
          +(SELECT count(*) FROM koala_chat_model_preferences WHERE "groupId"=${group.id}))::int AS n`;
      if (owned?.n)
        throw new ClientError("CONFLICT", "The group still has files, pages or model choices");
      const members = (
        await tx.$queryRaw<Array<{ botId: string }>>`
          SELECT "botId" FROM chat_group_members WHERE "groupId"=${group.id} ORDER BY "createdAt","botId"`
      ).map((row) => row.botId);
      if (!members.includes(input.leaderBotId))
        throw new ClientError("BAD_REQUEST", "The leader must be one of the group's agents");
      const viewers = (
        await tx.$queryRaw<Array<{ userId: string }>>`
          SELECT m."userId" FROM space_members m WHERE m."spaceId"=${input.spaceId}
            AND m."userId"<>${group.userId} AND koala_can_see_group(${group.id},m."userId")`
      ).map((row) => row.userId);
      const teamId = randomUUID();
      await tx.$executeRaw`INSERT INTO koala_agent_teams (id,"spaceId",name,"leaderBotId","createdByUserId","createdByName")
        SELECT ${teamId},${input.spaceId},${input.title ?? group.name},${input.leaderBotId},${group.userId},name FROM "user" WHERE id=${group.userId}`;
      for (const botId of members)
        await tx.$executeRaw`INSERT INTO koala_agent_team_members ("teamId","spaceId","botId") VALUES (${teamId},${input.spaceId},${botId})`;
      await tx.$executeRaw`UPDATE threads SET "groupId"=NULL,"botId"=${input.leaderBotId},"isPrimary"=false WHERE id=${thread.id}`;
      await tx.$executeRaw`INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,"creationNonce","teamId")
        SELECT ${thread.id},${input.spaceId},${input.leaderBotId},${group.userId},name,'personal',${`group:${group.id}`},${teamId}
        FROM "user" WHERE id=${group.userId}`;
      await tx.$executeRaw`INSERT INTO koala_chats_teams ("threadId","spaceId","teamId","addedByUserId","addedByName")
        SELECT ${thread.id},${input.spaceId},${teamId},${group.userId},name FROM "user" WHERE id=${group.userId}`;
      // A group-wide viewer stays internal-only after conversion, even if later made a guest.
      await tx.$executeRaw`INSERT INTO koala_chat_guest_reviews ("threadId","spaceId","openerId","userId",basis)
        SELECT ${thread.id},${input.spaceId},${group.userId},unnest(${viewers}::text[]),'company'
        ON CONFLICT ("threadId","userId") DO NOTHING`;
      for (const userId of viewers)
        await tx.$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId")
          VALUES (${randomUUID()},${input.spaceId},${thread.id},'user',${userId})`;
      await tx.$executeRaw`INSERT INTO koala_chats_changes (id,"spaceId","threadId","actorUserId","actorName",kind,payload)
        SELECT ${randomUUID()},${input.spaceId},${thread.id},${group.userId},name,'created',${JSON.stringify({ fromGroup: group.id })}::jsonb
        FROM "user" WHERE id=${group.userId}`;
      await tx.$executeRaw`DELETE FROM chat_groups WHERE id=${group.id}`;
      return { teamId, threadId: thread.id, members, viewers };
    }),
  );
}
