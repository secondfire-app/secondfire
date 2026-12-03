import { randomUUID } from "node:crypto";
import type {
  KoalaAccessBoundary,
  KoalaAccessCompany,
  KoalaAccessGrant,
  KoalaAccessMe,
  KoalaAccessPerson,
  KoalaAccessTeam,
  KoalaAccessTeamAgent,
  KoalaGuestAppointmentNotice,
  KoalaPrivateChatPolicy,
} from "@rakazo/contracts";
import {
  KoalaAccessBoundarySaveSchema,
  KoalaAccessGrantInputSchema,
  KoalaAccessPersonRoleSchema,
  KoalaAccessPrivacySchema,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { z } from "zod";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import type { KoalaAccessScope } from "./koala-access.js";
import {
  koalaCompanyRole,
  requireKoalaBotAccess,
  requireKoalaCompanyManager,
} from "./koala-access.js";

type Tx = Prisma.TransactionClient;
const ok = { ok: true as const };
const forbidden = () =>
  new ClientError("FORBIDDEN", "Your company role does not allow this change");
const conflict = (message: string) => new ClientError("CONFLICT", message);
const isManager = (role: string | null) => role === "owner" || role === "companyAdmin";

/** All writes serialize within the company, so role checks and shared-preset decisions stay current. */
export function createKoalaAccessService(prisma: PrismaClient) {
  const transaction = <T>(scope: KoalaAccessScope, work: (tx: Tx) => Promise<T>) =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala-access:${scope.spaceId}`}))`;
      if (!(await koalaCompanyRole(tx, scope))) throw new IsolationError();
      return work(tx);
    });
  const owner = async (db: Tx, scope: KoalaAccessScope) => {
    if ((await koalaCompanyRole(db, scope)) !== "owner") throw forbidden();
  };
  const member = async (db: Tx, scope: KoalaAccessScope, userId: string) => {
    const row = await db.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId: scope.spaceId, userId } },
      select: { role: true },
    });
    if (!row) throw new IsolationError();
    return row;
  };
  const team = async (db: Tx, scope: KoalaAccessScope, teamId: string) => {
    const [row] = await db.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM koala_access_teams WHERE id=${teamId} AND "spaceId"=${scope.spaceId}`;
    if (!row) throw new IsolationError();
  };
  const canChangeMembers = async (
    tx: Tx,
    scope: KoalaAccessScope,
    teamId: string,
    userId: string,
  ) => {
    await team(tx, scope, teamId);
    await member(tx, scope, userId);
    if (!isManager(await koalaCompanyRole(tx, scope))) {
      const [led] = await tx.$queryRaw<
        Array<{ allowed: boolean }>
      >`SELECT koala_access_leads(${teamId}) AS allowed`;
      if (!led?.allowed) throw forbidden();
    }
    const [current] = await tx.$queryRaw<
      Array<{ isLeader: boolean }>
    >`SELECT "isLeader" FROM koala_access_team_members WHERE "teamId"=${teamId} AND "userId"=${userId}`;
    if (current?.isLeader) throw conflict("Choose another team leader before removing this person");
  };
  const teams = (scope: KoalaAccessScope) => prisma.$queryRaw<KoalaAccessTeam[]>`
    SELECT t.id,t.name,max(m."userId") FILTER(WHERE m."isLeader") AS "leaderUserId",
      COALESCE(array_agg(m."userId" ORDER BY m."userId") FILTER(WHERE m."userId" IS NOT NULL),ARRAY[]::text[]) AS "memberIds"
    FROM koala_access_teams t LEFT JOIN koala_access_team_members m ON m."teamId"=t.id
    WHERE t."spaceId"=${scope.spaceId} GROUP BY t.id ORDER BY lower(t.name),t.id`;
  const me = async (scope: KoalaAccessScope): Promise<KoalaAccessMe> => {
    const role = await koalaCompanyRole(prisma, scope);
    if (!role) throw new IsolationError();
    const [members, led] = await Promise.all([
      prisma.spaceMember.count({ where: { spaceId: scope.spaceId } }),
      prisma.$queryRaw<
        Array<{ teamId: string }>
      >`SELECT "teamId" FROM koala_access_team_members WHERE "spaceId"=${scope.spaceId} AND "userId"=${scope.userId} AND "isLeader" ORDER BY "teamId"`,
    ]);
    return {
      role,
      shared: members > 1,
      ledTeamIds: led.map((row) => row.teamId),
      canManageAgents: isManager(role),
      canManageTeams: isManager(role),
      canAppointCompanyAdmins: role === "owner",
      canManagePrivacy: role === "owner",
    };
  };
  const privacy = async (scope: KoalaAccessScope) => {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        policy: KoalaPrivateChatPolicy;
        changedByUserId: string | null;
        changedByName: string;
        createdAt: Date;
      }>
    >`
      SELECT id,policy,"changedByUserId","changedByName","createdAt" FROM koala_access_privacy_history WHERE "spaceId"=${scope.spaceId} ORDER BY "createdAt" DESC,id DESC`;
    return KoalaAccessPrivacySchema.parse({
      policy: rows[0]?.policy ?? "nobody",
      history: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    });
  };
  const requireInternalAppointment = async (tx: Tx, scope: KoalaAccessScope, userId: string) => {
    const row = await tx.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId: scope.spaceId, userId } },
      select: { role: true, member: { select: { role: true } } },
    });
    if (!row) throw new IsolationError();
    if (
      [row.role, row.member.role].some((roles) =>
        roles.split(",").some((role) => role.trim() === "guest"),
      )
    )
      throw new ClientError(
        "FORBIDDEN",
        "La persona deve prima accettare l’invito aziendale. Poi potrai nominarla.",
      );
  };
  const setLeader = async (
    tx: Tx,
    scope: KoalaAccessScope,
    teamId: string,
    userId: string | null,
  ) => {
    await team(tx, scope, teamId);
    if (userId) await requireInternalAppointment(tx, scope, userId);
    await tx.$executeRaw`UPDATE koala_access_team_members SET "isLeader"=false WHERE "teamId"=${teamId} AND "isLeader"`;
    if (userId)
      await tx.$executeRaw`INSERT INTO koala_access_team_members ("spaceId","teamId","userId","isLeader") VALUES (${scope.spaceId},${teamId},${userId},true) ON CONFLICT ("teamId","userId") DO UPDATE SET "isLeader"=true`;
  };
  const company = async (scope: KoalaAccessScope): Promise<KoalaAccessCompany> => {
    const capabilities = await me(scope);
    const [people, teamRows, boundaries, policy] = await Promise.all([
      runAsSystem(
        "read public roles of the verified company member's colleagues",
        () => prisma.$queryRaw<KoalaAccessPerson[]>`
        SELECT m."userId",u.name,u.email,koala_company_role(m."spaceId",m."userId") AS role,
          COALESCE(array_agg(tm."teamId" ORDER BY tm."teamId") FILTER(WHERE tm."teamId" IS NOT NULL),ARRAY[]::text[]) AS "teamIds",
          COALESCE(array_agg(tm."teamId" ORDER BY tm."teamId") FILTER(WHERE tm."isLeader"),ARRAY[]::text[]) AS "ledTeamIds"
        FROM space_members m JOIN "user" u ON u.id=m."userId"
        LEFT JOIN koala_access_team_members tm ON tm."spaceId"=m."spaceId" AND tm."userId"=m."userId"
        WHERE m."spaceId"=${scope.spaceId} GROUP BY m."spaceId",m."userId",u.name,u.email ORDER BY lower(u.name),m."userId"`,
      ),
      teams(scope),
      capabilities.canManageAgents
        ? prisma.$queryRaw<KoalaAccessBoundary[]>`
        SELECT b.id,b.name,b.boundaries,count(g.id)::int AS uses FROM koala_access_boundaries b
        LEFT JOIN koala_access_grants g ON g."boundaryId"=b.id WHERE b."spaceId"=${scope.spaceId} GROUP BY b.id ORDER BY lower(b.name),b.id`
        : Promise.resolve([]),
      privacy(scope),
    ]);
    return { me: capabilities, people, teams: teamRows, boundaries, privacy: policy };
  };
  return {
    me,
    company,
    agent: async (scope: KoalaAccessScope, botId: string) => {
      const access = await requireKoalaBotAccess(prisma, scope, botId);
      const canManage = isManager(await koalaCompanyRole(prisma, scope));
      const grants = canManage
        ? await prisma.$queryRaw<KoalaAccessGrant[]>`
        SELECT id,recipient,"teamId","userId",level,"boundaryId","ownBoundaries","decidedByUserId","decidedByName"
        FROM koala_access_grants WHERE "spaceId"=${scope.spaceId} AND "botId"=${botId}
        ORDER BY CASE recipient WHEN 'everyone' THEN 0 WHEN 'team' THEN 1 ELSE 2 END,id`
        : [];
      return { access, canManage, grants };
    },
    team: async (scope: KoalaAccessScope, teamId: string) => {
      await me(scope);
      const row = (await teams(scope)).find((row) => row.id === teamId);
      if (!row) throw new IsolationError();
      const agents = await prisma.$queryRaw<KoalaAccessTeamAgent[]>`
        SELECT b.id,b.name,CASE WHEN t.id IS NOT NULL THEN 'team' ELSE 'everyone' END AS source,
          COALESCE(t.level,e.level) AS level
        FROM bots b
        LEFT JOIN koala_access_grants t ON t."botId"=b.id AND t."teamId"=${teamId}
        LEFT JOIN koala_access_grants e ON e."botId"=b.id AND e.recipient='everyone'
        WHERE b."spaceId"=${scope.spaceId} AND COALESCE(t.level,e.level) IN ('limited','full')
          AND b."archivedAt" IS NULL AND b.id IN (SELECT bot_id FROM koala_effective_bot_access_rows(${scope.userId},NULL,false) WHERE access->>'level'<>'hidden') ORDER BY lower(b.name),b.id`;
      return { team: row, agents };
    },
    teamSave: (scope: KoalaAccessScope, input: { teamId?: string; name: string }) =>
      transaction(scope, async (tx) => {
        await requireKoalaCompanyManager(tx, scope);
        const name = input.name.trim();
        if (!name || name.length > 100) throw new ClientError("BAD_REQUEST", "Choose a team name");
        const [duplicate] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM koala_access_teams WHERE "spaceId"=${scope.spaceId} AND lower(name)=lower(${name}) AND id<>${input.teamId ?? ""}`;
        if (duplicate) throw conflict("A team already has this name");
        const id = input.teamId ?? randomUUID();
        if (input.teamId) {
          await team(tx, scope, id);
          await tx.$executeRaw`UPDATE koala_access_teams SET name=${name} WHERE id=${id} AND "spaceId"=${scope.spaceId}`;
        } else
          await tx.$executeRaw`INSERT INTO koala_access_teams (id,"spaceId",name) VALUES (${id},${scope.spaceId},${name})`;
        return { id };
      }),
    teamRemove: (scope: KoalaAccessScope, teamId: string) =>
      transaction(scope, async (tx) => {
        await requireKoalaCompanyManager(tx, scope);
        await team(tx, scope, teamId);
        await tx.$executeRaw`DELETE FROM koala_access_teams WHERE id=${teamId} AND "spaceId"=${scope.spaceId}`;
        return ok;
      }),
    teamLeader: (scope: KoalaAccessScope, input: { teamId: string; userId: string | null }) =>
      transaction(scope, async (tx) => {
        await requireKoalaCompanyManager(tx, scope);
        await setLeader(tx, scope, input.teamId, input.userId);
        return ok;
      }),
    teamMember: (
      scope: KoalaAccessScope,
      input: { teamId: string; userId: string; present: boolean },
    ) =>
      transaction(scope, async (tx) => {
        await canChangeMembers(tx, scope, input.teamId, input.userId);
        if (input.present)
          await tx.$executeRaw`INSERT INTO koala_access_team_members ("spaceId","teamId","userId") VALUES (${scope.spaceId},${input.teamId},${input.userId}) ON CONFLICT ("teamId","userId") DO NOTHING`;
        else
          await tx.$executeRaw`DELETE FROM koala_access_team_members WHERE "teamId"=${input.teamId} AND "userId"=${input.userId} AND NOT "isLeader"`;
        return ok;
      }),
    removalPreview: (scope: KoalaAccessScope, input: { teamId: string; userId: string }) =>
      transaction(scope, async (tx) => {
        await canChangeMembers(tx, scope, input.teamId, input.userId);
        const candidates = await tx.$queryRaw<
          Array<{ id: string; name: string }>
        >`SELECT id,name FROM bots WHERE "spaceId"=${scope.spaceId} AND "archivedAt" IS NULL AND id IN (SELECT bot_id FROM koala_effective_bot_access_rows(${scope.userId},NULL,false) WHERE access->>'level'<>'hidden')`;
        const visibleToPerson = () =>
          runAsSystemInTransaction(
            tx,
            "preview team removal using the canonical resolver for its verified member",
            () =>
              tx.$queryRaw<
                Array<{ id: string }>
              >`SELECT id FROM bots WHERE id=ANY(${candidates.map((bot) => bot.id)}::text[]) AND id IN (SELECT bot_id FROM koala_effective_bot_access_rows(${input.userId},NULL,false) WHERE access->>'level'<>'hidden')`,
          );
        await tx.$executeRawUnsafe("SAVEPOINT koala_access_preview");
        try {
          const before = new Set((await visibleToPerson()).map((bot) => bot.id));
          await tx.$executeRaw`DELETE FROM koala_access_team_members WHERE "teamId"=${input.teamId} AND "userId"=${input.userId} AND NOT "isLeader"`;
          const after = new Set((await visibleToPerson()).map((bot) => bot.id));
          return { agents: candidates.filter((bot) => before.has(bot.id) && !after.has(bot.id)) };
        } finally {
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT koala_access_preview");
        }
      }),
    personRole: (scope: KoalaAccessScope, raw: z.input<typeof KoalaAccessPersonRoleSchema>) =>
      transaction(scope, async (tx) => {
        const input = KoalaAccessPersonRoleSchema.parse(raw);
        await requireKoalaCompanyManager(tx, scope);
        const target = await member(tx, scope, input.userId);
        if (
          target.role
            .split(",")
            .map((role) => role.trim())
            .includes("owner")
        )
          throw forbidden();
        const [administrator] = await tx.$queryRaw<
          Array<{ userId: string }>
        >`SELECT "userId" FROM koala_company_admins WHERE "spaceId"=${scope.spaceId} AND "userId"=${input.userId}`;
        if (input.role === "companyAdmin" || administrator) await owner(tx, scope);
        if (input.role === "companyAdmin" || input.role === "teamLeader")
          await requireInternalAppointment(tx, scope, input.userId);
        if (input.role === "companyAdmin")
          await tx.$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId") VALUES (${scope.spaceId},${input.userId}) ON CONFLICT DO NOTHING`;
        else if (administrator)
          await tx.$executeRaw`DELETE FROM koala_company_admins WHERE "spaceId"=${scope.spaceId} AND "userId"=${input.userId}`;
        await tx.$executeRaw`UPDATE koala_access_team_members SET "isLeader"=false WHERE "spaceId"=${scope.spaceId} AND "userId"=${input.userId} AND "isLeader"`;
        if (input.role === "teamLeader")
          for (const teamId of [...new Set(input.teamIds)])
            await setLeader(tx, scope, teamId, input.userId);
        return ok;
      }),
    boundarySave: (scope: KoalaAccessScope, raw: z.input<typeof KoalaAccessBoundarySaveSchema>) =>
      transaction(scope, async (tx) => {
        const input = KoalaAccessBoundarySaveSchema.parse(raw);
        await requireKoalaCompanyManager(tx, scope);
        if (input.id) {
          const [existing] = await tx.$queryRaw<
            Array<{ uses: number }>
          >`SELECT count(g.id)::int AS uses FROM koala_access_boundaries b LEFT JOIN koala_access_grants g ON g."boundaryId"=b.id WHERE b.id=${input.id} AND b."spaceId"=${scope.spaceId} GROUP BY b.id`;
          if (!existing) throw new IsolationError();
          if (existing.uses > 1 && !input.change)
            throw conflict(
              "These boundaries are used elsewhere; choose change everywhere or save a copy",
            );
        }
        const id = input.id && input.change !== "copy" ? input.id : randomUUID();
        const [duplicate] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM koala_access_boundaries WHERE "spaceId"=${scope.spaceId} AND lower(name)=lower(${input.name}) AND id<>${id}`;
        if (duplicate) throw conflict("Boundaries already use this name");
        await tx.$executeRaw`INSERT INTO koala_access_boundaries (id,"spaceId",name,boundaries) VALUES (${id},${scope.spaceId},${input.name},${JSON.stringify(input.boundaries)}::jsonb) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,boundaries=EXCLUDED.boundaries,"updatedAt"=clock_timestamp()`;
        return { id };
      }),
    boundaryRemove: (scope: KoalaAccessScope, id: string) =>
      transaction(scope, async (tx) => {
        await requireKoalaCompanyManager(tx, scope);
        const [used] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM koala_access_grants WHERE "spaceId"=${scope.spaceId} AND "boundaryId"=${id} LIMIT 1`;
        if (used) throw conflict("These boundaries are still in use");
        if (
          !(await tx.$executeRaw`DELETE FROM koala_access_boundaries WHERE id=${id} AND "spaceId"=${scope.spaceId}`)
        )
          throw new IsolationError();
        return ok;
      }),
    grantSet: (scope: KoalaAccessScope, raw: z.input<typeof KoalaAccessGrantInputSchema>) =>
      transaction(scope, async (tx) => {
        const input = KoalaAccessGrantInputSchema.parse(raw);
        await requireKoalaCompanyManager(tx, scope);
        await requireKoalaBotAccess(tx, scope, input.botId);
        if (input.userId) await member(tx, scope, input.userId);
        if (input.teamId) await team(tx, scope, input.teamId);
        if (input.boundaryId) {
          const [boundary] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM koala_access_boundaries WHERE id=${input.boundaryId} AND "spaceId"=${scope.spaceId}`;
          if (!boundary) throw new IsolationError();
        }
        const person = await tx.user.findUniqueOrThrow({
          where: { id: scope.userId },
          select: { name: true },
        });
        await tx.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"teamId","userId",level,"boundaryId","ownBoundaries","decidedByUserId","decidedByName")
        VALUES (${randomUUID()},${scope.spaceId},${input.botId},${input.recipient},${input.teamId ?? null},${input.userId ?? null},${input.level},${input.boundaryId ?? null},${input.ownBoundaries ? JSON.stringify(input.ownBoundaries) : null}::jsonb,${scope.userId},${person.name})
        ON CONFLICT ("botId",recipient,"teamId","userId") DO UPDATE SET level=EXCLUDED.level,"boundaryId"=EXCLUDED."boundaryId","ownBoundaries"=EXCLUDED."ownBoundaries","decidedByUserId"=EXCLUDED."decidedByUserId","decidedByName"=EXCLUDED."decidedByName","updatedAt"=clock_timestamp()`;
        return ok;
      }),
    grantRemove: (scope: KoalaAccessScope, input: { id: string; botId: string }) =>
      transaction(scope, async (tx) => {
        await requireKoalaCompanyManager(tx, scope);
        await requireKoalaBotAccess(tx, scope, input.botId);
        await tx.$executeRaw`DELETE FROM koala_access_grants WHERE id=${input.id} AND "botId"=${input.botId} AND "spaceId"=${scope.spaceId}`;
        return ok;
      }),
    privacySet: (scope: KoalaAccessScope, policy: KoalaPrivateChatPolicy) =>
      transaction(scope, async (tx) => {
        await owner(tx, scope);
        const [current] = await tx.$queryRaw<
          Array<{ policy: string }>
        >`SELECT policy FROM koala_access_privacy_history WHERE "spaceId"=${scope.spaceId} ORDER BY "createdAt" DESC,id DESC LIMIT 1`;
        if ((current?.policy ?? "nobody") === policy) return ok;
        await tx.$executeRaw`INSERT INTO koala_access_privacy_history (id,"spaceId",policy,"changedByUserId","changedByName") VALUES (${randomUUID()},${scope.spaceId},${policy},${scope.userId},'')`;
        return ok;
      }),
    notices: async (scope: KoalaAccessScope) => {
      await me(scope);
      const rows = await prisma.$queryRaw<
        Array<{
          id: string;
          noticeId: string;
          policy: KoalaPrivateChatPolicy;
          changedByUserId: string | null;
          changedByName: string;
          createdAt: Date;
        }>
      >`
        SELECT h.id,n.id AS "noticeId",h.policy,h."changedByUserId",h."changedByName",h."createdAt" FROM koala_access_notices n JOIN koala_access_privacy_history h ON h.id=n."historyId"
        WHERE n."spaceId"=${scope.spaceId} AND n."userId"=${scope.userId} AND n."readAt" IS NULL ORDER BY h."createdAt" DESC,h.id DESC`;
      return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    },
    guestAppointmentNotices: (scope: KoalaAccessScope) =>
      transaction(
        scope,
        (tx) =>
          tx.$queryRaw<
            KoalaGuestAppointmentNotice[]
          >`SELECT * FROM koala_guest_appointment_notices()`,
      ),
    guestAppointmentNoticeRead: (scope: KoalaAccessScope, noticeId: string) =>
      transaction(scope, async (tx) => {
        await tx.$executeRaw`SELECT koala_ack_guest_appointment(${noticeId})`;
        return ok;
      }),
    noticeRead: (scope: KoalaAccessScope, noticeId: string) =>
      transaction(scope, async (tx) => {
        await tx.$executeRaw`UPDATE koala_access_notices SET "readAt"=clock_timestamp() WHERE id=${noticeId} AND "spaceId"=${scope.spaceId} AND "userId"=${scope.userId}`;
        return ok;
      }),
  };
}
