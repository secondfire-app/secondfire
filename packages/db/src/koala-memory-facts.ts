import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaApprovalChannel } from "./koala-approvals.js";
import { recordKoalaApproval } from "./koala-approvals.js";
import { koalaFactSearchText, koalaIndexMemoryWords } from "./koala-memory-words.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";
import type { KoalaCitation } from "./koala-sources.js";
import { openKoalaCitation } from "./koala-sources.js";

/**
 * Koala fork, memoria fase 2 blocco C: facts with two dates and a life cycle.
 * The database enforces the life cycle for every caller (`koala_memory_fact_lifecycle`):
 * agents and outside content only propose; an authorized person confirms, corrects or revokes.
 * A correction is a new version; the old one is superseded, never deleted.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export const KOALA_FACT_STATUSES = [
  "proposed",
  "confirmed",
  "rejected",
  "active",
  "superseded",
  "revoked",
] as const;
export type KoalaFactStatus = (typeof KOALA_FACT_STATUSES)[number];
export type KoalaFactOrigin = "person" | "agent" | "external";
export type KoalaMemoryRef = {
  kind: "source" | "version" | "passage" | "fact" | "derivation" | "episode";
  id: string;
};

export type KoalaFactInput = {
  /** Null for a space-level fact, outside any practice. */
  practiceId: string | null;
  subject: string;
  statement: string;
  value?: string | null;
  validFrom?: Date | null;
  validTo?: Date | null;
  origin: KoalaFactOrigin;
  botId?: string | null;
  /** Passages the fact rests on: each must be readable here, in the same practice. */
  citations?: readonly string[];
  /** Other memory the fact is made from, for revocation. */
  derivesFrom?: readonly KoalaMemoryRef[];
  /** The fact this one would change: the new row is its next version. */
  supersedesId?: string;
  memoryDocumentId?: string | null;
};

export type KoalaFactView = {
  id: string;
  lineageId: string;
  version: number;
  practiceId: string | null;
  clientId: string | null;
  botId: string | null;
  userId: string | null;
  subject: string;
  statement: string;
  value: string | null;
  validFrom: Date | null;
  validTo: Date | null;
  learnedAt: Date;
  origin: KoalaFactOrigin;
  status: KoalaFactStatus;
  confirmedAt: Date | null;
  activatedAt: Date | null;
  supersededAt: Date | null;
  supersededById: string | null;
  openConflictId: string | null;
  citations: KoalaCitation[];
};

type FactRow = Omit<KoalaFactView, "citations" | "openConflictId"> & {
  spaceId: string;
  openConflictId: string | null;
};

const SUBJECT = /^[a-z0-9][a-z0-9._-]{0,199}$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
/** Values compare by meaning, not by spacing or case: «24 mesi» equals «24  Mesi». */
export const koalaFactValueKey = (value: string) =>
  digest(value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase());

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|koala memory|koala practice|23514|42501/i.test(message))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso", true);
  throw error;
}
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof KoalaPracticeError) throw error;
    return refused(error);
  }
}

const FACT_SELECT = Sql.sql`SELECT f.id, f."spaceId", f."lineageId", f.version, f."practiceId", f."clientId",
    f."botId", f."userId", f.subject, f.statement, f.value, f."validFrom", f."validTo", f."learnedAt",
    f.origin, f.status, f."confirmedAt", f."activatedAt", f."supersededAt", f."supersededById",
    (SELECT c.id FROM koala_memory_conflict_facts cf JOIN koala_memory_conflicts c ON c.id = cf."conflictId"
      WHERE cf."factId" = f.id AND c.status = 'open' LIMIT 1) AS "openConflictId"
  FROM koala_memory_facts f`;

async function openFacts(db: Tx, scope: KoalaPracticeScope, rows: FactRow[]) {
  if (!rows.length) return [];
  const links = await db.$queryRaw<{ childId: string; parentId: string }[]>`
    SELECT "childId", "parentId" FROM koala_memory_links
    WHERE "childKind" = 'fact' AND "parentKind" = 'passage' AND role = 'cites'
      AND "childId" IN (${Sql.join(rows.map((row) => row.id))})
    ORDER BY "createdAt", id`;
  const citations = new Map<string, KoalaCitation | null>();
  for (const { parentId } of links)
    if (!citations.has(parentId))
      citations.set(parentId, await openKoalaCitation(db, scope, parentId));
  return Promise.all(
    rows.map(async ({ spaceId, ...row }) => {
      const fields = koalaText(db, "koala_memory_facts", row.id, spaceId);
      return {
        ...row,
        statement: await fields.open("statement", row.statement),
        value: await fields.open("value", row.value),
        citations: links
          .filter((link) => link.childId === row.id)
          .map((link) => citations.get(link.parentId))
          .filter((citation): citation is KoalaCitation => Boolean(citation)),
      } satisfies KoalaFactView;
    }),
  );
}

async function readFact(db: Tx, scope: KoalaPracticeScope, factId: string) {
  const [row] = await db.$queryRaw<FactRow[]>`${FACT_SELECT}
    WHERE f.id = ${factId} AND f."spaceId" = ${scope.spaceId}`;
  if (!row) throw new KoalaPracticeError("NOT_FOUND", "Fatto non trovato");
  return row;
}

export async function getKoalaFact(db: Tx, scope: KoalaPracticeScope, factId: string) {
  return (await openFacts(db, scope, [await readFact(db, scope, factId)]))[0]!;
}

const practiceFilter = (practiceId: string | null) =>
  practiceId === null ? Sql.sql`f."practiceId" IS NULL` : Sql.sql`f."practiceId" = ${practiceId}`;

async function link(
  tx: Tx,
  scope: KoalaPracticeScope,
  practiceId: string | null,
  parent: KoalaMemoryRef,
  child: { kind: "fact" | "derivation" | "episode"; id: string },
  role: "cites" | "derives",
) {
  await tx.$executeRaw`INSERT INTO koala_memory_links
      (id, "spaceId", "practiceId", "parentKind", "parentId", "childKind", "childId", role)
    VALUES (${randomUUID()}, ${scope.spaceId}, ${practiceId}, ${parent.kind}, ${parent.id},
      ${child.kind}, ${child.id}, ${role})
    ON CONFLICT DO NOTHING`;
}

/** Each cited passage must be readable here and belong to the same practice. */
async function checkCitations(
  tx: Tx,
  scope: KoalaPracticeScope,
  practiceId: string | null,
  citations: readonly string[],
) {
  for (const passageId of citations) {
    const citation = await openKoalaCitation(tx, scope, passageId);
    if (!citation || citation.practiceId !== practiceId)
      throw new KoalaPracticeError("BAD_REQUEST", "Citazione non valida");
  }
}

export async function linkKoalaMemory(
  tx: Tx,
  scope: KoalaPracticeScope,
  practiceId: string | null,
  child: { kind: "fact" | "derivation" | "episode"; id: string },
  input: { citations?: readonly string[]; derivesFrom?: readonly KoalaMemoryRef[] },
) {
  await checkCitations(tx, scope, practiceId, input.citations ?? []);
  for (const passageId of input.citations ?? [])
    await link(tx, scope, practiceId, { kind: "passage", id: passageId }, child, "cites");
  for (const parent of input.derivesFrom ?? [])
    await link(tx, scope, practiceId, parent, child, "derives");
}

/**
 * Two valid facts on the same subject that say different things for overlapping periods are
 * both kept and marked as one open conflict for a person to review. A newer source never wins
 * on its own.
 */
async function markConflicts(tx: Tx, scope: KoalaPracticeScope, factId: string) {
  const others = await tx.$queryRaw<{ id: string; practiceId: string | null; subject: string }[]>`
    SELECT o.id, o."practiceId", o.subject FROM koala_memory_facts f JOIN koala_memory_facts o
      ON o."spaceId" = f."spaceId" AND o."practiceId" IS NOT DISTINCT FROM f."practiceId"
        AND o.subject = f.subject AND o.id <> f.id
    WHERE f.id = ${factId} AND o.status IN ('proposed', 'confirmed', 'active')
      AND o."valueSha256" IS DISTINCT FROM f."valueSha256"
      AND (o."validFrom" IS NULL OR f."validTo" IS NULL OR o."validFrom" < f."validTo")
      AND (f."validFrom" IS NULL OR o."validTo" IS NULL OR f."validFrom" < o."validTo")`;
  if (!others.length) return null;
  const { practiceId, subject } = others[0]!;
  await tx.$executeRaw`INSERT INTO koala_memory_conflicts (id, "spaceId", "practiceId", subject)
    VALUES (${randomUUID()}, ${scope.spaceId}, ${practiceId}, ${subject})
    ON CONFLICT ("spaceId", COALESCE("practiceId", ''), subject) WHERE status = 'open' DO NOTHING`;
  const [conflict] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM koala_memory_conflicts
    WHERE "spaceId" = ${scope.spaceId} AND "practiceId" IS NOT DISTINCT FROM ${practiceId}
      AND subject = ${subject} AND status = 'open'`;
  for (const id of [factId, ...others.map((other) => other.id)])
    await tx.$executeRaw`INSERT INTO koala_memory_conflict_facts ("conflictId", "factId", "spaceId", "practiceId")
      VALUES (${conflict!.id}, ${id}, ${scope.spaceId}, ${practiceId}) ON CONFLICT DO NOTHING`;
  return conflict!.id;
}

async function insertFact(
  tx: Tx,
  scope: KoalaPracticeScope,
  input: KoalaFactInput,
  status: "proposed",
): Promise<string> {
  if (!SUBJECT.test(input.subject))
    throw new KoalaPracticeError("BAD_REQUEST", "Argomento del fatto non valido");
  const statement = input.statement.replace(/\s+/g, " ").trim();
  if (!statement || statement.length > 2_000)
    throw new KoalaPracticeError("BAD_REQUEST", "Il fatto deve avere da 1 a 2000 caratteri");
  let lineageId: string | null = null;
  let version = 1;
  if (input.supersedesId) {
    const previous = await readFact(tx, scope, input.supersedesId);
    if (previous.practiceId !== input.practiceId || previous.subject !== input.subject)
      throw new KoalaPracticeError("BAD_REQUEST", "La versione nuova cambia pratica o argomento");
    lineageId = previous.lineageId;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala_fact:${lineageId}`}))`;
    const [next] = await tx.$queryRaw<{ next: number }[]>`
      SELECT max(version)::int + 1 AS next FROM koala_memory_facts WHERE "lineageId" = ${lineageId}`;
    version = next?.next ?? 2;
  }
  const id = randomUUID();
  const fields = koalaText(tx, "koala_memory_facts", id, scope.spaceId);
  const value = input.value?.trim() || null;
  await tx.$executeRaw`INSERT INTO koala_memory_facts
      (id, "spaceId", "practiceId", "botId", "userId", "memoryDocumentId", "lineageId", version,
       "supersedesId", subject, statement, value, "valueSha256", "validFrom", "validTo", origin, status)
    VALUES (${id}, ${scope.spaceId}, ${input.practiceId},
      ${input.botId ?? null}, ${scope.userId}, ${input.memoryDocumentId ?? null}, ${lineageId ?? id}, ${version},
      ${input.supersedesId ?? null}, ${input.subject}, ${await fields.seal("statement", statement)},
      ${value === null ? null : await fields.seal("value", value)}, ${value === null ? null : koalaFactValueKey(value)},
      ${input.validFrom ?? null}, ${input.validTo ?? null}, ${input.origin}, ${status})`;
  await koalaIndexMemoryWords(tx, scope.spaceId, input.practiceId, [
    { kind: "fact", id, text: koalaFactSearchText({ subject: input.subject, statement, value }) },
  ]);
  // The practice's client is written by the database from the practice itself.
  await linkKoalaMemory(tx, scope, input.practiceId, { kind: "fact", id }, input);
  return id;
}

/** A fact an agent, outside content or a person puts forward. It waits for a person. */
export function proposeKoalaFact(
  db: Db,
  scope: KoalaPracticeScope,
  input: KoalaFactInput,
): Promise<{ fact: KoalaFactView; conflictId: string | null }> {
  return db.$transaction((tx) =>
    guarded(async () => {
      const id = await insertFact(tx, scope, input, "proposed");
      const conflictId = await markConflicts(tx, scope, id);
      return { fact: await getKoalaFact(tx, scope, id), conflictId };
    }),
  );
}

/**
 * Koala fork, memoria fase 5 blocco E: a fact confirmed in a practice is an important outcome.
 * Before it is confirmed the person who confirms it approves that version by name; the database
 * refuses the confirmation without it.
 */
async function approveFactVersion(
  tx: Tx,
  scope: KoalaPracticeScope,
  fact: { id: string; practiceId: string | null },
  channel: KoalaApprovalChannel,
) {
  const [row] = await tx.$queryRaw<
    { version: string }[]
  >`SELECT koala_fact_version(${fact.id}) AS version`;
  await recordKoalaApproval(tx, {
    spaceId: scope.spaceId,
    subjectKind: "practice_fact",
    subjectId: fact.id,
    subjectVersion: row!.version,
    practiceId: fact.practiceId,
    decision: "approved",
    channel,
  });
}

async function activate(tx: Tx, scope: KoalaPracticeScope, fact: FactRow) {
  const [current] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM koala_memory_facts
    WHERE "lineageId" = ${fact.lineageId} AND status = 'active' AND id <> ${fact.id}`;
  if (current)
    await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'superseded', "supersededById" = ${fact.id}
      WHERE id = ${current.id}`;
  await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'active' WHERE id = ${fact.id}`;
}

/**
 * An authorized person confirms a proposal. Outside a conflict it becomes the active version
 * of its lineage at once; inside one it stays confirmed until the conflict is resolved.
 */
export function confirmKoalaFact(
  db: Db,
  scope: KoalaPracticeScope,
  factId: string,
  channel: KoalaApprovalChannel = "app",
): Promise<KoalaFactView> {
  return db.$transaction((tx) =>
    guarded(async () => {
      const fact = await readFact(tx, scope, factId);
      if (fact.status !== "proposed")
        throw new KoalaPracticeError("BAD_REQUEST", "Il fatto non è in attesa di conferma");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala_fact:${fact.lineageId}`}))`;
      await approveFactVersion(tx, scope, fact, channel);
      await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'confirmed' WHERE id = ${factId}`;
      if (!fact.openConflictId) await activate(tx, scope, fact);
      return getKoalaFact(tx, scope, factId);
    }),
  );
}

export function rejectKoalaFact(
  db: Db,
  scope: KoalaPracticeScope,
  factId: string,
): Promise<KoalaFactView> {
  return db.$transaction((tx) =>
    guarded(async () => {
      const fact = await readFact(tx, scope, factId);
      if (fact.status !== "proposed" && fact.status !== "confirmed")
        throw new KoalaPracticeError("BAD_REQUEST", "Il fatto non è in attesa di conferma");
      await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'rejected' WHERE id = ${factId}`;
      return getKoalaFact(tx, scope, factId);
    }),
  );
}

/**
 * A person corrects a fact: a new version of its lineage becomes active, the old one is
 * superseded. An open conflict on the same subject is resolved by the correction: its other
 * proposals are rejected and its other active facts superseded, with the correction as reason.
 */
export function correctKoalaFact(
  db: Db,
  scope: KoalaPracticeScope,
  input: Omit<KoalaFactInput, "origin" | "practiceId" | "subject" | "supersedesId"> & {
    factId: string;
    channel?: KoalaApprovalChannel;
  },
): Promise<{ fact: KoalaFactView; resolvedConflictId: string | null }> {
  return db.$transaction((tx) =>
    guarded(async () => {
      const target = await readFact(tx, scope, input.factId);
      if (target.status === "rejected" || target.status === "revoked")
        throw new KoalaPracticeError("BAD_REQUEST", "Questo fatto non si può più correggere");
      const id = await insertFact(
        tx,
        scope,
        {
          ...input,
          practiceId: target.practiceId,
          subject: target.subject,
          origin: "person",
          supersedesId: target.id,
        },
        "proposed",
      );
      const correction = await readFact(tx, scope, id);
      const [conflict] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM koala_memory_conflicts
        WHERE "spaceId" = ${scope.spaceId} AND "practiceId" IS NOT DISTINCT FROM ${target.practiceId}
          AND subject = ${target.subject} AND status = 'open'`;
      if (conflict) {
        const members = await tx.$queryRaw<{ id: string; status: KoalaFactStatus }[]>`
          SELECT f.id, f.status FROM koala_memory_conflict_facts cf JOIN koala_memory_facts f ON f.id = cf."factId"
          WHERE cf."conflictId" = ${conflict.id} AND f.id <> ${id}`;
        for (const member of members) {
          if (member.status === "proposed" || member.status === "confirmed")
            await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'rejected' WHERE id = ${member.id}`;
          else if (member.status === "active")
            await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'superseded', "supersededById" = ${id}
              WHERE id = ${member.id}`;
        }
        await tx.$executeRaw`INSERT INTO koala_memory_conflict_facts ("conflictId", "factId", "spaceId", "practiceId")
          VALUES (${conflict.id}, ${id}, ${scope.spaceId}, ${target.practiceId}) ON CONFLICT DO NOTHING`;
        await tx.$executeRaw`UPDATE koala_memory_conflicts SET status = 'resolved', "resolvedAt" = CURRENT_TIMESTAMP,
            "resolvedByUserId" = ${scope.userId}, "resolvedByFactId" = ${id}
          WHERE id = ${conflict.id}`;
      }
      await approveFactVersion(tx, scope, correction, input.channel ?? "app");
      await tx.$executeRaw`UPDATE koala_memory_facts SET status = 'confirmed' WHERE id = ${id}`;
      await activate(tx, scope, { ...correction, openConflictId: null });
      return { fact: await getKoalaFact(tx, scope, id), resolvedConflictId: conflict?.id ?? null };
    }),
  );
}

/** «Qual è il valore di oggi?»: the active facts true in the world at `at` (default now). */
export async function koalaCurrentFacts(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string | null; subject?: string; at?: Date },
): Promise<KoalaFactView[]> {
  const at = input.at ?? new Date();
  const rows = await db.$queryRaw<FactRow[]>`${FACT_SELECT}
    WHERE f."spaceId" = ${scope.spaceId} AND ${practiceFilter(input.practiceId)}
      ${input.subject ? Sql.sql`AND f.subject = ${input.subject}` : Sql.empty}
      AND f.status = 'active'
      AND (f."validFrom" IS NULL OR f."validFrom" <= ${at}) AND (f."validTo" IS NULL OR f."validTo" > ${at})
    ORDER BY f.subject, f."activatedAt"`;
  return openFacts(db, scope, rows);
}

/**
 * «Cosa sapevamo il <data>?»: the facts in force for Koala at `knownAt`, superseded ones
 * included. With `validAt`, only those that were then believed true at that moment of the world.
 * Revoked facts never come back.
 */
export async function koalaFactsKnownAt(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string | null; knownAt: Date; validAt?: Date; subject?: string },
): Promise<KoalaFactView[]> {
  const rows = await db.$queryRaw<FactRow[]>`${FACT_SELECT}
    WHERE f."spaceId" = ${scope.spaceId} AND ${practiceFilter(input.practiceId)}
      ${input.subject ? Sql.sql`AND f.subject = ${input.subject}` : Sql.empty}
      AND f.status IN ('active', 'superseded')
      AND f."activatedAt" <= ${input.knownAt}
      AND (f."supersededAt" IS NULL OR f."supersededAt" > ${input.knownAt})
      ${
        input.validAt
          ? Sql.sql`AND (f."validFrom" IS NULL OR f."validFrom" <= ${input.validAt})
              AND (f."validTo" IS NULL OR f."validTo" > ${input.validAt})`
          : Sql.empty
      }
    ORDER BY f.subject, f."activatedAt"`;
  return openFacts(db, scope, rows);
}

/** Facts of a practice that meet `where` (on `f`), for the search chain of memoria fase 3. */
export async function koalaPracticeFactsWhere(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  where: Sql.Sql,
  limit = 200,
): Promise<KoalaFactView[]> {
  const rows = await db.$queryRaw<FactRow[]>`${FACT_SELECT}
    WHERE f."spaceId" = ${scope.spaceId} AND f."practiceId" = ${practiceId} AND ${where}
    ORDER BY f.subject, f.version LIMIT ${limit}`;
  return openFacts(db, scope, rows);
}

/** Every fact this context sees in a practice (or at space level), newest first. */
export async function listKoalaFacts(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string | null; statuses?: readonly KoalaFactStatus[] },
): Promise<KoalaFactView[]> {
  const rows = await db.$queryRaw<FactRow[]>`${FACT_SELECT}
    WHERE f."spaceId" = ${scope.spaceId} AND ${practiceFilter(input.practiceId)}
      ${input.statuses?.length ? Sql.sql`AND f.status IN (${Sql.join([...input.statuses])})` : Sql.empty}
    ORDER BY f."createdAt" DESC, f.id DESC LIMIT 1000`;
  return openFacts(db, scope, rows);
}

export type KoalaConflictView = {
  id: string;
  practiceId: string | null;
  subject: string;
  status: "open" | "resolved";
  openedAt: Date;
  resolvedAt: Date | null;
  resolvedByFactId: string | null;
  factIds: string[];
};

export async function listKoalaConflicts(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string | null; includeResolved?: boolean },
): Promise<KoalaConflictView[]> {
  return db.$queryRaw<KoalaConflictView[]>`
    SELECT c.id, c."practiceId", c.subject, c.status, c."openedAt", c."resolvedAt", c."resolvedByFactId",
      COALESCE(array_agg(cf."factId" ORDER BY cf."factId") FILTER (WHERE cf."factId" IS NOT NULL), '{}') AS "factIds"
    FROM koala_memory_conflicts c LEFT JOIN koala_memory_conflict_facts cf ON cf."conflictId" = c.id
    WHERE c."spaceId" = ${scope.spaceId} AND c."practiceId" IS NOT DISTINCT FROM ${input.practiceId}
      ${input.includeResolved ? Sql.empty : Sql.sql`AND c.status = 'open'`}
    GROUP BY c.id ORDER BY c."openedAt" DESC`;
}
