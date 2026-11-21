import { randomUUID } from "node:crypto";
import type { KoalaNewsEntry, KoalaNewsImage, KoalaNewsPublishData } from "@rakazo/contracts";
import {
  KOALA_NEWS_AGENT_DAYS,
  KOALA_NEWS_AGENT_MAX,
  KOALA_NEWS_CARD_DAYS,
  KOALA_NEWS_UNREAD_DAYS,
  KoalaNewsImageSchema,
} from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { IsolationError } from "./database/scope.js";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): one board for the whole installation. The database
 * decides who reads and writes (migration 29990129300000): every person reads the entries and
 * only their own read marks; the service (the operator's command) and Johnny's account write.
 * These functions only shape the queries, as the person or the service of the caller's context.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Reader = Pick<PrismaClient, "$queryRaw">;

/** Who writes an entry: the operator's command on the server, or Johnny's account. */
export type KoalaNewsWriter = { kind: "operator" } | { kind: "johnny"; userId: string };

type Row = {
  id: string;
  key: string;
  publishedAt: Date;
  title: string;
  summary: string;
  text: string;
  howTo: string;
  images: unknown;
  read: boolean;
};

const ImagesSchema = KoalaNewsImageSchema.array();

function images(value: unknown): KoalaNewsImage[] {
  // Written through the same schema; a row changed by hand shows without its images.
  const parsed = ImagesSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

function entry(row: Row): KoalaNewsEntry {
  return {
    id: row.id,
    key: row.key,
    publishedAt: new Date(row.publishedAt).toISOString(),
    title: row.title,
    summary: row.summary,
    text: row.text,
    howTo: row.howTo,
    images: images(row.images),
    read: row.read === true,
  };
}

/**
 * Entries older than this count as read: a person who joins later does not find months of dots.
 */
const unreadSince = () => new Date(Date.now() - KOALA_NEWS_UNREAD_DAYS * 86_400_000);

/** The board, newest first, with the read marks of the person in the context. */
export async function koalaNewsList(
  db: Reader,
  options: { limit?: number } = {},
): Promise<{ entries: KoalaNewsEntry[]; unread: number }> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const since = unreadSince();
  const rows = await db.$queryRaw<Row[]>`
    SELECT n.id, n."key", n."publishedAt", n.title, n.summary, n."text", n."howTo", n.images,
      (n."publishedAt" <= ${since} OR EXISTS (SELECT 1 FROM koala_news_reads r
        WHERE r."newsId" = n.id
          AND r."userId" = NULLIF(current_setting('app.user_id', true), ''))) AS read
    FROM koala_news n
    ORDER BY n."publishedAt" DESC, n."createdAt" DESC
    LIMIT ${limit}`;
  return { entries: rows.map(entry), unread: await koalaNewsUnread(db) };
}

/** How many recent entries the person in the context has not opened. */
export async function koalaNewsUnread(db: Reader): Promise<number> {
  const [row] = await db.$queryRaw<Array<{ unread: number }>>`
    SELECT count(*)::int AS unread FROM koala_news n
    WHERE n."publishedAt" > ${unreadSince()}
      AND NOT EXISTS (SELECT 1 FROM koala_news_reads r WHERE r."newsId" = n.id
        AND r."userId" = NULLIF(current_setting('app.user_id', true), ''))`;
  return row?.unread ?? 0;
}

/** One entry in full; «not found» when there is none with that id. */
export async function koalaNewsGet(db: Reader, id: string): Promise<KoalaNewsEntry> {
  const [row] = await db.$queryRaw<Row[]>`
    SELECT n.id, n."key", n."publishedAt", n.title, n.summary, n."text", n."howTo", n.images,
      (n."publishedAt" <= ${unreadSince()} OR EXISTS (SELECT 1 FROM koala_news_reads r
        WHERE r."newsId" = n.id
          AND r."userId" = NULLIF(current_setting('app.user_id', true), ''))) AS read
    FROM koala_news n WHERE n.id = ${id}`;
  if (!row) throw new IsolationError();
  return entry(row);
}

/** Mark entries as read for this person (every entry without ids); unknown ids are ignored. */
export async function koalaNewsMarkRead(
  db: Db,
  scope: { userId: string },
  ids?: readonly string[],
): Promise<number> {
  if (ids)
    await db.$executeRaw`
      INSERT INTO koala_news_reads ("userId", "newsId")
      SELECT ${scope.userId}, n.id FROM koala_news n WHERE n.id = ANY(${[...ids]}::text[])
      ON CONFLICT DO NOTHING`;
  else
    await db.$executeRaw`
      INSERT INTO koala_news_reads ("userId", "newsId")
      SELECT ${scope.userId}, n.id FROM koala_news n WHERE n."publishedAt" > ${unreadSince()}
      ON CONFLICT DO NOTHING`;
  return koalaNewsUnread(db);
}

/**
 * «Novità di oggi»: the unread entries that reached the board since the card last showed to this
 * person, in the last days. Showing them is recorded in the same transaction, so the card shows
 * once, even on another device.
 */
export async function koalaNewsCard(db: Db, scope: { userId: string }): Promise<KoalaNewsEntry[]> {
  return db.$transaction(async (tx) => {
    const since = new Date(Date.now() - KOALA_NEWS_CARD_DAYS * 86_400_000);
    const rows = await tx.$queryRaw<Row[]>`
      SELECT n.id, n."key", n."publishedAt", n.title, n.summary, n."text", n."howTo", n.images,
        false AS read
      FROM koala_news n
      WHERE n."createdAt" > ${since}
        AND n."createdAt" > COALESCE((SELECT p."cardShownAt" FROM koala_news_people p
          WHERE p."userId" = ${scope.userId}), '-infinity'::timestamptz)
        AND NOT EXISTS (SELECT 1 FROM koala_news_reads r
          WHERE r."newsId" = n.id AND r."userId" = ${scope.userId})
      ORDER BY n."publishedAt" DESC, n."createdAt" DESC
      LIMIT 20`;
    if (rows.length)
      await tx.$executeRaw`
        INSERT INTO koala_news_people ("userId", "cardShownAt") VALUES (${scope.userId}, now())
        ON CONFLICT ("userId") DO UPDATE SET "cardShownAt" = now()`;
    return rows.map(entry);
  });
}

/**
 * Write an entry by its key: a new key adds it, a known key updates its text and keeps it once.
 * The database refuses anyone but the service and Johnny's own account.
 */
export async function koalaNewsPublish(
  db: Reader,
  data: KoalaNewsPublishData,
  writer: KoalaNewsWriter,
): Promise<{ id: string; created: boolean }> {
  const publishedAt = data.publishedAt ? new Date(data.publishedAt) : null;
  const writerUserId = writer.kind === "johnny" ? writer.userId : null;
  const [row] = await db.$queryRaw<Array<{ id: string; created: boolean }>>`
    INSERT INTO koala_news (id, "key", "publishedAt", title, summary, "text", "howTo", images,
      "writtenBy", "writtenByUserId")
    VALUES (${randomUUID()}, ${data.key}, COALESCE(${publishedAt}::timestamptz, now()),
      ${data.title}, ${data.summary}, ${data.text}, ${data.howTo},
      ${JSON.stringify(data.images)}::jsonb, ${writer.kind}, ${writerUserId})
    ON CONFLICT ("key") DO UPDATE SET
      "publishedAt" = COALESCE(${publishedAt}::timestamptz, koala_news."publishedAt"),
      title = EXCLUDED.title,
      summary = EXCLUDED.summary,
      "text" = EXCLUDED."text",
      "howTo" = EXCLUDED."howTo",
      images = EXCLUDED.images,
      "writtenBy" = EXCLUDED."writtenBy",
      "writtenByUserId" = EXCLUDED."writtenByUserId",
      "updatedAt" = now()
    RETURNING id, (xmax = 0) AS created`;
  if (!row) throw new Error("The board did not return the entry it wrote");
  return { id: row.id, created: row.created === true };
}

/** Remove an entry by its key (the service only). Whether there was one. */
export async function koalaNewsRemove(db: Reader, key: string): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    DELETE FROM koala_news WHERE "key" = ${key} RETURNING id`;
  return rows.length > 0;
}

export type KoalaNewsForAgent = {
  id: string;
  publishedAt: Date;
  title: string;
  summary: string;
};

/** The titles and short lines of the last days, for every agent's system context. */
export async function koalaNewsForAgents(
  db: Reader,
  options: { days?: number; max?: number } = {},
): Promise<KoalaNewsForAgent[]> {
  const days = options.days ?? KOALA_NEWS_AGENT_DAYS;
  const since = new Date(Date.now() - days * 86_400_000);
  return db.$queryRaw<KoalaNewsForAgent[]>`
    SELECT id, "publishedAt", title, summary FROM koala_news
    WHERE "publishedAt" > ${since}
    ORDER BY "publishedAt" DESC, "createdAt" DESC
    LIMIT ${options.max ?? KOALA_NEWS_AGENT_MAX}`;
}

/** Entries in full for an agent: one by id, or those of the last days. */
export async function koalaNewsForAgentRead(
  db: Reader,
  options: { id?: string; days?: number },
): Promise<KoalaNewsEntry[]> {
  if (options.id) {
    const rows = await db.$queryRaw<Row[]>`
      SELECT id, "key", "publishedAt", title, summary, "text", "howTo", images, false AS read
      FROM koala_news WHERE id = ${options.id}`;
    return rows.map(entry);
  }
  const since = new Date(Date.now() - (options.days ?? KOALA_NEWS_AGENT_DAYS) * 86_400_000);
  const rows = await db.$queryRaw<Row[]>`
    SELECT id, "key", "publishedAt", title, summary, "text", "howTo", images, false AS read
    FROM koala_news WHERE "publishedAt" > ${since}
    ORDER BY "publishedAt" DESC, "createdAt" DESC
    LIMIT ${KOALA_NEWS_AGENT_MAX}`;
  return rows.map(entry);
}
