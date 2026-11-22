import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaSpaceLookCanEdit } from "./koala-space-look.js";

/**
 * Koala fork, file dei risultati in chat (22/11/2026), approved by the owner: at the end of a turn
 * Koala attaches by itself the new result files the agent made in that turn. This is the space's
 * switch («Allega da solo i file dei risultati», on until someone turns it off) and what the turn
 * needs from the database to choose the files: when it began, whether another turn of the same
 * agent ran meanwhile, and which files the chat already has.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Reader = Pick<PrismaClient, "$queryRaw">;
export type KoalaResultFilesScope = { spaceId: string; userId: string };

/** The chat's shared files (koala-chat-files.ts) are files of the chat posted in no message. */
export const KOALA_RESULT_FILES_CHAT_MARK = "koala:file-della-chat";

export class KoalaResultFilesError extends Error {
  constructor(readonly code: "FORBIDDEN") {
    super("Solo il titolare o un amministratore");
  }
}

/** On unless the space turned it off. Read for a turn, which has no person's request around it. */
export async function koalaResultFilesAutoAttach(db: Reader, spaceId: string): Promise<boolean> {
  const [row] = await runAsSystem(
    "file dei risultati: the space's switch for a turn",
    () =>
      db.$queryRaw<Array<{ autoAttach: boolean }>>`
      SELECT "autoAttach" FROM koala_result_file_settings WHERE "spaceId" = ${spaceId}`,
  );
  return row?.autoAttach !== false;
}

/** The switch as a person of the space sees it, and whether they may change it. */
export async function koalaResultFilesSetting(db: Reader, scope: KoalaResultFilesScope) {
  const [row] = await db.$queryRaw<Array<{ autoAttach: boolean }>>`
    SELECT "autoAttach" FROM koala_result_file_settings WHERE "spaceId" = ${scope.spaceId}`;
  return {
    autoAttach: row?.autoAttach !== false,
    canEdit: await koalaSpaceLookCanEdit(db, scope),
  };
}

/** Turns it on or off; the database refuses anyone but the owner and the administrators. */
export async function setKoalaResultFilesAutoAttach(
  db: Db,
  scope: KoalaResultFilesScope,
  autoAttach: boolean,
) {
  if (!(await koalaSpaceLookCanEdit(db, scope))) throw new KoalaResultFilesError("FORBIDDEN");
  await db.$executeRaw`INSERT INTO koala_result_file_settings ("spaceId", "autoAttach", "updatedByUserId")
    VALUES (${scope.spaceId}, ${autoAttach}, ${scope.userId})
    ON CONFLICT ("spaceId") DO UPDATE SET "autoAttach" = EXCLUDED."autoAttach",
      "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = CURRENT_TIMESTAMP`;
  return { autoAttach };
}

export type KoalaResultFilesTurn = {
  /** When the turn first started: a resumed attempt keeps it. */
  startedAt: Date | null;
  /**
   * Another turn of the same agent worked on its computer meanwhile, for any person. Read as the
   * system, because this turn's person may not see that chat: only the fact is used, never a row.
   */
  otherTurn: boolean;
};

/** When this turn began and whether the agent's computer was only its own since then. */
export async function koalaResultFilesTurn(
  db: Reader,
  run: { id: string; spaceId: string; botId: string },
): Promise<KoalaResultFilesTurn> {
  const [row] = await runAsSystem(
    "file dei risultati: whether another turn of the agent ran meanwhile",
    () =>
      db.$queryRaw<Array<{ startedAt: Date | null; otherTurn: boolean }>>`
      SELECT r."startedAt", EXISTS (
        SELECT 1 FROM runs o
        WHERE o."botId" = r."botId" AND o."spaceId" = r."spaceId" AND o.id <> r.id
          AND o."startedAt" IS NOT NULL
          -- A helper this same turn started works for it, in the same person's name.
          AND NOT (o.trigger IN ('helper', 'helper_result') AND o."userId" = r."userId"
            AND o."createdAt" >= r."startedAt")
          AND COALESCE(o."completedAt", 'infinity'::timestamp) >= r."startedAt"
          AND (o."completedAt" IS NOT NULL
            OR o.status IN ('running', 'leased', 'waiting_input', 'waiting_takeover'))
      ) AS "otherTurn"
      FROM runs r WHERE r.id = ${run.id} AND r."spaceId" = ${run.spaceId} AND r."botId" = ${run.botId}`,
  );
  return { startedAt: row?.startedAt ?? null, otherTurn: row?.otherTurn !== false };
}

/**
 * The content of every file this chat already has, by its SHA-256: attachments of people and
 * agents and the chat's shared files. What this very turn handed back to the chat's shared folder
 * is left out: the agent made it now, and the person has not seen it.
 */
export async function koalaResultFilesChatHashes(
  db: Reader,
  chat: { spaceId: string; threadId: string; runId: string },
): Promise<Set<string>> {
  const rows = await db.$queryRaw<Array<{ hash: string }>>`
    SELECT DISTINCT a.hash FROM artifacts a
    WHERE a."spaceId" = ${chat.spaceId} AND a.hash IS NOT NULL
      AND a."mimeType" NOT LIKE '%profile=step-screenshot%'
      AND (a."runId" IN (SELECT id FROM runs WHERE "threadId" = ${chat.threadId})
        OR a.id IN (SELECT "artifactId" FROM koala_chats_artifacts WHERE "threadId" = ${chat.threadId}))
      AND NOT (a."runId" = ${chat.runId}
        AND a.description IS NOT DISTINCT FROM ${KOALA_RESULT_FILES_CHAT_MARK})`;
  return new Set(rows.map((row) => row.hash));
}

/** How many files this turn already put in the chat: attach_file, a plot, a generated image. */
export async function koalaResultFilesAttachedInTurn(
  db: Reader,
  run: { id: string; spaceId: string },
): Promise<number> {
  const [row] = await db.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM artifacts a
    WHERE a."runId" = ${run.id} AND a."spaceId" = ${run.spaceId}
      AND a."mimeType" NOT LIKE '%profile=step-screenshot%'
      AND a.description IS DISTINCT FROM ${KOALA_RESULT_FILES_CHAT_MARK}`;
  return row?.count ?? 0;
}

/** Whether the chat already has a file with one of these names (lower case), from any turn. */
export async function koalaResultFilesNamedInChat(
  db: Reader,
  chat: { spaceId: string; threadId: string },
  names: readonly string[],
): Promise<boolean> {
  if (!names.length) return false;
  const [row] = await db.$queryRaw<Array<{ found: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM artifacts a
      WHERE a."spaceId" = ${chat.spaceId} AND lower(a.name) = ANY(${[...names]}::text[])
        AND a."mimeType" NOT LIKE '%profile=step-screenshot%'
        AND a.description IS DISTINCT FROM ${KOALA_RESULT_FILES_CHAT_MARK}
        AND (a."runId" IN (SELECT id FROM runs WHERE "threadId" = ${chat.threadId})
          OR a.id IN (SELECT "artifactId" FROM koala_chats_artifacts WHERE "threadId" = ${chat.threadId}))
    ) AS found`;
  return row?.found === true;
}
