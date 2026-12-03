import { isKoalaPostizHost } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { lockedKoalaManager } from "./koala-operational-delegations.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";
import { managedOrganizationId } from "./spaces/organization-items.js";

type Scope = { spaceId: string; userId: string; botId?: string; runId?: string };
type Request = {
  kind: "plugin" | "mcp" | "api" | "graphql" | "skill";
  name: string;
  source: string;
};
type Proposal = Request & {
  id: string;
  status: "pending" | "installed" | "refused";
  createdAt: Date;
};
const missing = () => new ClientError("NOT_FOUND", "Proposta di installazione non disponibile.");
export function koalaInstallationSource(source: string) {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    throw new ClientError("BAD_REQUEST", "Inserisci un indirizzo HTTPS valido.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    source.length > 2048
  )
    throw new ClientError("BAD_REQUEST", "Usa un indirizzo HTTPS senza credenziali o parametri.");
  return url.href;
}
export async function proposeKoalaInstallation(db: PrismaClient, scope: Scope, input: Request) {
  const source = koalaInstallationSource(input.source);
  if (isKoalaPostizHost(source))
    throw new ClientError(
      "FORBIDDEN",
      "Per Postiz collega il singolo profilo assegnato dall’ufficio.",
    );
  const name = input.name.trim();
  if (!name || name.length > 120)
    throw new ClientError("BAD_REQUEST", "Inserisci un nome per il servizio.");
  return runAsSystem(
    "record a person's or a running agent's installation request without installing anything",
    () =>
      db.$transaction(async (tx) => {
        const [access] = await tx.$queryRaw<
          { ok: boolean }[]
        >`SELECT koala_levels_internal_member(${scope.spaceId},${scope.userId})
      AND (${scope.runId ?? null}::text IS NULL OR EXISTS (SELECT 1 FROM runs WHERE id=${scope.runId ?? null} AND "spaceId"=${scope.spaceId}
        AND "botId"=${scope.botId ?? null} AND "userId"=${scope.userId})) AS ok`;
        if (!access?.ok) throw missing();
        const [row] = await tx.$queryRaw<
          { id: string }[]
        >`INSERT INTO koala_installation_proposals ("spaceId","userId","botId","runId",kind,name,source)
      VALUES (${scope.spaceId},${scope.userId},${scope.botId ?? null},${scope.runId ?? null},${input.kind},${name},${source})
      ON CONFLICT ("spaceId","userId",kind,source) WHERE status='pending' DO UPDATE SET name=EXCLUDED.name RETURNING id`;
        if (!row) throw missing();
        return row;
      }),
  );
}
export function koalaInstallationList(db: PrismaClient, s: Scope) {
  return runAsSystem(
    "show the office administrator's queue or a member's own proposals",
    async () => {
      const [access] = await db.$queryRaw<
        { internal: boolean }[]
      >`SELECT koala_levels_internal_member(${s.spaceId},${s.userId}) AS internal`;
      if (!access?.internal) return [];
      const manager = Boolean(await managedOrganizationId(db, s));
      const rows = await db.$queryRaw<
        Proposal[]
      >`SELECT id,kind,name,source,status,"createdAt" FROM koala_installation_proposals
      WHERE "spaceId"=${s.spaceId} AND (${manager} OR "userId"=${s.userId}) ORDER BY "createdAt" DESC`;
      return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    },
  );
}
export async function decideKoalaInstallation(
  tx: Prisma.TransactionClient,
  s: Scope,
  id: string,
  installed?: { id: string; kind: Request["kind"]; source: string },
) {
  const org = await lockedKoalaManager(tx, s);
  return koalaUseMetadata(tx, async () => {
    const [row] = await tx.$queryRaw<
      Proposal[]
    >`SELECT * FROM koala_installation_proposals WHERE id=${id} AND "spaceId"=${s.spaceId} AND status='pending' FOR UPDATE`;
    if (
      !row ||
      (installed &&
        (installed.kind !== row.kind || koalaInstallationSource(installed.source) !== row.source))
    )
      throw missing();
    const status = installed ? "installed" : "refused";
    await tx.$executeRaw`UPDATE koala_installation_proposals SET status=${status},"decidedBy"=${s.userId},"installId"=${installed?.id ?? null} WHERE id=${id}`;
    await tx.$executeRaw`INSERT INTO koala_levels_audit ("organizationId",actor,action,target) VALUES (${org},${s.userId},${"installation." + status},${id})`;
    return { ok: true as const };
  });
}
