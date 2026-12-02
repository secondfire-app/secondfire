import { createHash, randomUUID } from "node:crypto";
import type {
  KoalaChatCandidate,
  KoalaChatFeature,
  KoalaChatPlaceInput,
  KoalaChatRecipient,
  KoalaChatShareInput,
  KoalaChatShareResult,
  KoalaChatSummary,
  KoalaPrivateChatPolicy,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaAccessScope } from "./koala-access.js";
import { koalaAccessForBot, koalaCompanyRole, requireKoalaBotAccess } from "./koala-access.js";
import { koalaTeamMembers } from "./koala-agent-teams.js";
import {
  koalaDeleteChat,
  koalaDeletedChats,
  koalaPlaceChat,
  koalaRestoreChat,
} from "./koala-chats-places.js";
import { appendEventInTransaction } from "./threads/events.js";
import { createThreadMessageInTransaction } from "./threads/messages.js";

type Tx = Prisma.TransactionClient;
type ChatRow = Omit<KoalaChatSummary, "updatedAt" | "createdAt" | "team" | "pinnedAt"> & {
  updatedAt: Date;
  createdAt: Date;
  teamId: string | null;
  teamName: string | null;
  pinnedAt: Date | null;
};
const summary = ({ teamId, teamName, ...row }: ChatRow): KoalaChatSummary => ({
  ...row,
  updatedAt: row.updatedAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
  team: teamId ? { id: teamId, name: teamName ?? "" } : null,
  pinnedAt: row.pinnedAt?.toISOString() ?? null,
});
const recipientKey = (row: KoalaChatRecipient) => `${row.kind}:${row.id}`;
const keys = (rows: KoalaChatRecipient[]) => [...new Set(rows.map(recipientKey))].sort();
const ok = { ok: true as const };
const forbidden = () =>
  new ClientError("FORBIDDEN", "Only the person who opened this chat can change its sharing");

/** Koala fork, chat condivisa: people the chat's owner may not invite; nothing was created. */
export class KoalaSharedChatRefusedError extends Error {
  constructor(readonly userIds: string[]) {
    super("Choose only people who can use this agent");
    this.name = "KoalaSharedChatRefusedError";
  }
}

/** Koala fork, agenti nella chat: people who see the chat but may not use the agent; nothing changed. */
export class KoalaChatAgentRefusedError extends Error {
  constructor(readonly userIds: string[]) {
    super("Everyone who sees this chat must be able to use the agent");
    this.name = "KoalaChatAgentRefusedError";
  }
}

/**
 * Koala fork, team: the agents of a chat besides its own (added one by one or with a team), read
 * in the caller's transaction and barriers, for the send that decides who answers.
 */
export async function koalaChatOtherAgents(
  tx: Pick<PrismaClient, "$queryRaw">,
  threadId: string,
): Promise<Array<{ id: string; name: string }>> {
  const rows = await tx.$queryRaw<Array<{ id: unknown; name: unknown }>>`
    SELECT b.id,b.name FROM bots b WHERE b."archivedAt" IS NULL AND b.id IN (
      SELECT ka."botId" FROM koala_chats_agents ka WHERE ka."threadId"=${threadId}
      UNION
      SELECT m."botId" FROM koala_chats_teams kt JOIN koala_agent_team_members m ON m."teamId"=kt."teamId"
      WHERE kt."threadId"=${threadId})
    AND b.id<>(SELECT c."botId" FROM koala_chats c WHERE c."threadId"=${threadId})`;
  return (Array.isArray(rows) ? rows : []).flatMap((row) =>
    typeof row.id === "string" && typeof row.name === "string"
      ? [{ id: row.id, name: row.name }]
      : [],
  );
}

/** Explicit actor checks also cover callers running as system; no user-supplied identity is accepted by RPC. */
export function createKoalaChatsService(prisma: PrismaClient) {
  const transaction = <T>(scope: KoalaAccessScope, work: (tx: Tx) => Promise<T>) =>
    runAsSystem("Koala chat service with explicit membership, chat and sender authorization", () =>
      prisma.$transaction(async (tx) => {
        if (!(await koalaCompanyRole(tx, scope))) throw new IsolationError();
        return work(tx);
      }),
    );
  const loadRows = (
    tx: Tx,
    scope: KoalaAccessScope,
    threadId?: string,
    botId?: string,
    teamId?: string,
  ) =>
    tx.$queryRaw<ChatRow[]>`
      SELECT c."threadId",c."botId",c."ownerUserId",c."ownerName",c.kind,c."isLegacy",c.version,c."updatedAt",c."createdAt",
        c."teamId",(SELECT t.name FROM koala_agent_teams t WHERE t.id=c."teamId") AS "teamName",
        CASE WHEN a.full_history THEN c.title ELSE '' END AS title,
        c."ownerUserId"=${scope.userId} AND c.kind='personal' AS owned,
        EXISTS(SELECT 1 FROM koala_chats_shares s WHERE s."threadId"=c."threadId") AS shared,
        NOT a.full_history AS oversight,NOT a.writable AS "readOnly",(COALESCE(r.unread,false) AND a.full_history) AS unread,
        (a.full_history AND EXISTS(SELECT 1 FROM koala_use_origins o WHERE o."sourceThreadId"=c."threadId"
          AND o."chatScoped" AND o."removedAt" IS NULL)) AS "hasPrivateData",
        -- Koala fork, Officina (23/11/2026): a chat Johnny follows is a table, listed apart.
        koala_officina_table(c."threadId") AS "table",
        -- Koala fork, chat nella barra (21/11/2026): this person's place for the chat.
        p."pinnedAt",p."archivedAt" IS NOT NULL AS archived,p."sectionId",
        CASE WHEN COALESCE(r.unread,false) AND a.full_history THEN (SELECT count(*)::int FROM (
          SELECT 1 FROM messages m WHERE m."threadId"=c."threadId" AND m.seq>r."lastReadSeq"
            AND m.role IN ('bot','user') AND m."authorUserId" IS DISTINCT FROM ${scope.userId} LIMIT 99) unread)
          ELSE 0 END AS "unreadCount",
        c.kind='personal' AND (c."ownerUserId"=${scope.userId}
          OR koala_company_role(c."spaceId",${scope.userId}) IN ('owner','companyAdmin')) AS "canDelete"
      FROM koala_chats c JOIN koala_chats_access_rows(${scope.userId}) a ON a.thread_id=c."threadId"
      LEFT JOIN thread_reads r ON r."threadId"=c."threadId" AND r."userId"=${scope.userId}
      LEFT JOIN koala_chats_places p ON p."threadId"=c."threadId" AND p."userId"=${scope.userId}
      WHERE c."spaceId"=${scope.spaceId}
        AND (${threadId ?? null}::text IS NULL OR c."threadId"=${threadId ?? null})
        AND (${botId ?? null}::text IS NULL OR (c."botId"=${botId ?? null} AND c."teamId" IS NULL))
        AND (${teamId ?? null}::text IS NULL OR c."teamId"=${teamId ?? null})
        AND (${threadId ?? null}::text IS NOT NULL OR c.kind='personal' OR c."isLegacy"
          OR EXISTS(SELECT 1 FROM messages m WHERE m."threadId"=c."threadId"))
        AND (${threadId ?? null}::text IS NOT NULL OR a.full_history OR EXISTS (
          SELECT 1 FROM messages m WHERE m."threadId"=c."threadId"
            AND m."createdAt">=(SELECT koala_chats_privacy_since(${scope.spaceId},${scope.userId}))))
      ORDER BY c."updatedAt" DESC,c."threadId" DESC`.then((rows) =>
      Promise.all(
        rows.map(async (row) => ({
          ...row,
          title: await koalaText(prisma, "koala_chats", row.threadId, scope.spaceId).open(
            "title",
            row.title,
          ),
        })),
      ),
    );
  const load = async (tx: Tx, scope: KoalaAccessScope, threadId: string): Promise<ChatRow> => {
    const [row] = await loadRows(tx, scope, threadId);
    if (!row) throw new IsolationError();
    return row;
  };
  const own = async (tx: Tx, scope: KoalaAccessScope, threadId: string) => {
    const chat = await load(tx, scope, threadId);
    if (!chat.owned || chat.readOnly) throw forbidden();
    return chat;
  };
  const notify = (tx: Tx, scope: KoalaAccessScope) => tx.$executeRaw`
    SELECT pg_notify('rakazo_events',json_build_object('topic',${`koala-access:${scope.spaceId}`}::text,'payload','')::text)`;
  const change = async (
    tx: Tx,
    scope: KoalaAccessScope,
    threadId: string,
    kind: string,
    payload: object = {},
  ) => {
    await tx.$executeRaw`INSERT INTO koala_chats_changes (id,"spaceId","threadId","actorUserId","actorName",kind,payload)
      SELECT ${randomUUID()},${scope.spaceId},${threadId},${scope.userId},name,${kind},${JSON.stringify(payload)}::jsonb FROM "user" WHERE id=${scope.userId}`;
    await notify(tx, scope);
  };
  const company = async (tx: Tx, scope: KoalaAccessScope) => {
    const [counts] = await tx.$queryRaw<
      Array<{ count: number; internals: number }>
    >`SELECT count(*)::int AS count, count(*) FILTER (WHERE koala_levels_internal_member("spaceId","userId"))::int AS internals FROM space_members WHERE "spaceId"=${scope.spaceId}`;
    const [current] = await tx.$queryRaw<Array<{ policy: KoalaPrivateChatPolicy }>>`
      SELECT policy FROM koala_access_privacy_history WHERE "spaceId"=${scope.spaceId} ORDER BY "createdAt" DESC,id DESC LIMIT 1`;
    const policy = current?.policy ?? "nobody";
    const readers =
      policy === "nobody"
        ? []
        : await tx.$queryRaw<Array<{ name: string }>>`
      SELECT u.name FROM space_members m JOIN "user" u ON u.id=m."userId"
      WHERE m."spaceId"=${scope.spaceId} AND (koala_company_role(m."spaceId",m."userId")='owner'
        OR (${policy}='owner_and_admins' AND koala_company_role(m."spaceId",m."userId")='companyAdmin')) ORDER BY u.name,m."userId"`;
    const [space] = await tx.$queryRaw<
      Array<{ name: string }>
    >`SELECT name FROM spaces WHERE id=${scope.spaceId}`;
    const managers = await tx.$queryRaw<
      Array<{ name: string }>
    >`SELECT u.name FROM space_members m JOIN "user" u ON u.id=m."userId"
      WHERE m."spaceId"=${scope.spaceId} AND koala_company_role(m."spaceId",m."userId") IN ('owner','companyAdmin') ORDER BY u.name,m."userId"`;
    return {
      company: { name: space?.name ?? "", managers: managers.map((row) => row.name) },
      internalCount: counts?.internals ?? 0,
      multiPerson: (counts?.count ?? 0) > 1,
      privacy: { policy, readers: readers.map((row) => row.name) },
    };
  };
  const lockCreation = (tx: Tx, scope: KoalaAccessScope, botId: string) =>
    tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`koala-chats:create:${scope.spaceId}:${scope.userId}:${botId}`},0))`;
  const create = async (tx: Tx, scope: KoalaAccessScope, botId: string, nonce: string) => {
    await requireKoalaBotAccess(tx, scope, botId);
    await lockCreation(tx, scope, botId);
    const [existing] = await tx.$queryRaw<Array<{ threadId: string; botId: string }>>`
      SELECT "threadId","botId" FROM koala_chats WHERE "spaceId"=${scope.spaceId} AND "ownerUserId"=${scope.userId} AND "creationNonce"=${nonce}`;
    if (existing) {
      if (existing.botId !== botId)
        throw new ClientError("CONFLICT", "This request already created another chat");
      return existing.threadId;
    }
    const threadId = randomUUID();
    await tx.$executeRaw`INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES (${threadId},${scope.spaceId},${botId},${scope.userId},false)`;
    await tx.$executeRaw`INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,"creationNonce")
      SELECT ${threadId},${scope.spaceId},${botId},${scope.userId},name,'personal',${nonce} FROM "user" WHERE id=${scope.userId}`;
    await change(tx, scope, threadId, "created");
    return threadId;
  };
  const audience = async (
    tx: Tx,
    scope: KoalaAccessScope,
    botId: string,
    recipients: KoalaChatRecipient[],
    guestIds: string[] = [],
  ) => {
    const people = await tx.$queryRaw<
      Array<{ userId: string; internal: boolean; teamIds: string[] }>
    >`
      SELECT m."userId",koala_levels_internal_member(m."spaceId",m."userId") AS internal,COALESCE(array_agg(tm."teamId") FILTER(WHERE tm."teamId" IS NOT NULL),'{}') AS "teamIds"
      FROM space_members m LEFT JOIN koala_access_team_members tm ON tm."spaceId"=m."spaceId" AND tm."userId"=m."userId"
      WHERE m."spaceId"=${scope.spaceId} GROUP BY m."spaceId",m."userId"`;
    const result = [];
    for (const person of people) {
      if (
        !recipients.some(
          (r) =>
            (r.kind === "everyone" && person.internal) ||
            (r.kind === "user" && r.id === person.userId) ||
            (r.kind === "team" && person.internal && person.teamIds.includes(r.id)),
        )
      )
        continue;
      const access = await koalaAccessForBot(tx, { ...scope, userId: person.userId }, botId);
      if (access.level !== "hidden" && (await usesAll(tx, scope, person.userId, guestIds)))
        result.push({ userId: person.userId, access });
    }
    return result;
  };
  /** Koala fork, agenti nella chat: the agents added to a chat besides its own. */
  const guests = (tx: Tx, threadId: string) =>
    tx.$queryRaw<Array<{ botId: string; name: string }>>`
      SELECT ka."botId",b.name FROM koala_chats_agents ka JOIN bots b ON b.id=ka."botId"
      WHERE ka."threadId"=${threadId} ORDER BY ka."createdAt",ka."botId"`;
  /** Koala fork, team: the teams in a chat and their current agents. */
  const teamsIn = (tx: Tx, threadId: string) =>
    tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT t.id,t.name FROM koala_chats_teams kt JOIN koala_agent_teams t ON t.id=kt."teamId"
      WHERE kt."threadId"=${threadId} ORDER BY kt."createdAt",t.id`;
  /** Every agent in the chat besides its own: added one by one or with a team. */
  const otherAgents = async (tx: Tx, threadId: string, chatBotId: string) => {
    const ids = new Set((await guests(tx, threadId)).map((row) => row.botId));
    for (const team of await teamsIn(tx, threadId))
      for (const member of await koalaTeamMembers(tx, team.id)) ids.add(member.id);
    ids.delete(chatBotId);
    return [...ids];
  };
  /** A person may join a chat only while they can use every agent in it, as with a group. */
  const usesAll = async (tx: Tx, scope: KoalaAccessScope, userId: string, botIds: string[]) => {
    for (const botId of botIds)
      if ((await koalaAccessForBot(tx, { ...scope, userId }, botId)).level === "hidden")
        return false;
    return true;
  };
  /** The space's active agents the owner can use, other than those already in the chat. */
  const agentChoices = async (
    tx: Tx,
    scope: KoalaAccessScope,
    botId: string,
    present: readonly string[],
  ) => {
    const bots = await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT id,name FROM bots WHERE "spaceId"=${scope.spaceId} AND "archivedAt" IS NULL
        AND id<>${botId} ORDER BY lower(name),id`;
    const choices = [];
    for (const bot of bots)
      if (!present.includes(bot.id) && (await usesAll(tx, scope, scope.userId, [bot.id])))
        choices.push(bot);
    return choices;
  };
  /** Koala fork, team: teams the owner can use whole, not yet in the chat. */
  const teamChoices = async (tx: Tx, scope: KoalaAccessScope, threadId: string) => {
    const teams = await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT t.id,t.name FROM koala_agent_teams t WHERE t."spaceId"=${scope.spaceId}
        AND NOT EXISTS (SELECT 1 FROM koala_chats_teams kt WHERE kt."threadId"=${threadId} AND kt."teamId"=t.id)
      ORDER BY lower(t.name),t.id`;
    const choices = [];
    for (const team of teams) {
      const members = (await koalaTeamMembers(tx, team.id)).map((member) => member.id);
      if (await usesAll(tx, scope, scope.userId, members)) choices.push(team);
    }
    return choices;
  };
  /** The visible line every reader of the chat sees, attributed to the chat's own agent. */
  const note = async (tx: Tx, scope: KoalaAccessScope, chat: ChatRow, text: string) => {
    const blocks = [{ kind: "meta" as const, text }];
    const message = await createThreadMessageInTransaction(tx, {
      threadId: chat.threadId,
      role: "system",
      blocks,
      botId: chat.botId,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: scope.spaceId,
      threadId: chat.threadId,
      botId: chat.botId,
      type: "thread.message.created",
      payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
    });
    return event.seq;
  };
  const guestNotices = (tx: Tx, scope: KoalaAccessScope) =>
    tx.$queryRaw<
      {
        threadId: string;
        userId: string;
        name: string;
        title: string;
        group: boolean;
        createdAt: Date;
      }[]
    >`
      SELECT r."threadId",r."userId",u.name,COALESCE(g.name,c.title,'') AS title,
        g.id IS NOT NULL AS "group",t."createdAt"
      FROM koala_chat_guest_reviews r JOIN threads t ON t.id=r."threadId" AND t."spaceId"=r."spaceId"
      JOIN "user" u ON u.id=r."userId"
      LEFT JOIN koala_chats c ON c."threadId"=t.id
      LEFT JOIN chat_groups g ON g.id=t."groupId"
      WHERE r."spaceId"=${scope.spaceId} AND r."openerId"=${scope.userId}
        AND COALESCE(c."ownerUserId",g."userId")=${scope.userId}
        AND r."suspendedAt" IS NOT NULL AND r."confirmedAt" IS NULL AND c."deletedAt" IS NULL AND g."archivedAt" IS NULL
        AND NOT koala_levels_internal_member(r."spaceId",r."userId")
        AND (koala_can_see_group(g.id,${scope.userId}) OR EXISTS (
          SELECT 1 FROM koala_chats_access_rows(${scope.userId}) a WHERE a.thread_id=t.id AND a.writable))
      ORDER BY r."suspendedAt",r."threadId",r."userId"`.then((rows) =>
      Promise.all(
        rows.map(async (row) => ({
          threadId: row.threadId,
          userId: row.userId,
          name: row.name,
          createdAt: row.createdAt.toISOString(),
          title: row.group
            ? row.title
            : await koalaText(prisma, "koala_chats", row.threadId, scope.spaceId).open(
                "title",
                row.title,
              ),
        })),
      ),
    );
  const confirmInvitations = (
    tx: Tx,
    scope: KoalaAccessScope,
    threadId: string,
    userIds: string[],
  ) =>
    tx.$executeRaw`WITH confirmed AS (
      UPDATE koala_chat_guest_reviews SET "confirmedAt"=clock_timestamp()
      WHERE "spaceId"=${scope.spaceId} AND "openerId"=${scope.userId} AND "threadId"=${threadId}
        AND "userId"=ANY(${userIds}::text[]) AND basis<>'named' AND "confirmedAt" IS NULL RETURNING *)
      INSERT INTO audit_events (id,"organizationId","spaceId","actorType","actorId",action,"targetType","targetId",outcome,"threadId",metadata)
      SELECT gen_random_uuid()::text,sp."organizationId",r."spaceId",'user',${scope.userId},'chat.guest_reinvited','chat',
        r."threadId",'success',r."threadId",jsonb_build_object('guestId',r."userId") FROM confirmed r
        JOIN spaces sp ON sp.id=r."spaceId" WHERE r."suspendedAt" IS NOT NULL`;
  const sharing = async (tx: Tx, scope: KoalaAccessScope, threadId: string) => {
    const chat = await load(tx, scope, threadId);
    const candidates: KoalaChatCandidate[] = [];
    const people = await tx.$queryRaw<
      Array<{ userId: string; name: string; leftAt: Date | null; acknowledgedAt: Date | null }>
    >`
      SELECT m."userId",u.name,e."leftAt",e."acknowledgedAt" FROM space_members m JOIN "user" u ON u.id=m."userId"
      LEFT JOIN koala_chats_exits e ON e."threadId"=${threadId} AND e."userId"=m."userId"
      WHERE m."spaceId"=${scope.spaceId} AND m."userId"<>${chat.ownerUserId} ORDER BY lower(u.name),u.id`;
    const guestIds = await otherAgents(tx, threadId, chat.botId);
    for (const person of people) {
      candidates.push({
        kind: "user",
        id: person.userId,
        name: person.name,
        people: 1,
        eligible:
          (await koalaAccessForBot(tx, { ...scope, userId: person.userId }, chat.botId)).level !==
            "hidden" && (await usesAll(tx, scope, person.userId, guestIds)),
        leftAt: person.leftAt?.toISOString() ?? null,
      });
    }
    const teams = await tx.$queryRaw<
      Array<{ id: string; name: string; people: number; eligible: boolean }>
    >`
      SELECT t.id,t.name,(SELECT count(*)::int FROM koala_access_team_members m WHERE m."teamId"=t.id AND koala_levels_internal_member(m."spaceId",m."userId")) AS people,
        COALESCE(g.level,e.level,'hidden')<>'hidden' AS eligible
      FROM koala_access_teams t LEFT JOIN koala_access_grants g ON g."botId"=${chat.botId} AND g."teamId"=t.id
      LEFT JOIN koala_access_grants e ON e."botId"=${chat.botId} AND e.recipient='everyone'
      WHERE t."spaceId"=${scope.spaceId} ORDER BY lower(t.name),t.id`;
    // Koala fork, agenti nella chat: with agents added, a team is offered only if every member
    // can use each of them; without, the team's own grant decides, as before.
    for (const team of teams) {
      let eligible = team.eligible;
      if (eligible && guestIds.length) {
        const members = await tx.$queryRaw<Array<{ userId: string }>>`
          SELECT "userId" FROM koala_access_team_members WHERE "teamId"=${team.id} AND koala_levels_internal_member("spaceId","userId")`;
        for (const member of members)
          eligible = eligible && (await usesAll(tx, scope, member.userId, guestIds));
      }
      candidates.push({ ...team, eligible, kind: "team", leftAt: null });
    }
    const grants = await tx.$queryRaw<
      KoalaChatRecipient[]
    >`SELECT recipient AS kind,COALESCE("teamId","userId",'everyone') AS id FROM koala_chats_shares sh WHERE "threadId"=${threadId}
      AND (recipient<>'user' OR koala_levels_internal_member("spaceId","userId") OR NOT EXISTS (
        SELECT 1 FROM koala_chat_guest_reviews r WHERE r."threadId"=sh."threadId" AND r."userId"=sh."userId"
          AND r."confirmedAt" IS NULL AND r.basis<>'named'))`;
    const { internalCount, ...office } = await company(tx, scope);
    const recipients = grants.flatMap((grant) => {
      if (grant.kind === "everyone")
        return [
          {
            ...grant,
            name: "Everyone in the company",
            people: internalCount,
            eligible: true,
            leftAt: null,
          },
        ];
      const person = candidates.find(
        (candidate) => recipientKey(candidate) === recipientKey(grant),
      );
      return person ? [person] : [];
    });
    const visibleDepartures = new Set(
      people
        .filter((person) => person.leftAt && !person.acknowledgedAt)
        .map((person) => person.userId),
    );
    return {
      chat: summary(chat),
      recipients,
      candidates: chat.owned
        ? candidates.sort(
            (a, b) =>
              Number(b.eligible) - Number(a.eligible) ||
              a.kind.localeCompare(b.kind) ||
              a.name.localeCompare(b.name),
          )
        : [],
      departed: chat.owned
        ? candidates.filter(
            (candidate) => candidate.kind === "user" && visibleDepartures.has(candidate.id),
          )
        : [],
      access: await koalaAccessForBot(tx, scope, chat.botId),
      ...office,
      agents: (await guests(tx, threadId)).map((row) => ({ id: row.botId, name: row.name })),
      agentChoices: chat.owned ? await agentChoices(tx, scope, chat.botId, guestIds) : [],
      teams: await teamsIn(tx, threadId),
      teamChoices: chat.owned ? await teamChoices(tx, scope, threadId) : [],
    };
  };
  const retitle = async (tx: Tx, scope: KoalaAccessScope, threadId: string, value: string) => {
    await own(tx, scope, threadId);
    const title = value.trim();
    if (!title || title.length > 160) throw new ClientError("BAD_REQUEST", "Choose a chat title");
    await tx.$executeRaw`UPDATE koala_chats SET title=${await koalaText(prisma, "koala_chats", threadId, scope.spaceId).seal("title", title)},"titleRenamed"=true,"updatedAt"=(clock_timestamp() AT TIME ZONE 'UTC') WHERE "threadId"=${threadId}`;
    await change(tx, scope, threadId, "renamed");
  };
  const share = async (
    tx: Tx,
    scope: KoalaAccessScope,
    input: KoalaChatShareInput,
    companyShare = false,
  ): Promise<KoalaChatShareResult> => {
    await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
    const chat = await own(tx, scope, input.threadId);
    const view = await sharing(tx, scope, input.threadId);
    const requested = [
      ...new Map(input.recipients.map((row) => [recipientKey(row), row])).values(),
    ];
    for (const target of requested) {
      const candidate = view.candidates.find((row) => recipientKey(row) === recipientKey(target));
      const existingCompany =
        target.kind === "everyone" &&
        target.id === "everyone" &&
        (companyShare || view.recipients.some((row) => row.kind === "everyone"));
      if (!existingCompany && !candidate?.eligible)
        throw new ClientError("BAD_REQUEST", "Choose only people and teams who can use this agent");
    }
    for (const userId of input.readdUserIds)
      if (!requested.some((row) => row.kind === "user" && row.id === userId))
        throw new ClientError("BAD_REQUEST", "Add the person before inviting them back");
    // The migrated history predates tool/context provenance. Never present its absence as zero.
    const [legacy] = await tx.$queryRaw<Array<{ unrecorded: boolean }>>`
      SELECT EXISTS(SELECT 1 FROM messages m CROSS JOIN koala_chats_installation i
        WHERE m."threadId"=${input.threadId} AND m.role='bot' AND m."createdAt"<i."installedAt") AND ${chat.isLegacy} AS unrecorded`;
    const unrecorded = legacy?.unrecorded ?? false;
    const readded = input.readdUserIds.filter((userId) =>
      view.candidates.some((row) => row.id === userId && row.kind === "user" && row.leftAt),
    );
    if (
      JSON.stringify(keys(requested)) === JSON.stringify(keys(view.recipients)) &&
      !readded.length
    )
      return {
        saved: !input.preview,
        version: chat.version,
        warnings: [],
        warningToken: null,
        provenance: unrecorded ? "unrecorded" : "recorded_zero",
      };
    if (input.version !== chat.version)
      throw new ClientError("CONFLICT", "Sharing changed. Open it again before saving");
    const recipients = await audience(
      tx,
      scope,
      chat.botId,
      requested,
      await otherAgents(tx, input.threadId, chat.botId),
    );
    const newReaders: Awaited<ReturnType<typeof audience>> = [];
    for (const person of recipients) {
      if (person.userId === scope.userId) continue;
      const departed = view.candidates.find(
        (row) => row.kind === "user" && row.id === person.userId,
      )?.leftAt;
      if (departed && !readded.includes(person.userId)) continue;
      const [current] = await tx.$queryRaw<
        Array<{ full: boolean }>
      >`SELECT full_history AS full FROM koala_chats_access_rows(${person.userId}) WHERE thread_id=${input.threadId}`;
      if (!current?.full) newReaders.push(person);
    }
    const lacks = (feature: KoalaChatFeature) =>
      newReaders.some(({ access }) =>
        feature === "actions" ? access.boundaries.mode !== "act" : !access.boundaries[feature],
      );
    const used = await tx.$queryRaw<
      Array<{ feature: KoalaChatFeature; responses: number }>
    >`SELECT feature,count(DISTINCT "messageId")::int AS responses
    FROM koala_chats_response_features WHERE "threadId"=${input.threadId} GROUP BY feature ORDER BY feature`;
    const warnings = used.filter((row) => lacks(row.feature));
    const provenance = unrecorded
      ? ("unrecorded" as const)
      : warnings.length
        ? ("recorded" as const)
        : ("recorded_zero" as const);
    const token =
      warnings.length || (unrecorded && newReaders.length)
        ? createHash("sha256")
            .update(
              JSON.stringify({
                threadId: input.threadId,
                version: chat.version,
                recipients: keys(requested),
                readded: readded.sort(),
                warnings,
                provenance,
              }),
            )
            .digest("hex")
        : null;
    if (input.preview || (token && input.warningToken !== token))
      return { saved: false, version: chat.version, warnings, warningToken: token, provenance };
    await tx.$executeRaw`DELETE FROM koala_chats_shares WHERE "threadId"=${input.threadId}`;
    for (const target of requested)
      await tx.$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"teamId","userId")
    VALUES (${randomUUID()},${scope.spaceId},${input.threadId},${target.kind},${target.kind === "team" ? target.id : null},${target.kind === "user" ? target.id : null})`;
    const namedAdditions = requested.filter(
      (row) =>
        row.kind === "user" &&
        !view.recipients.some((existing) => recipientKey(existing) === recipientKey(row)),
    );
    if (namedAdditions.length)
      await confirmInvitations(
        tx,
        scope,
        input.threadId,
        namedAdditions.map((row) => row.id),
      );
    if (readded.length)
      await tx.$executeRaw`DELETE FROM koala_chats_exits WHERE "threadId"=${input.threadId} AND "userId"=ANY(${readded}::text[])`;
    await tx.$executeRaw`UPDATE koala_chats_exits SET "acknowledgedAt"=(clock_timestamp() AT TIME ZONE 'UTC') WHERE "threadId"=${input.threadId}`;
    await tx.$executeRaw`UPDATE koala_chats SET version=version+1,"updatedAt"=(clock_timestamp() AT TIME ZONE 'UTC') WHERE "threadId"=${input.threadId}`;
    for (const person of newReaders)
      await tx.$executeRaw`INSERT INTO thread_reads ("threadId","spaceId","userId",unread,"lastReadSeq")
    VALUES (${input.threadId},${scope.spaceId},${person.userId},true,-1) ON CONFLICT("threadId","userId") DO UPDATE SET unread=true`;
    await change(tx, scope, input.threadId, "shared", { recipients: requested });
    return { saved: true, version: chat.version + 1, warnings, warningToken: null, provenance };
  };
  const existingTarget = async (tx: Tx, scope: KoalaAccessScope, botId: string) => {
    const [migrated] = await tx.$queryRaw<
      Array<{ threadId: string }>
    >`SELECT c."threadId" FROM koala_chats c
        WHERE c."spaceId"=${scope.spaceId} AND c."botId"=${botId} AND c."isLegacy"
          AND koala_can_read_thread(c."threadId",${scope.userId}) ORDER BY c."createdAt",c."threadId" LIMIT 1`;
    if (migrated) return migrated.threadId;
    const [recent] = await tx.$queryRaw<
      Array<{ threadId: string }>
    >`SELECT c."threadId" FROM koala_chats c
        WHERE c."spaceId"=${scope.spaceId} AND c."botId"=${botId} AND c.kind='personal' AND c."ownerUserId"=${scope.userId} AND c."teamId" IS NULL
          AND koala_can_read_thread(c."threadId",${scope.userId})
          -- Koala fork, chat nella barra: an archived chat waits in «Archiviato», a tap on the agent does not reopen it.
          AND NOT EXISTS (SELECT 1 FROM koala_chats_places p WHERE p."threadId"=c."threadId"
            AND p."userId"=${scope.userId} AND p."archivedAt" IS NOT NULL)
          ORDER BY c."updatedAt" DESC,c."threadId" DESC LIMIT 1`;
    return recent?.threadId ?? null;
  };
  return {
    guestNotices: (scope: KoalaAccessScope) => transaction(scope, (tx) => guestNotices(tx, scope)),
    reinviteGuest: (
      scope: KoalaAccessScope,
      input: { threadId: string; userId: string; warningToken?: string },
    ) =>
      transaction(scope, async (tx): Promise<KoalaChatShareResult> => {
        // Match the sharing editor's lock order. A notice confers no authority by itself.
        await tx.$queryRaw`SELECT id FROM threads WHERE id=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        const [row] = await tx.$queryRaw<
          { kind: string | null; groupId: string | null; confirmedAt: Date | null }[]
        >`
          SELECT c.kind,t."groupId",r."confirmedAt" FROM koala_chat_guest_reviews r
          JOIN threads t ON t.id=r."threadId" AND t."spaceId"=r."spaceId"
          LEFT JOIN koala_chats c ON c."threadId"=t.id LEFT JOIN chat_groups g ON g.id=t."groupId"
          WHERE r."spaceId"=${scope.spaceId} AND r."openerId"=${scope.userId} AND r."threadId"=${input.threadId}
            AND r."userId"=${input.userId} AND r."suspendedAt" IS NOT NULL AND COALESCE(c."ownerUserId",g."userId")=${scope.userId}
            AND c."deletedAt" IS NULL AND g."archivedAt" IS NULL AND NOT koala_levels_internal_member(r."spaceId",r."userId")
            AND (koala_can_see_group(g.id,${scope.userId}) OR EXISTS (
              SELECT 1 FROM koala_chats_access_rows(${scope.userId}) a WHERE a.thread_id=t.id AND a.writable))
            FOR UPDATE OF r`;
        if (!row) throw new IsolationError();
        const restored = {
          saved: true,
          version: 0,
          warnings: [],
          warningToken: null,
          provenance: "recorded_zero" as const,
        };
        if (row.confirmedAt) return restored;
        if (row.kind === "personal") {
          const view = await sharing(tx, scope, input.threadId);
          return share(tx, scope, {
            threadId: input.threadId,
            version: view.chat.version,
            recipients: [
              ...view.recipients.map(({ kind, id }) => ({ kind, id })),
              { kind: "user", id: input.userId },
            ],
            readdUserIds: [input.userId],
            preview: false,
            warningToken: input.warningToken,
          });
        }
        if (!row.groupId) {
          await tx.$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId")
            VALUES (${randomUUID()},${scope.spaceId},${input.threadId},'user',${input.userId}) ON CONFLICT DO NOTHING`;
          await tx.$executeRaw`DELETE FROM koala_chats_exits WHERE "threadId"=${input.threadId} AND "userId"=${input.userId}`;
        }
        await confirmInvitations(tx, scope, input.threadId, [input.userId]);
        const [access] = await tx.$queryRaw<
          { allowed: boolean }[]
        >`SELECT CASE WHEN ${row.groupId}::text IS NULL
          THEN koala_can_write_thread(${input.threadId},${input.userId}) ELSE koala_can_see_group(${row.groupId},${input.userId}) END AS allowed`;
        if (!access?.allowed)
          throw new ClientError(
            "FORBIDDEN",
            "L’ospite deve poter usare tutti gli agenti della chat per rientrare.",
          );
        await notify(tx, scope);
        return restored;
      }),
    peekLegacyTarget: (scope: KoalaAccessScope, botId: string) =>
      transaction(scope, (tx) => existingTarget(tx, scope, botId)),
    legacyTarget: (scope: KoalaAccessScope, botId: string) =>
      transaction(scope, async (tx) => {
        const found = await existingTarget(tx, scope, botId);
        if (found) return found;
        // Koala fork: another first open may commit between these reads. Recheck under the
        // creation lock before deciding whether a previous legacy chat needs a replacement.
        await lockCreation(tx, scope, botId);
        const created = await existingTarget(tx, scope, botId);
        if (created) return created;
        // Koala fork, chat nella barra: once the first chat is archived or deleted, a tap on the
        // agent opens a new one instead of bringing that one back.
        const [first] = await tx.$queryRaw<Array<{ threadId: string }>>`
          SELECT c."threadId" FROM koala_chats c WHERE c."spaceId"=${scope.spaceId}
            AND c."ownerUserId"=${scope.userId} AND c."creationNonce"=${`legacy:${botId}`}`;
        return create(
          tx,
          scope,
          botId,
          first ? `legacy:${botId}:${randomUUID()}` : `legacy:${botId}`,
        );
      }),
    create: (scope: KoalaAccessScope, input: { botId: string; clientNonce: string }) =>
      transaction(scope, async (tx) => ({
        threadId: await create(tx, scope, input.botId, input.clientNonce),
      })),
    list: (scope: KoalaAccessScope, input: { botId?: string; teamId?: string } = {}) =>
      transaction(scope, async (tx) => {
        const chats = (await loadRows(tx, scope, undefined, input.botId, input.teamId)).map(
          summary,
        );
        const agents = await tx.$queryRaw<
          Array<{ id: string; name: string; canCreate: boolean }>
        >`WITH access AS MATERIALIZED (SELECT * FROM koala_effective_bot_access_rows(${scope.userId},NULL,false))
        SELECT b.id,b.name,COALESCE(a.access->>'level'<>'hidden',false) AS "canCreate"
        FROM bots b LEFT JOIN access a ON a.bot_id=b.id WHERE b."spaceId"=${scope.spaceId} AND b."archivedAt" IS NULL
          AND (${input.botId ?? null}::text IS NULL OR b.id=${input.botId ?? null})
          AND (a.access->>'level'<>'hidden' OR EXISTS(SELECT 1 FROM koala_chats c
            WHERE c."botId"=b.id AND c."ownerUserId"=${scope.userId} AND c.kind='personal')) ORDER BY b.position,b.id`;
        if (input.botId && !agents.length && !chats.length) throw new IsolationError();
        return { chats, agents, ...(await company(tx, scope)) };
      }),
    rename: (scope: KoalaAccessScope, input: { threadId: string; title: string }) =>
      transaction(scope, async (tx) => {
        await retitle(tx, scope, input.threadId, input.title);
        return ok;
      }),
    open: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        const chat = await load(tx, scope, threadId);
        if (chat.oversight) {
          const inserted =
            await tx.$executeRaw`INSERT INTO koala_chats_reads ("spaceId","threadId","readerUserId","readerName","readerRole",day)
          SELECT ${scope.spaceId},${threadId},${scope.userId},name,koala_company_role(${scope.spaceId},${scope.userId}),(clock_timestamp() AT TIME ZONE 'UTC')::date
          FROM "user" WHERE id=${scope.userId} ON CONFLICT DO NOTHING`;
          if (inserted) await notify(tx, scope);
        }
        return summary(chat);
      }),
    sharing: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, (tx) => sharing(tx, scope, threadId)),
    setSharing: (
      scope: KoalaAccessScope,
      input: KoalaChatShareInput,
    ): Promise<KoalaChatShareResult> => transaction(scope, (tx) => share(tx, scope, input)),
    /**
     * Koala fork, chat condivisa (21/11/2026): what a person does in the app with a new chat and
     * Share, in one transaction, so a person who may not be invited leaves no chat behind.
     * Company sharing follows current internal membership. A guest needs a named invitation.
     */
    createShared: (
      scope: KoalaAccessScope,
      input: {
        botId: string;
        clientNonce: string;
        title: string;
        people: readonly string[] | "everyone";
      },
    ) =>
      transaction(scope, async (tx) => {
        const threadId = await create(tx, scope, input.botId, input.clientNonce);
        await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        const chat = await own(tx, scope, threadId);
        if (chat.title !== input.title.trim()) await retitle(tx, scope, threadId, input.title);
        const view = await sharing(tx, scope, threadId);
        const people = view.candidates.filter((row) => row.kind === "user");
        const companySharing = input.people === "everyone";
        const internalIds = companySharing
          ? new Set(
              (
                await tx.$queryRaw<
                  { userId: string }[]
                >`SELECT "userId" FROM space_members WHERE "spaceId"=${scope.spaceId} AND koala_levels_internal_member("spaceId","userId")`
              ).map((row) => row.userId),
            )
          : null;
        const wanted =
          input.people === "everyone"
            ? people.filter((row) => row.eligible && internalIds?.has(row.id) && !row.leftAt)
            : [...new Set(input.people)]
                .filter((userId) => userId !== scope.userId)
                .map((userId) => people.find((row) => row.id === userId) ?? { id: userId });
        const refused = wanted.filter((row) => !("eligible" in row) || !row.eligible);
        if (refused.length) throw new KoalaSharedChatRefusedError(refused.map((row) => row.id));
        // A person who left an earlier version of this chat is asked back, as the Share sheet does.
        const readdUserIds = people
          .filter((row) => row.leftAt && wanted.some((person) => person.id === row.id))
          .map((row) => row.id);
        const shared = await share(
          tx,
          scope,
          {
            threadId,
            version: (await load(tx, scope, threadId)).version,
            recipients: companySharing
              ? [{ kind: "everyone", id: "everyone" }]
              : wanted.map((row) => ({ kind: "user" as const, id: row.id })),
            readdUserIds,
            preview: false,
          },
          companySharing,
        );
        if (!shared.saved) throw new ClientError("CONFLICT", "The chat was not shared");
        return { threadId, userIds: wanted.map((row) => row.id) };
      }),
    /** Names of people of the space, for a refusal that says who cannot use the agent. */
    namesOf: (scope: KoalaAccessScope, userIds: readonly string[]) =>
      transaction(scope, async (tx) =>
        (
          await tx.$queryRaw<Array<{ name: string }>>`
            SELECT u.name FROM space_members m JOIN "user" u ON u.id=m."userId"
            WHERE m."spaceId"=${scope.spaceId} AND m."userId"=ANY(${[...userIds]}::text[]) ORDER BY u.name`
        ).map((row) => row.name),
      ),
    /**
     * Koala fork, team: a new chat of the person with a team, as «Nuova chat» does for an agent.
     * Its agent is the team's leader; the team's agents are in it and follow the team.
     */
    createTeamChat: (scope: KoalaAccessScope, input: { teamId: string; clientNonce: string }) =>
      transaction(scope, async (tx) => {
        const [team] = await tx.$queryRaw<Array<{ id: string; leaderBotId: string }>>`
          SELECT id,"leaderBotId" FROM koala_agent_teams WHERE id=${input.teamId} AND "spaceId"=${scope.spaceId}`;
        if (!team) throw new IsolationError();
        const members = (await koalaTeamMembers(tx, team.id)).map((member) => member.id);
        if (
          !members.includes(team.leaderBotId) ||
          !(await usesAll(tx, scope, scope.userId, members))
        )
          throw new IsolationError();
        const threadId = await create(tx, scope, team.leaderBotId, `team:${input.clientNonce}`);
        await tx.$executeRaw`UPDATE koala_chats SET "teamId"=${team.id} WHERE "threadId"=${threadId} AND "teamId" IS NULL`;
        await tx.$executeRaw`INSERT INTO koala_chats_teams ("threadId","spaceId","teamId","addedByUserId","addedByName")
          SELECT ${threadId},${scope.spaceId},${team.id},${scope.userId},name FROM "user" WHERE id=${scope.userId}
          ON CONFLICT DO NOTHING`;
        return { threadId, botId: team.leaderBotId };
      }),
    /** Koala fork, team: a whole team joins this chat, with the rules of addAgent. */
    addTeam: (scope: KoalaAccessScope, input: { threadId: string; teamId: string }) =>
      transaction(scope, async (tx) => {
        await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        const chat = await own(tx, scope, input.threadId);
        if (chat.kind !== "personal")
          throw new ClientError("BAD_REQUEST", "Agents join only a person's own chat");
        const [team] = await tx.$queryRaw<Array<{ id: string; name: string }>>`
          SELECT id,name FROM koala_agent_teams WHERE id=${input.teamId} AND "spaceId"=${scope.spaceId}`;
        if (!team) throw new IsolationError();
        const members = (await koalaTeamMembers(tx, team.id)).map((member) => member.id);
        if (!members.length || !(await usesAll(tx, scope, scope.userId, members)))
          throw new IsolationError();
        if ((await teamsIn(tx, input.threadId)).some((row) => row.id === team.id))
          return { added: false, name: team.name, eventSeq: null };
        const readers = await tx.$queryRaw<Array<{ userId: string }>>`
          SELECT m."userId" FROM space_members m
          WHERE m."spaceId"=${scope.spaceId} AND koala_can_read_thread(${input.threadId},m."userId")
          ORDER BY m."userId"`;
        const refused: string[] = [];
        for (const reader of readers)
          if (!(await usesAll(tx, scope, reader.userId, members))) refused.push(reader.userId);
        if (refused.length) throw new KoalaChatAgentRefusedError(refused);
        await tx.$executeRaw`INSERT INTO koala_chats_teams ("threadId","spaceId","teamId","addedByUserId","addedByName")
          SELECT ${input.threadId},${scope.spaceId},${team.id},${scope.userId},name FROM "user" WHERE id=${scope.userId}`;
        await change(tx, scope, input.threadId, "team_added", { teamId: team.id });
        const [person] = await tx.$queryRaw<
          Array<{ name: string }>
        >`SELECT name FROM "user" WHERE id=${scope.userId}`;
        const eventSeq = await note(
          tx,
          scope,
          chat,
          `Team ${team.name} aggiunto alla chat su richiesta di ${person?.name ?? chat.ownerName}`,
        );
        return { added: true, name: team.name, eventSeq };
      }),
    removeTeam: (scope: KoalaAccessScope, input: { threadId: string; teamId: string }) =>
      transaction(scope, async (tx) => {
        await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        const chat = await own(tx, scope, input.threadId);
        // A team's own chat keeps its team.
        const [removed] = await tx.$queryRaw<Array<{ name: string }>>`
          DELETE FROM koala_chats_teams kt USING koala_agent_teams t, koala_chats c
          WHERE kt."threadId"=${input.threadId} AND kt."teamId"=${input.teamId} AND t.id=kt."teamId"
            AND c."threadId"=kt."threadId" AND c."teamId" IS DISTINCT FROM kt."teamId"
          RETURNING t.name`;
        if (!removed) return { removed: false, name: null, eventSeq: null };
        await change(tx, scope, input.threadId, "team_removed", { teamId: input.teamId });
        const [person] = await tx.$queryRaw<
          Array<{ name: string }>
        >`SELECT name FROM "user" WHERE id=${scope.userId}`;
        const eventSeq = await note(
          tx,
          scope,
          chat,
          `Team ${removed.name} tolto dalla chat su richiesta di ${person?.name ?? chat.ownerName}`,
        );
        return { removed: true, name: removed.name, eventSeq };
      }),
    /**
     * Koala fork, team: who answers a team's chat. Its current leader while still in the team and
     * usable by the person; otherwise the agent the chat was opened with.
     */
    leaderOf: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        const chat = await load(tx, scope, threadId);
        const [team] = await tx.$queryRaw<Array<{ leaderBotId: string }>>`
          SELECT t."leaderBotId" FROM koala_chats c JOIN koala_agent_teams t ON t.id=c."teamId"
          JOIN koala_agent_team_members m ON m."teamId"=t.id AND m."botId"=t."leaderBotId"
          JOIN bots b ON b.id=t."leaderBotId" AND b."archivedAt" IS NULL
          WHERE c."threadId"=${threadId}`;
        if (team && (await usesAll(tx, scope, scope.userId, [team.leaderBotId])))
          return team.leaderBotId;
        return chat.botId;
      }),
    /** Every agent in the chat besides its own: who may answer when named or handed work. */
    otherAgents: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        const chat = await load(tx, scope, threadId);
        return otherAgents(tx, threadId, chat.botId);
      }),
    /** Koala fork, agenti nella chat: the agents added to this chat, for its readers. */
    agents: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        await load(tx, scope, threadId);
        return guests(tx, threadId);
      }),
    /**
     * Koala fork, agenti nella chat (21/11/2026): on the owner's explicit request in their turn,
     * another agent joins their chat, so the request stays in it. Only the chat's owner; only an
     * agent the owner can use and every person who sees the chat can use. Nothing is forwarded.
     */
    addAgent: (scope: KoalaAccessScope, input: { threadId: string; botId: string }) =>
      transaction(scope, async (tx) => {
        await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        const chat = await own(tx, scope, input.threadId);
        if (chat.kind !== "personal")
          throw new ClientError("BAD_REQUEST", "Agents join only a person's own chat");
        const [bot] = await tx.$queryRaw<Array<{ name: string }>>`
          SELECT name FROM bots WHERE id=${input.botId} AND "spaceId"=${scope.spaceId} AND "archivedAt" IS NULL`;
        if (!bot || input.botId === chat.botId) throw new IsolationError();
        await requireKoalaBotAccess(tx, scope, input.botId);
        if ((await otherAgents(tx, input.threadId, chat.botId)).includes(input.botId))
          return { added: false, name: bot.name, eventSeq: null };
        const readers = await tx.$queryRaw<Array<{ userId: string }>>`
          SELECT m."userId" FROM space_members m
          WHERE m."spaceId"=${scope.spaceId} AND koala_can_read_thread(${input.threadId},m."userId")
          ORDER BY m."userId"`;
        const refused: string[] = [];
        for (const reader of readers)
          if (!(await usesAll(tx, scope, reader.userId, [input.botId])))
            refused.push(reader.userId);
        if (refused.length) throw new KoalaChatAgentRefusedError(refused);
        await tx.$executeRaw`INSERT INTO koala_chats_agents ("threadId","spaceId","botId","addedByUserId","addedByName")
          SELECT ${input.threadId},${scope.spaceId},${input.botId},${scope.userId},name FROM "user" WHERE id=${scope.userId}`;
        await change(tx, scope, input.threadId, "agent_added", { botId: input.botId });
        const [person] = await tx.$queryRaw<
          Array<{ name: string }>
        >`SELECT name FROM "user" WHERE id=${scope.userId}`;
        const eventSeq = await note(
          tx,
          scope,
          chat,
          `${bot.name} aggiunto alla chat su richiesta di ${person?.name ?? chat.ownerName}`,
        );
        return { added: true, name: bot.name, eventSeq };
      }),
    removeAgent: (scope: KoalaAccessScope, input: { threadId: string; botId: string }) =>
      transaction(scope, async (tx) => {
        await tx.$queryRaw`SELECT "threadId" FROM koala_chats WHERE "threadId"=${input.threadId} AND "spaceId"=${scope.spaceId} FOR UPDATE`;
        const chat = await own(tx, scope, input.threadId);
        const [removed] = await tx.$queryRaw<Array<{ name: string }>>`
          DELETE FROM koala_chats_agents ka USING bots b
          WHERE ka."threadId"=${input.threadId} AND ka."botId"=${input.botId} AND b.id=ka."botId"
          RETURNING b.name`;
        if (!removed) return { removed: false, name: null, eventSeq: null };
        await change(tx, scope, input.threadId, "agent_removed", { botId: input.botId });
        const [person] = await tx.$queryRaw<
          Array<{ name: string }>
        >`SELECT name FROM "user" WHERE id=${scope.userId}`;
        const eventSeq = await note(
          tx,
          scope,
          chat,
          `${removed.name} tolto dalla chat su richiesta di ${person?.name ?? chat.ownerName}`,
        );
        return { removed: true, name: removed.name, eventSeq };
      }),
    leave: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        const chat = await load(tx, scope, threadId);
        if (chat.owned || chat.oversight || chat.kind === "primary")
          throw new ClientError("FORBIDDEN", "Only a recipient can leave this chat");
        await tx.$executeRaw`INSERT INTO koala_chats_exits ("spaceId","threadId","userId") VALUES (${scope.spaceId},${threadId},${scope.userId}) ON CONFLICT DO NOTHING`;
        await tx.$executeRaw`DELETE FROM thread_reads WHERE "threadId"=${threadId} AND "userId"=${scope.userId}`;
        await change(tx, scope, threadId, "left");
        return ok;
      }),
    /** Koala fork, chat nella barra (21/11/2026): pin, archive or move a chat for this person. */
    place: (scope: KoalaAccessScope, input: KoalaChatPlaceInput) =>
      transaction(scope, async (tx) => {
        await load(tx, scope, input.threadId);
        await koalaPlaceChat(tx, scope, input);
        return ok;
      }),
    /**
     * «Elimina»: whoever opened the chat, or a company administrator, deletes it for everyone;
     * anyone else only hides it for themselves.
     */
    remove: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        const chat = await load(tx, scope, threadId);
        if (!chat.canDelete) {
          await koalaPlaceChat(tx, scope, { threadId, archived: true });
          return { outcome: "hidden" as const };
        }
        await koalaDeleteChat(tx, scope, threadId);
        await change(tx, scope, threadId, "deleted");
        return { outcome: "deleted" as const };
      }),
    restore: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        await koalaRestoreChat(tx, scope, threadId);
        await change(tx, scope, threadId, "restored");
        return ok;
      }),
    deleted: (scope: KoalaAccessScope) =>
      transaction(scope, async (tx) => ({
        chats: await koalaDeletedChats(tx, scope, (threadId, title) =>
          koalaText(prisma, "koala_chats", threadId, scope.spaceId).open("title", title),
        ),
      })),
    traces: (scope: KoalaAccessScope, threadId: string) =>
      transaction(scope, async (tx) => {
        const chat = await load(tx, scope, threadId);
        const reads = chat.owned
          ? await tx.$queryRaw<
              Array<{
                readerUserId: string;
                readerName: string;
                readerRole: "owner" | "companyAdmin";
                firstOpenedAt: Date;
              }>
            >`
        SELECT "readerUserId","readerName","readerRole","firstOpenedAt" FROM koala_chats_reads WHERE "threadId"=${threadId} ORDER BY "firstOpenedAt"`
          : [];
        const changes = await tx.$queryRaw<
          Array<{
            id: string;
            actorName: string;
            kind: "created" | "renamed" | "shared" | "left";
            createdAt: Date;
          }>
        >`
        SELECT id,"actorName",kind,"createdAt" FROM koala_chats_changes WHERE "threadId"=${threadId}
          AND kind IN ('created','renamed','shared','left') AND
          (${!chat.oversight} OR "createdAt">=koala_chats_privacy_since(${scope.spaceId},${scope.userId})) ORDER BY "createdAt",id`;
        return {
          reads: reads.map((row) => ({ ...row, firstOpenedAt: row.firstOpenedAt.toISOString() })),
          changes: changes.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
        };
      }),
  };
}
export { koalaLoadChatSummaries } from "./koala-chats-summaries.js";
