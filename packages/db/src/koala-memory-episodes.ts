import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaMemoryRef } from "./koala-memory-facts.js";
import { linkKoalaMemory } from "./koala-memory-facts.js";
import { koalaEpisodeSearchText, koalaIndexMemoryWords } from "./koala-memory-words.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";
import type { KoalaCitation } from "./koala-sources.js";
import { openKoalaCitation } from "./koala-sources.js";

/**
 * Koala fork, memoria fase 2 blocco D: episodes. A decision, an action or its outcome, with the
 * sources it rests on. Built from the action log and the memory receipts as they are today:
 * only their metadata is read (kind, status, times, path), never request or result payloads.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export type KoalaEpisodeKind = "decision" | "action" | "outcome";
export type KoalaEpisodeView = {
  id: string;
  practiceId: string;
  clientId: string | null;
  botId: string | null;
  userId: string | null;
  runId: string | null;
  externalEffectId: string | null;
  receiptId: string | null;
  outcomeOfId: string | null;
  kind: KoalaEpisodeKind;
  title: string;
  summary: string;
  occurredAt: Date;
  learnedAt: Date;
  origin: "person" | "agent";
  citations: KoalaCitation[];
  from: KoalaMemoryRef[];
};
export type KoalaEpisodeInput = {
  practiceId: string;
  kind: KoalaEpisodeKind;
  title: string;
  summary: string;
  occurredAt?: Date;
  origin: "person" | "agent";
  botId?: string | null;
  runId?: string | null;
  outcomeOfId?: string | null;
  citations?: readonly string[];
  derivesFrom?: readonly KoalaMemoryRef[];
};

/** Short by construction: an episode is a record, not a transcript. */
export const KOALA_EPISODE_LIMITS = { title: 200, summary: 2_000 } as const;
const EFFECT_OUTCOMES: Record<string, string> = {
  completed: "completata",
  failed: "non riuscita",
  denied: "negata",
  rejected: "rifiutata",
};

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|koala memory|koala practice|23514|42501/i.test(message))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso", true);
  if (/unique constraint|23505/i.test(message))
    throw new KoalaPracticeError("BAD_REQUEST", "Episodio già registrato");
  throw error;
}

const clean = (value: string, max: number, label: string) => {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) throw new KoalaPracticeError("BAD_REQUEST", `${label} mancante`);
  return text.slice(0, max);
};

async function insertEpisode(
  tx: Tx,
  scope: KoalaPracticeScope,
  input: KoalaEpisodeInput & { externalEffectId?: string | null; receiptId?: string | null },
) {
  const id = randomUUID();
  const fields = koalaText(tx, "koala_memory_episodes", id, scope.spaceId);
  const title = clean(input.title, KOALA_EPISODE_LIMITS.title, "Titolo");
  const summary = clean(input.summary, KOALA_EPISODE_LIMITS.summary, "Descrizione");
  await tx.$executeRaw`INSERT INTO koala_memory_episodes
      (id, "spaceId", "practiceId", "botId", "userId", "runId", "externalEffectId", "receiptId",
       "outcomeOfId", kind, title, summary, "occurredAt", origin)
    VALUES (${id}, ${scope.spaceId}, ${input.practiceId}, ${input.botId ?? null}, ${scope.userId},
      ${input.runId ?? null}, ${input.externalEffectId ?? null}, ${input.receiptId ?? null},
      ${input.outcomeOfId ?? null}, ${input.kind},
      ${await fields.seal("title", title)}, ${await fields.seal("summary", summary)},
      ${input.occurredAt ?? new Date()}, ${input.origin})`;
  await koalaIndexMemoryWords(tx, scope.spaceId, input.practiceId, [
    { kind: "episode", id, text: koalaEpisodeSearchText({ title, summary }) },
  ]);
  await linkKoalaMemory(tx, scope, input.practiceId, { kind: "episode", id }, input);
  if (input.outcomeOfId)
    await linkKoalaMemory(
      tx,
      scope,
      input.practiceId,
      { kind: "episode", id },
      {
        derivesFrom: [{ kind: "episode", id: input.outcomeOfId }],
      },
    );
  return id;
}

async function inTransaction<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    try {
      return await work(tx);
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      return refused(error);
    }
  });
}

/**
 * Koala fork, memoria fase 5: an episode written inside a transaction the caller already holds,
 * such as the one that records a named approval. Returns the new episode's id.
 */
export function recordKoalaEpisodeIn(
  tx: Tx,
  scope: KoalaPracticeScope,
  input: KoalaEpisodeInput & { externalEffectId?: string | null },
): Promise<string> {
  return insertEpisode(tx, scope, input);
}

/** A decision, action or outcome a person or an agent records in a practice. */
export function recordKoalaEpisode(
  db: Db,
  scope: KoalaPracticeScope,
  input: KoalaEpisodeInput,
): Promise<KoalaEpisodeView> {
  return inTransaction(db, async (tx) => {
    const id = await insertEpisode(tx, scope, input);
    return (await listKoalaEpisodesIn(tx, scope, input.practiceId, [id]))[0]!;
  });
}

/**
 * The episode of one entry of the action log, plus its outcome once the action ended. The entry
 * must be readable here (the chat barriers decide); its payloads are never copied.
 */
export function koalaEpisodeFromAction(
  db: Db,
  scope: KoalaPracticeScope,
  input: {
    practiceId: string;
    externalEffectId: string;
    title: string;
    summary: string;
    origin: "person" | "agent";
    citations?: readonly string[];
    derivesFrom?: readonly KoalaMemoryRef[];
  },
): Promise<KoalaEpisodeView[]> {
  return inTransaction(db, async (tx) => {
    const [effect] = await tx.$queryRaw<
      Array<{
        id: string;
        runId: string;
        kind: string;
        status: string;
        createdAt: Date;
        updatedAt: Date;
        botId: string | null;
      }>
    >`SELECT e.id, e."runId", e.kind, e.status, e."createdAt", e."updatedAt", r."botId"
      FROM external_effects e LEFT JOIN runs r ON r.id = e."runId"
      WHERE e.id = ${input.externalEffectId} AND e."spaceId" = ${scope.spaceId}`;
    if (!effect) throw new KoalaPracticeError("NOT_FOUND", "Azione non trovata");
    const action = await insertEpisode(tx, scope, {
      practiceId: input.practiceId,
      kind: "action",
      title: input.title,
      summary: input.summary,
      occurredAt: effect.createdAt,
      origin: input.origin,
      botId: effect.botId,
      runId: effect.runId,
      externalEffectId: effect.id,
      citations: input.citations,
      derivesFrom: input.derivesFrom,
    });
    const ids = [action];
    const outcome = EFFECT_OUTCOMES[effect.status];
    if (outcome)
      ids.push(
        await insertEpisode(tx, scope, {
          practiceId: input.practiceId,
          kind: "outcome",
          title: `Esito: ${outcome}`,
          summary: `L’azione «${effect.kind}» è ${outcome}.`,
          // Never before the action it answers, whichever clock wrote the two times.
          occurredAt: effect.updatedAt > effect.createdAt ? effect.updatedAt : effect.createdAt,
          origin: input.origin,
          botId: effect.botId,
          runId: effect.runId,
          externalEffectId: effect.id,
          outcomeOfId: action,
        }),
      );
    return listKoalaEpisodesIn(tx, scope, input.practiceId, ids);
  });
}

/** The episode of a memory receipt: who changed which memory, when, with which tool. */
export function koalaEpisodeFromReceipt(
  db: Db,
  scope: KoalaPracticeScope,
  input: {
    practiceId: string;
    receiptId: string;
    summary: string;
    origin: "person" | "agent";
    citations?: readonly string[];
  },
): Promise<KoalaEpisodeView> {
  return inTransaction(db, async (tx) => {
    const [receipt] = await tx.$queryRaw<
      Array<{
        id: string;
        path: string;
        toolName: string;
        botId: string | null;
        runId: string | null;
        createdAt: Date;
      }>
    >`SELECT id, path, "toolName", "botId", "runId", "createdAt" FROM koala_memory_receipts
      WHERE id = ${input.receiptId} AND "spaceId" = ${scope.spaceId}`;
    if (!receipt) throw new KoalaPracticeError("NOT_FOUND", "Ricevuta non trovata");
    const id = await insertEpisode(tx, scope, {
      practiceId: input.practiceId,
      kind: "action",
      title: `Memoria aggiornata: ${receipt.path}`,
      summary: input.summary,
      occurredAt: receipt.createdAt,
      origin: input.origin,
      botId: receipt.botId,
      runId: receipt.runId,
      receiptId: receipt.id,
      citations: input.citations,
    });
    return (await listKoalaEpisodesIn(tx, scope, input.practiceId, [id]))[0]!;
  });
}

type EpisodeRow = Omit<KoalaEpisodeView, "citations" | "from"> & { spaceId: string };

async function listKoalaEpisodesIn(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  ids?: string[],
  where: Sql.Sql = Sql.empty,
): Promise<KoalaEpisodeView[]> {
  const rows = await db.$queryRaw<EpisodeRow[]>`
    SELECT e.id, e."spaceId", e."practiceId", e."clientId", e."botId", e."userId", e."runId",
      e."externalEffectId", e."receiptId", e."outcomeOfId", e.kind, e.title, e.summary,
      e."occurredAt", e."learnedAt", e.origin
    FROM koala_memory_episodes e
    WHERE e."spaceId" = ${scope.spaceId} AND e."practiceId" = ${practiceId}
      ${ids ? Sql.sql`AND e.id IN (${Sql.join(ids)})` : Sql.empty} ${where}
    ORDER BY e."occurredAt", (e.kind = 'outcome'), e."createdAt", e.id LIMIT 1000`;
  if (!rows.length) return [];
  const links = await db.$queryRaw<
    Array<{ childId: string; parentKind: KoalaMemoryRef["kind"]; parentId: string; role: string }>
  >`SELECT "childId", "parentKind", "parentId", role FROM koala_memory_links
    WHERE "childKind" = 'episode' AND "childId" IN (${Sql.join(rows.map((row) => row.id))})
    ORDER BY "createdAt", id`;
  const citations = new Map<string, KoalaCitation | null>();
  for (const link of links)
    if (link.role === "cites" && !citations.has(link.parentId))
      citations.set(link.parentId, await openKoalaCitation(db, scope, link.parentId));
  return Promise.all(
    rows.map(async ({ spaceId, ...row }) => {
      const fields = koalaText(db, "koala_memory_episodes", row.id, spaceId);
      const mine = links.filter((link) => link.childId === row.id);
      return {
        ...row,
        title: await fields.open("title", row.title),
        summary: await fields.open("summary", row.summary),
        citations: mine
          .filter((link) => link.role === "cites")
          .map((link) => citations.get(link.parentId))
          .filter((citation): citation is KoalaCitation => Boolean(citation)),
        from: mine
          .filter((link) => link.role === "derives")
          .map((link) => ({ kind: link.parentKind, id: link.parentId })),
      };
    }),
  );
}

export function listKoalaEpisodes(db: Tx, scope: KoalaPracticeScope, practiceId: string) {
  return listKoalaEpisodesIn(db, scope, practiceId);
}

/** Episodes of a practice that meet `where` (on `e`), for the search chain of memoria fase 3. */
export function koalaPracticeEpisodesWhere(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  where: Sql.Sql,
) {
  return listKoalaEpisodesIn(db, scope, practiceId, undefined, Sql.sql`AND ${where}`);
}
