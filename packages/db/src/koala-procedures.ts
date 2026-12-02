import type { PrismaClient } from "./database/client.js";
import { Prisma } from "./database/client.js";
import type { KoalaApprovalChannel } from "./koala-approvals.js";
import { isKoalaApprovalChannel } from "./koala-approvals.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";
import { koalaOriginalSharingActive } from "./spaces/organization-items.js";

/**
 * Koala fork, memoria fase 5 blocco B: procedures (agent skills) with versions. The database
 * records every change as a version; the active one is what the owner or a company
 * administrator approved by name, or one that existed before versions (approved at
 * installation). Agents, routines, outside content and people without the role only propose;
 * a proposal waits for the owner or an administrator. An earlier version can be made active
 * again, and the history says who changed what.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$transaction">;

export type KoalaProcedureVersionView = {
  id: string;
  skillId: string | null;
  /** Set for a procedure shared with the whole organization: then no space owns it. */
  organizationId: string | null;
  lineageId: string;
  version: number;
  name: string;
  description: string;
  content: string;
  files: Record<string, string> | null;
  contentSha256: string;
  change: "baseline" | "create" | "update" | "restore" | "delete";
  status: "proposed" | "active" | "superseded" | "rejected" | "retired";
  origin: "person" | "agent" | "system";
  byUserId: string | null;
  byBotId: string | null;
  runId: string | null;
  basedOnId: string | null;
  approvalId: string | null;
  approverName: string | null;
  approvalChannel: KoalaApprovalChannel | null;
  decidedByUserId: string | null;
  decidedAt: Date | null;
  /** A procedure that existed before versions: approved «all'installazione». */
  approvedAtInstallation: boolean;
  createdAt: Date;
};

/**
 * Koala fork, chiusura del giro 12 (02/12/2026): the versions a space answers for. Those of its
 * own procedures, and those of the procedures shared with its whole organization (no space owns
 * them). Row-level security still decides which of them the person sees.
 */
export function koalaProcedureOwnedBy(scope: Pick<KoalaPracticeScope, "spaceId">): Prisma.Sql {
  if (!koalaOriginalSharingActive()) return Prisma.sql`v."spaceId" = ${scope.spaceId}`;
  return Prisma.sql`(v."spaceId" = ${scope.spaceId}
    OR v."organizationId" = koala_procedure_space_organization(${scope.spaceId}))`;
}

/** What a person or an agent is told when the change waits for the owner or an administrator. */
export const KOALA_PROCEDURE_PROPOSED_MESSAGE =
  "Modifica proposta: diventa attiva quando la approva il titolare o un amministratore responsabile della procedura.";

/** The refusal the database gives a change nobody with the role approved. */
export function isKoalaProcedureApprovalError(error: unknown): boolean {
  return /koala procedures: a change needs the approval/.test(
    error instanceof Error ? error.message : String(error),
  );
}

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  for (const reason of [
    "La proposta precede la cronologia degli allegati. Presenta una nuova versione.",
    "La procedura è cambiata. Controlla testo e allegati e ripresenta la proposta.",
    "Per questa versione storica gli allegati non sono documentati.",
  ]) {
    if (message.includes(reason)) throw new KoalaPracticeError("BAD_REQUEST", reason);
  }
  if (/koala procedures|koala approvals|42501/.test(String((error as Error)?.message)))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  throw error;
}

/** A change that waits: recorded as a proposed version, the procedure itself untouched. */
export async function proposeKoalaProcedure(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaPracticeScope,
  input: {
    skillId?: string | null;
    ownerUserId?: string | null;
    name: string;
    description: string;
    content: string;
    files?: Record<string, string>;
    change: "create" | "update" | "delete";
    botId?: string | null;
    runId?: string | null;
    /** A new procedure shared with the whole organization of the space (chiusura giro 12). */
    organization?: boolean;
  },
): Promise<string> {
  try {
    const [row] = await db.$queryRaw<Array<{ id: string }>>`
      SELECT koala_procedure_propose(${scope.spaceId}, ${input.skillId ?? null}, ${input.ownerUserId ?? null},
        ${input.name}, ${input.description}, ${input.content}, ${input.change},
        ${input.botId ?? null}, ${input.runId ?? null}, ${input.organization ?? false},
        ${input.files === undefined ? null : JSON.stringify(input.files)}::jsonb) AS id`;
    return row!.id;
  } catch (error) {
    return refused(error);
  }
}

/**
 * The owner or an administrator approves or rejects a proposal, by name, from a channel. Runs
 * as the person of the request around it: the database checks the role.
 */
export function decideKoalaProcedure(
  db: Db,
  versionId: string,
  approve: boolean,
  channel: KoalaApprovalChannel = "app",
): Promise<"active" | "rejected" | "retired" | KoalaProcedureVersionView["status"]> {
  if (!isKoalaApprovalChannel(channel))
    throw new KoalaPracticeError("BAD_REQUEST", "Canale non valido");
  return db.$transaction(async (tx) => {
    try {
      const [row] = await tx.$queryRaw<Array<{ status: KoalaProcedureVersionView["status"] }>>`
        SELECT koala_procedure_decide(${versionId}, ${approve}, ${channel}) AS status`;
      return row!.status;
    } catch (error) {
      return refused(error);
    }
  });
}

/** Makes an earlier version active again: a new version with its text, approved by name. */
export function restoreKoalaProcedureVersion(
  db: Db,
  versionId: string,
  channel: KoalaApprovalChannel = "app",
): Promise<string> {
  if (!isKoalaApprovalChannel(channel))
    throw new KoalaPracticeError("BAD_REQUEST", "Canale non valido");
  return db.$transaction(async (tx) => {
    try {
      const [row] = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT koala_procedure_restore(${versionId}, ${channel}) AS status`;
      return row!.status;
    } catch (error) {
      return refused(error);
    }
  });
}

/** Who changed what: every version of one procedure, newest first, with the approval's name. */
export function listKoalaProcedureVersions(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaPracticeScope,
  lineageId: string,
): Promise<KoalaProcedureVersionView[]> {
  return db.$queryRaw<KoalaProcedureVersionView[]>`
    SELECT v.id, v."skillId", v."organizationId", v."lineageId", v.version, v.name, v.description, v.content,
      v.files, v."contentSha256", v.change, v.status, v.origin, v."byUserId", v."byBotId", v."runId",
      v."basedOnId", v."approvalId", a."approverName", a.channel AS "approvalChannel",
      v."decidedByUserId", v."decidedAt", v."approvedAtInstallation", v."createdAt"
    FROM koala_procedure_versions v
    LEFT JOIN koala_approvals a ON a.id = v."approvalId"
    WHERE ${koalaProcedureOwnedBy(scope)} AND v."lineageId" = ${lineageId}
    ORDER BY v.version DESC`;
}

/** The proposals of a space that wait for the owner or an administrator. */
export function listKoalaProcedureProposals(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaPracticeScope,
): Promise<KoalaProcedureVersionView[]> {
  return db.$queryRaw<KoalaProcedureVersionView[]>`
    SELECT v.id, v."skillId", v."organizationId", v."lineageId", v.version, v.name, v.description, v.content,
      v.files, v."contentSha256", v.change, v.status, v.origin, v."byUserId", v."byBotId", v."runId",
      v."basedOnId", v."approvalId", NULL::text AS "approverName", NULL::text AS "approvalChannel",
      v."decidedByUserId", v."decidedAt", v."approvedAtInstallation", v."createdAt"
    FROM koala_procedure_versions v
    WHERE ${koalaProcedureOwnedBy(scope)} AND v.status = 'proposed'
    ORDER BY v."createdAt", v.id`;
}
