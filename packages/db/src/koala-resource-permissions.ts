import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { lockedKoalaManager } from "./koala-operational-delegations.js";

export type KoalaResourceKind =
  | "app"
  | "tool"
  | "install"
  | "skill"
  | "model"
  | "site"
  | "folder"
  | "document";
type Subject = { spaceId: string; userId: string };
type Entry = { kind: KoalaResourceKind; resource: string; label: string };
type Recipient = { recipient: "internal" | "person" | "team" | "agent"; who: string };
type Grant = Recipient & Pick<Entry, "resource" | "kind">;
export function koalaResourcePermissions(db: PrismaClient) {
  const admin = <T>(
    actor: Subject,
    work: (tx: Prisma.TransactionClient, org: string) => Promise<T>,
  ) =>
    runAsSystem("set or inspect the office's resource grants as its administrator", () =>
      db.$transaction(async (tx) => work(tx, await lockedKoalaManager(tx, actor))),
    );
  return {
    list: (actor: Subject) =>
      admin(actor, async (tx, org) => {
        const [resources, grants, bots, profiles] = await Promise.all([
          tx.$queryRaw<
            Entry[]
          >`SELECT kind,resource,label FROM koala_level_catalog(${actor.spaceId}) ORDER BY kind,label,resource`,
          tx.$queryRaw<
            Grant[]
          >`SELECT kind,resource,recipient,who FROM koala_level_grants WHERE "spaceId"=${actor.spaceId} ORDER BY kind,resource,recipient,who`,
          tx.bot.findMany({
            where: { spaceId: actor.spaceId, archivedAt: null },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          }),
          tx.$queryRaw<
            {
              serverId: string;
              name: string;
              externalProfileId: string;
              externalWorkspaceId: string;
            }[]
          >`
          SELECT p."serverId",m.name,p."externalProfileId",p."externalWorkspaceId" FROM koala_postiz_profiles p JOIN mcp_servers m ON m.id=p."serverId"
          WHERE p."organizationId"=${org} ORDER BY m.name,p."serverId"`,
        ]);
        return { resources, grants, bots, profiles };
      }),
    change: (actor: Subject, input: Grant & { allow: boolean }) =>
      admin(actor, async (tx, org) => {
        const found = await tx.$queryRaw<
          { id: string }[]
        >`SELECT resource AS id FROM koala_level_catalog(${actor.spaceId})
        WHERE kind=${input.kind} AND resource=${input.resource}`;
        if (!found.length)
          throw new ClientError("NOT_FOUND", "Risorsa non disponibile in questo ufficio.");
        const [valid] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT CASE ${input.recipient}::text
        WHEN 'internal' THEN ${input.who}='*'
        WHEN 'person' THEN EXISTS (SELECT 1 FROM space_members sm WHERE sm."spaceId"=${actor.spaceId} AND sm."userId"=${input.who}
          AND (${input.kind}='document' OR koala_levels_internal_member(sm."spaceId",sm."userId")))
        WHEN 'team' THEN EXISTS (SELECT 1 FROM koala_access_teams WHERE "spaceId"=${actor.spaceId} AND id=${input.who})
        WHEN 'agent' THEN EXISTS (SELECT 1 FROM bots WHERE "spaceId"=${actor.spaceId} AND id=${input.who} AND "archivedAt" IS NULL)
        ELSE false END AS ok`;
        if (!valid?.ok)
          throw new ClientError("BAD_REQUEST", "Scegli un destinatario dell’ufficio.");
        await tx.$executeRaw`INSERT INTO koala_level_resources ("spaceId",kind,resource)
        VALUES (${actor.spaceId},${input.kind},${input.resource}) ON CONFLICT DO NOTHING`;
        const changed = input.allow
          ? await tx.$executeRaw`INSERT INTO koala_level_grants ("spaceId",kind,resource,recipient,who)
        VALUES (${actor.spaceId},${input.kind},${input.resource},${input.recipient},${input.who}) ON CONFLICT DO NOTHING`
          : await tx.$executeRaw`DELETE FROM koala_level_grants WHERE "spaceId"=${actor.spaceId} AND kind=${input.kind} AND resource=${input.resource}
        AND recipient=${input.recipient} AND who=${input.who}`;
        if (input.kind === "site" && input.recipient === "agent") {
          const scope = { loginId: input.resource, botId: input.who };
          if (input.allow)
            await tx.organizationLoginGrant.upsert({
              where: { loginId_botId: scope },
              create: scope,
              update: {},
            });
          else await tx.organizationLoginGrant.deleteMany({ where: scope });
        }
        if (changed)
          await tx.$executeRaw`INSERT INTO koala_levels_audit ("organizationId",actor,action,target,details)
        VALUES (${org},${actor.userId},${input.allow ? "resource.granted" : "resource.revoked"},${input.resource},${JSON.stringify(input)}::jsonb)`;
        return { ok: true as const };
      }),
  };
}
