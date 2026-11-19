import { randomUUID } from "node:crypto";
import type { MessageBlock } from "@rakazo/contracts";
import {
  approvalCardExpires,
  isApprovalAskBlock,
  UNATTENDED_APPROVAL_EXPIRE_AFTER_MS,
} from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { currentDbContext, runAsSystem } from "./database/row-security.js";
import { recordKoalaEpisodeIn } from "./koala-memory-episodes.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, memoria fase 5 blocco A: named approvals. Every approval names who approved what,
 * when, from which channel and which version of the object; the database writes the name, the
 * time and, for an action, the version (the exact request). A waiting run carries a pending id
 * that any channel can answer, and it resumes from the point it paused at. An approval is good
 * for that one action only: it is used once when the action starts, or revoked before.
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Db = Tx & Pick<PrismaClient, "$transaction">;

export const KOALA_APPROVAL_CHANNELS = [
  "chat",
  "app",
  "email",
  "whatsapp",
  "telegram",
  "slack",
  "sms",
  "voice",
] as const;
export type KoalaApprovalChannel = (typeof KOALA_APPROVAL_CHANNELS)[number];
export type KoalaApprovalSubject =
  | "action"
  | "procedure_version"
  | "lesson"
  | "practice_fact"
  | "client_document";

export type KoalaApprovalView = {
  id: string;
  subjectKind: KoalaApprovalSubject;
  subjectId: string;
  subjectVersion: string;
  practiceId: string | null;
  pendingId: string | null;
  runId: string | null;
  decision: "approved" | "denied";
  approverUserId: string | null;
  approverName: string;
  channel: KoalaApprovalChannel;
  decidedAt: Date;
  state: "valid" | "used" | "revoked";
  usedAt: Date | null;
  revokedAt: Date | null;
};

export type KoalaPendingApproval = {
  id: string;
  spaceId: string;
  runId: string;
  effectId: string;
  threadId: string;
  messageId: string;
  askedUserId: string | null;
  kind: string;
  status: "waiting" | "answered" | "expired" | "revoked";
  expired: boolean;
};

export function isKoalaApprovalChannel(value: unknown): value is KoalaApprovalChannel {
  return (
    typeof value === "string" && (KOALA_APPROVAL_CHANNELS as readonly string[]).includes(value)
  );
}

/** A named decision needs a person asking in person; system fixtures and jobs cannot give one. */
export function koalaPersonContext(): KoalaPracticeScope | undefined {
  const context = currentDbContext();
  return context?.kind === "tenant" && context.workPractices === undefined
    ? { spaceId: context.spaceId, userId: context.userId }
    : undefined;
}

/**
 * Opens the pending id of every approval card a run pauses on, in the transaction that pauses
 * it. A card an unattended run posts ends after the same time as the card itself.
 */
export async function koalaOpenPendingApprovals(
  tx: Tx,
  input: { runId: string; messageId: string; blocks: readonly MessageBlock[] },
): Promise<Map<string, string>> {
  const effects = input.blocks
    .filter((block) => block.kind === "ask" && isApprovalAskBlock(block))
    .map((block) => (block as { approvalEffectId?: string }).approvalEffectId)
    .filter((id): id is string => Boolean(id));
  if (!effects.length) return new Map();
  const [run] = await tx.$queryRaw<Array<{ trigger: string }>>`
    SELECT trigger FROM runs WHERE id = ${input.runId}`;
  const expiresMs =
    run && approvalCardExpires(run.trigger) ? UNATTENDED_APPROVAL_EXPIRE_AFTER_MS : null;
  const ids = new Map<string, string>();
  for (const effectId of effects) {
    const [row] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT koala_pending_approval_open(${effectId}, ${input.messageId}, ${expiresMs}::bigint) AS id`;
    if (row?.id) ids.set(effectId, row.id);
  }
  return ids;
}

/** The blocks of a card with each approval's pending id, so a channel can carry it out. */
export function withKoalaPendingIds(
  blocks: readonly MessageBlock[],
  ids: ReadonlyMap<string, string>,
): MessageBlock[] {
  return blocks.map((block) =>
    block.kind === "ask" && block.approvalEffectId && ids.has(block.approvalEffectId)
      ? { ...block, koalaPendingId: ids.get(block.approvalEffectId) }
      : block,
  );
}

/** True when the action's pending id no longer waits: answered, revoked, or past its time. */
export async function koalaPendingApprovalClosed(tx: Tx, effectId: string): Promise<boolean> {
  const [row] = await tx.$queryRaw<Array<{ closed: boolean }>>`
    SELECT (status <> 'waiting' OR COALESCE("expiresAt" <= CURRENT_TIMESTAMP, false)) AS closed
    FROM koala_pending_approvals WHERE "effectId" = ${effectId}`;
  return row?.closed ?? false;
}

export async function koalaExpirePendingApproval(tx: Tx, effectId: string): Promise<void> {
  await tx.$queryRaw`SELECT koala_pending_approval_expire(${effectId}) AS ended`;
}

const APPROVAL_COLUMNS = (alias: string) =>
  `${alias}.id, ${alias}."subjectKind", ${alias}."subjectId", ${alias}."subjectVersion", ${alias}."practiceId",
   ${alias}."pendingId", ${alias}."runId", ${alias}.decision, ${alias}."approverUserId", ${alias}."approverName",
   ${alias}.channel, ${alias}."decidedAt", ${alias}.state, ${alias}."usedAt", ${alias}."revokedAt"`;

/**
 * A named decision on one version of an object. The database fills in the name, the time and,
 * for an action, the version; a second decision on the same version is refused.
 */
export async function recordKoalaApproval(
  tx: Tx,
  input: {
    spaceId: string;
    subjectKind: KoalaApprovalSubject;
    subjectId: string;
    subjectVersion: string;
    practiceId?: string | null;
    decision: "approved" | "denied";
    channel: KoalaApprovalChannel;
  },
): Promise<KoalaApprovalView> {
  if (!isKoalaApprovalChannel(input.channel))
    throw new KoalaPracticeError("BAD_REQUEST", "Canale non valido");
  const rows = await tx.$queryRaw<KoalaApprovalView[]>`
    INSERT INTO koala_approvals AS a (id, "spaceId", "subjectKind", "subjectId", "subjectVersion",
        "practiceId", decision, "approverName", channel)
      VALUES (${randomUUID()}, ${input.spaceId}, ${input.subjectKind}, ${input.subjectId},
        ${input.subjectVersion}, ${input.practiceId ?? null}, ${input.decision}, '-', ${input.channel})
      RETURNING a.id, a."subjectKind", a."subjectId", a."subjectVersion", a."practiceId", a."pendingId",
        a."runId", a.decision, a."approverUserId", a."approverName", a.channel, a."decidedAt", a.state,
        a."usedAt", a."revokedAt"`;
  return rows[0]!;
}

const ACTION_DECISION = { approved: "approvato", denied: "negato" } as const;

/**
 * The named decision on an action a person answered, with an episode in every practice the run
 * works for that this person can write in. Nothing of the request or of the chat is copied.
 */
export async function recordKoalaActionApproval(
  tx: Tx,
  input: {
    spaceId: string;
    runId: string;
    botId: string;
    effectId: string;
    kind: string;
    decision: "approved" | "denied";
    channel: KoalaApprovalChannel;
  },
): Promise<KoalaApprovalView | undefined> {
  const scope = koalaPersonContext();
  if (!scope || scope.spaceId !== input.spaceId) return undefined;
  const approval = await recordKoalaApproval(tx, {
    spaceId: input.spaceId,
    subjectKind: "action",
    subjectId: input.effectId,
    subjectVersion: "-",
    decision: input.decision,
    channel: input.channel,
  });
  const practices = await tx.$queryRaw<Array<{ practiceId: string }>>`
    SELECT p AS "practiceId" FROM koala_run_practices(${input.runId}) p
    WHERE p IN (SELECT koala_visible_practices()) AND koala_memory_can_contribute(${input.spaceId}, p)
    ORDER BY 1`;
  const kind = /^[A-Za-z0-9_.:-]{1,128}$/.test(input.kind) ? input.kind : "azione";
  for (const { practiceId } of practices) {
    await recordKoalaEpisodeIn(tx, scope, {
      practiceId,
      kind: "decision",
      origin: "person",
      botId: input.botId,
      runId: input.runId,
      externalEffectId: input.effectId,
      occurredAt: approval.decidedAt,
      title: `${input.decision === "approved" ? "Approvazione" : "Rifiuto"}: ${kind}`,
      summary: `${approval.approverName} ha ${ACTION_DECISION[input.decision]} l'azione ${kind} il ${approval.decidedAt.toISOString()} dal canale ${approval.channel}; versione ${approval.subjectVersion.slice(0, 12)}.`,
    });
  }
  return approval;
}

/** Revokes an approval not used yet. A revoked action is denied: resuming never runs it. */
export function revokeKoalaApproval(
  db: Db,
  scope: KoalaPracticeScope,
  approvalId: string,
  reason = "",
): Promise<"revoked" | "used" | "valid"> {
  return db.$transaction(async (tx) => {
    try {
      const [row] = await tx.$queryRaw<Array<{ state: "revoked" | "used" | "valid" }>>`
        SELECT koala_approval_revoke(${approvalId}, ${reason}) AS state`;
      return row!.state;
    } catch (error) {
      if (/koala approvals|42501/.test(String((error as Error)?.message)))
        throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
      throw error;
    }
  });
}

/** The named decisions this person may read: their own, their practices', all for a manager. */
export function listKoalaApprovals(
  db: Pick<PrismaClient, "$queryRawUnsafe">,
  scope: KoalaPracticeScope,
  filter: { subjectKind?: KoalaApprovalSubject; subjectId?: string; limit?: number } = {},
): Promise<KoalaApprovalView[]> {
  return db.$queryRawUnsafe<KoalaApprovalView[]>(
    `SELECT ${APPROVAL_COLUMNS("a")} FROM koala_approvals a
      WHERE a."spaceId" = $1 AND ($2::text IS NULL OR a."subjectKind" = $2)
        AND ($3::text IS NULL OR a."subjectId" = $3)
      ORDER BY a."decidedAt" DESC, a.id LIMIT $4`,
    scope.spaceId,
    filter.subjectKind ?? null,
    filter.subjectId ?? null,
    Math.min(Math.max(filter.limit ?? 100, 1), 500),
  );
}

/**
 * The run and card a pending id stands for, read narrowly as the system: a channel knows the
 * person who answers, not always the space. Whether that person may answer is checked after.
 */
export async function findKoalaPendingApproval(
  db: Pick<PrismaClient, "$queryRaw">,
  pendingId: string,
): Promise<KoalaPendingApproval | undefined> {
  if (!/^kp_[0-9a-f]{32}$/.test(pendingId)) return undefined;
  const rows = await runAsSystem(
    "koala approvals: resolve a pending id a channel answers",
    () => db.$queryRaw<KoalaPendingApproval[]>`
      SELECT id, "spaceId", "runId", "effectId", "threadId", "messageId", "askedUserId", kind, status,
        COALESCE("expiresAt" <= CURRENT_TIMESTAMP, false) AS expired
      FROM koala_pending_approvals WHERE id = ${pendingId}`,
  );
  return rows[0];
}
