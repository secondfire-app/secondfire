import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";
import { managedOrganizationId } from "./spaces/organization-items.js";
import { lockOrganizationMembers } from "./spaces/organization-members.js";

export type KoalaDelegatedAction = "postiz_connect" | "practice_model";
type Scope = { spaceId: string; userId: string };
type Delegation = {
  id: string;
  userId: string;
  action: KoalaDelegatedAction;
  serverId: string | null;
  grantedAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

const refused = () =>
  new ClientError(
    "FORBIDDEN",
    "Questo incarico richiede una delega attiva o un amministratore dell’azienda.",
  );

export async function lockedKoalaManager(tx: Prisma.TransactionClient, actor: Scope) {
  const org = await managedOrganizationId(tx, actor);
  if (!org) throw refused();
  await lockOrganizationMembers(tx, org);
  const [office] = await tx.$queryRaw<
    { ok: boolean }[]
  >`SELECT koala_levels_internal_member(${actor.spaceId},${actor.userId}) AS ok`;
  if (!office?.ok || (await managedOrganizationId(tx, actor)) !== org) throw refused();
  return org;
}

export async function koalaCanSelectPracticeModel(
  db: Pick<PrismaClient, "$queryRaw">,
  actor: Scope,
) {
  const [row] = await db.$queryRaw<{ allowed: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM koala_operational_delegations d
      JOIN spaces s ON s.id=${actor.spaceId} AND s."organizationId"=d."organizationId" AND s."deletingAt" IS NULL
      WHERE d.action='practice_model' AND d."userId"=${actor.userId} AND d."revokedAt" IS NULL
      AND (d."expiresAt" IS NULL OR d."expiresAt">clock_timestamp())
      AND koala_levels_internal_member(s.id,d."userId")) AS allowed`;
  return row?.allowed === true;
}

/** Operation, grant and revocation use the same membership lock. This never grants an admin role. */
export async function koalaDelegatedOrganization(
  tx: Prisma.TransactionClient,
  actor: Scope,
  action: KoalaDelegatedAction,
  serverId: string | null,
  recordUse: boolean,
) {
  const space = await tx.space.findUnique({
    where: { id: actor.spaceId },
    select: { organizationId: true },
  });
  if (!space) throw refused();
  await lockOrganizationMembers(tx, space.organizationId);
  const [office] = await tx.$queryRaw<
    { ok: boolean }[]
  >`SELECT koala_levels_internal_member(${actor.spaceId},${actor.userId}) AS ok`;
  if (!office?.ok) throw refused();
  if ((await managedOrganizationId(tx, actor)) === space.organizationId)
    return space.organizationId;
  const [grant] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT d.id FROM koala_operational_delegations d
    WHERE d."organizationId"=${space.organizationId} AND d."userId"=${actor.userId} AND d.action=${action}
      AND d."serverId" IS NOT DISTINCT FROM ${serverId}::text
      AND d."revokedAt" IS NULL AND (d."expiresAt" IS NULL OR d."expiresAt">clock_timestamp())
      AND koala_levels_internal_member(${actor.spaceId},${actor.userId})`;
  if (!grant) throw refused();
  if (recordUse)
    await koalaUseMetadata(
      tx,
      () => tx.$executeRaw`INSERT INTO koala_levels_audit ("organizationId",actor,action,target)
    VALUES (${space.organizationId},${actor.userId},'delegation.used',${grant.id})`,
    );
  return space.organizationId;
}

export async function koalaPostizProfile(
  db: Pick<PrismaClient, "$queryRaw">,
  actor: Scope,
  serverId: string,
) {
  // Read only the binding of this office's server; never send credential material or names of other accounts.
  const [row] = await runAsSystem(
    "look up the workspace and profile of the organization's Postiz endpoint",
    () =>
      db.$queryRaw<{ externalWorkspaceId: string; externalProfileId: string }[]>`
      SELECT p."externalWorkspaceId",p."externalProfileId" FROM koala_postiz_profiles p
      JOIN spaces s ON s."organizationId"=p."organizationId" AND s.id=${actor.spaceId} AND s."deletingAt" IS NULL
      WHERE p."serverId"=${serverId} AND koala_levels_internal_member(s.id,${actor.userId})`,
  );
  if (!row)
    throw new ClientError(
      "FORBIDDEN",
      "Chiedi all’amministratore di assegnare lo spazio e il profilo social di Postiz.",
    );
  return row;
}

export function koalaDelegations(prisma: PrismaClient) {
  const manage = <T>(actor: Scope, fn: (tx: Prisma.TransactionClient, org: string) => Promise<T>) =>
    runAsSystem("manage a named operational delegation as the organization administrator", () =>
      prisma.$transaction(async (tx) => fn(tx, await lockedKoalaManager(tx, actor))),
    );
  return {
    profiles: (actor: Scope) =>
      runAsSystem(
        "list the active Postiz connection duties of this internal person",
        () =>
          prisma.$queryRaw<
            { serverId: string; name: string }[]
          >`SELECT p."serverId",m.name FROM spaces s
        JOIN koala_postiz_profiles p ON p."organizationId"=s."organizationId" JOIN mcp_servers m ON m.id=p."serverId"
        WHERE s.id=${actor.spaceId} AND koala_levels_internal_member(s.id,${actor.userId})
        AND (EXISTS (SELECT 1 FROM member person WHERE person."organizationId"=s."organizationId" AND person."userId"=${actor.userId}
          AND regexp_split_to_array(person.role,',') && ARRAY['owner','admin'])
        OR EXISTS (SELECT 1 FROM koala_operational_delegations d WHERE d."serverId"=p."serverId" AND d.action='postiz_connect'
          AND d."userId"=${actor.userId} AND d."revokedAt" IS NULL AND (d."expiresAt" IS NULL OR d."expiresAt">clock_timestamp()))) ORDER BY m.name`,
      ),
    list: (actor: Scope) =>
      manage(
        actor,
        (tx, org) => tx.$queryRaw<Delegation[]>`
      SELECT id,"userId",action,"serverId","grantedAt","expiresAt","revokedAt"
      FROM koala_operational_delegations WHERE "organizationId"=${org} ORDER BY "grantedAt" DESC,id`,
      ),
    grant: (
      actor: Scope,
      input: {
        userId: string;
        action: KoalaDelegatedAction;
        serverId?: string;
        expiresAt?: string;
      },
    ) =>
      manage(actor, async (tx, org) => {
        const server = input.serverId ?? null;
        if ((input.action === "postiz_connect") !== Boolean(server)) throw refused();
        const expiry = input.expiresAt ? new Date(input.expiresAt) : null;
        if (expiry && (!Number.isFinite(expiry.getTime()) || expiry <= new Date()))
          throw new ClientError("BAD_REQUEST", "Scegli una scadenza futura.");
        const [member] = await tx.$queryRaw<Array<{ ok: boolean }>>`
          SELECT koala_levels_internal_member(${actor.spaceId},${input.userId}) AS ok`;
        if (!member?.ok)
          throw new ClientError("BAD_REQUEST", "Scegli una persona interna all’ufficio.");
        if (server) {
          const profile = await tx.$queryRaw<
            { id: string }[]
          >`SELECT "serverId" AS id FROM koala_postiz_profiles
            WHERE "organizationId"=${org} AND "serverId"=${server} FOR SHARE`;
          if (!profile.length)
            throw new ClientError("BAD_REQUEST", "Scegli un profilo Postiz dell’azienda.");
        }
        await tx.$executeRaw`UPDATE koala_operational_delegations SET "revokedAt"=clock_timestamp(),"revokedBy"=${actor.userId}
          WHERE "organizationId"=${org} AND "userId"=${input.userId} AND action=${input.action}
          AND "serverId" IS NOT DISTINCT FROM ${server}::text AND "revokedAt" IS NULL AND "expiresAt"<=clock_timestamp()`;
        const [row] = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO koala_operational_delegations ("organizationId","userId",action,"serverId","grantedBy","expiresAt")
          VALUES (${org},${input.userId},${input.action},${server},${actor.userId},${expiry})
          ON CONFLICT ("organizationId","userId",action,"serverId") WHERE "revokedAt" IS NULL DO NOTHING RETURNING id`;
        if (!row) throw new ClientError("CONFLICT", "Questa delega è già attiva.");
        await tx.$executeRaw`INSERT INTO koala_levels_audit ("organizationId",actor,action,target,details)
          VALUES (${org},${actor.userId},'delegation.granted',${row.id},${JSON.stringify(input)}::jsonb)`;
        return row;
      }),
    revoke: (actor: Scope, id: string) =>
      manage(actor, async (tx, org) => {
        const result = await tx.$executeRaw`UPDATE koala_operational_delegations
        SET "revokedAt"=clock_timestamp(),"revokedBy"=${actor.userId} WHERE id=${id}
        AND "organizationId"=${org} AND "revokedAt" IS NULL`;
        if (result)
          await tx.$executeRaw`INSERT INTO koala_levels_audit ("organizationId",actor,action,target)
        VALUES (${org},${actor.userId},'delegation.revoked',${id})`;
        return { ok: true as const };
      }),
  };
}
