import { randomUUID } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental. One switch per
 * space, off by default (migration 29990136000000), and the queue of the chats the writer has to
 * read. With the switch off nothing is queued and nothing is read.
 *
 * Project: `docs/koala/memoria/2026-11-23-scrittore-unico-progetto.md`.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export type KoalaMemoryWriterScope = { spaceId: string; userId: string };

/** A chat goes quiet for this long before the writer reads it. */
export const KOALA_WRITER_SILENCE_MINUTES = 10;
/** A chat that never goes quiet is read this long after its first unread message. */
export const KOALA_WRITER_LATEST_MINUTES = 30;
/** A pass that started this long ago and never finished belongs to a server that went away. */
export const KOALA_WRITER_STALE_MINUTES = 15;
/** Minutes to wait before each new try after a failed pass; after the last one the row stays failed. */
export const KOALA_WRITER_RETRY_MINUTES = [2, 10, 60] as const;

/** The same question the table's policies ask, so the app never offers what the database refuses. */
export async function koalaMemoryWriterMayManage(
  db: Db,
  scope: KoalaMemoryWriterScope,
): Promise<boolean> {
  const [row] = await db.$queryRaw<Array<{ ok: boolean | null }>>`
    SELECT (koala_practice_space_manager(${scope.spaceId}) AND koala_practice_person_request())
      AS ok`;
  return row?.ok === true;
}

export type KoalaWriterModelChoice = { connectionId: string; modelId: string };

export type KoalaMemoryWriterSetting = {
  companyConnectionId: string | null;
  companyModelId: string | null;
  provider: string | null;
  enabled: boolean;
  /** Who confirmed the company assignment, for the change history. */
  modelUserId: string | null;
  updatedAt: Date | null;
};

/** Read as the system: what the agents of a space may do must not depend on who asks. */
export async function koalaMemoryWriterSetting(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<KoalaMemoryWriterSetting> {
  const [row] = await runAsSystem(
    "koala memory writer: the space's switch",
    () =>
      prisma.$queryRaw<KoalaMemoryWriterSetting[]>`
      SELECT s.enabled, s."modelUserId", s."updatedAt", s."companyConnectionId", s."companyModelId", c.provider
      FROM koala_memory_writer_settings s LEFT JOIN organization_model_connections c ON c.id=s."companyConnectionId"
      WHERE s."spaceId" = ${spaceId}`,
  );
  return (
    row ?? {
      enabled: false,
      modelUserId: null,
      updatedAt: null,
      companyConnectionId: null,
      companyModelId: null,
      provider: null,
    }
  );
}

export async function koalaMemoryWriterEnabled(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
) {
  return (await koalaMemoryWriterSetting(prisma, spaceId)).enabled;
}

/** What the register says when the writer cannot reach a model; the screen reads it back. */
export const KOALA_WRITER_NO_LENDER =
  "Il titolare o un amministratore deve confermare il modello aziendale dello scrittore. La coda è conservata.";
export const KOALA_WRITER_NO_MODEL =
  "Il modello aziendale dello scrittore non è disponibile per questa chat. La coda è conservata.";
export const KOALA_WRITER_GUEST =
  "Lo scrittore resta in pausa finché un ospite partecipa alla chat. La coda è conservata.";
export const KOALA_WRITER_NEEDS_MODEL = "KOALA_WRITER_NEEDS_MODEL";

export async function koalaWriterModelAvailable(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  choice: KoalaWriterModelChoice,
  readers: string[],
  botId: string | null,
) {
  const [row] = await runAsSystem(
    "koala writer: check the office, readers and agent before use",
    () =>
      db.$queryRaw<
        { ok: boolean }[]
      >`SELECT koala_writer_model_available(${spaceId},${choice.connectionId},
      ${choice.modelId},${readers}::text[],${botId}::text) AS ok`,
  );
  return row?.ok === true;
}

export async function koalaMemoryWriterStopped(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<boolean> {
  const setting = await koalaMemoryWriterSetting(prisma, spaceId);
  if (!setting.enabled) return false;
  if (!setting.companyConnectionId || !setting.companyModelId) return true;
  const [notice] = await runAsSystem(
    "koala writer: notify managers of blocked conversations",
    () =>
      prisma.$queryRaw<{ stopped: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM koala_memory_writer_due d WHERE d."spaceId"=${spaceId}
      AND d.status IN ('waiting','failed') AND d.error IN (${KOALA_WRITER_NO_LENDER},${KOALA_WRITER_NO_MODEL}))
    OR COALESCE((SELECT error IN (${KOALA_WRITER_NO_LENDER},${KOALA_WRITER_NO_MODEL})
      FROM koala_memory_writer_passes WHERE "spaceId"=${spaceId} AND "createdAt">=${setting.updatedAt}::timestamptz
      ORDER BY "createdAt" DESC LIMIT 1),false) AS stopped`,
  );
  return notice?.stopped === true;
}

/** The owner or an administrator explicitly selects the connection and the named model. */
export async function setKoalaMemoryWriter(
  db: Db,
  scope: KoalaMemoryWriterScope,
  enabled: boolean,
  selection?: KoalaWriterModelChoice | null,
): Promise<void> {
  if (!(await koalaMemoryWriterMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono cambiare lo scrittore della memoria.",
    );
  const choice = enabled ? selection : null;
  if (enabled && !choice)
    throw new ClientError("BAD_REQUEST", KOALA_WRITER_NO_LENDER, KOALA_WRITER_NEEDS_MODEL);
  await db.$executeRaw`INSERT INTO koala_memory_writer_settings
      ("spaceId", enabled, "modelUserId", "updatedByUserId", "companyConnectionId", "companyModelId")
    VALUES (${scope.spaceId}, ${enabled}, ${enabled ? scope.userId : null}, ${scope.userId},
      ${choice?.connectionId ?? null}, ${choice?.modelId ?? null})
    ON CONFLICT ("spaceId") DO UPDATE SET enabled = EXCLUDED.enabled,
      "companyConnectionId" = EXCLUDED."companyConnectionId", "companyModelId" = EXCLUDED."companyModelId",
      "modelUserId" = EXCLUDED."modelUserId", "updatedByUserId" = EXCLUDED."updatedByUserId"`;
}

/**
 * Puts a chat in the queue, or moves its hour. Nothing happens in a space with the switch off.
 * `urgent` (a person said «ricorda che…», a routine ended) starts the pass at once; otherwise it
 * starts after the silence, and never later than the latest hour counted
 * from the first message still to read. The hour lives in the database: a restart loses nothing.
 */
export async function queueKoalaMemoryWriter(
  prisma: Db,
  input: {
    spaceId: string;
    threadId: string;
    /** The last message of the chat; read from the chat itself when not given. */
    seq?: number;
    urgent?: boolean;
    /**
     * An agent left a note: the chat is queued also when every message was already read. A note
     * is never urgent (decision of 24/11/2026): it waits for the silence like any turn.
     */
    note?: boolean;
    now?: Date;
  },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const urgent = input.urgent === true;
  const note = input.note === true;
  const rows = await runAsSystem(
    "koala memory writer: queue a chat",
    () =>
      prisma.$queryRaw<Array<{ threadId: string }>>`
    INSERT INTO koala_memory_writer_due AS d
      ("threadId", "spaceId", "queuedSeq", urgent, "firstAt", "dueAt", status, "updatedAt")
    SELECT t.id, t."spaceId",
      COALESCE(${input.seq ?? null}::int,
        (SELECT COALESCE(max(m.seq), 0) FROM messages m WHERE m."threadId" = t.id)),
      ${urgent}, ${now}::timestamptz,
      CASE WHEN ${urgent} THEN ${now}::timestamptz
        ELSE ${now}::timestamptz + (${KOALA_WRITER_SILENCE_MINUTES} * interval '1 minute') END,
      'waiting', ${now}::timestamptz
    FROM threads t JOIN koala_memory_writer_settings s ON s."spaceId" = t."spaceId" AND s.enabled
    WHERE t.id = ${input.threadId} AND t."spaceId" = ${input.spaceId}
    ON CONFLICT ("threadId") DO UPDATE SET
      "queuedSeq" = GREATEST(d."queuedSeq", EXCLUDED."queuedSeq"),
      urgent = d.urgent OR EXCLUDED.urgent,
      "firstAt" = CASE WHEN d.status IN ('waiting', 'running') THEN COALESCE(d."firstAt", EXCLUDED."firstAt")
        ELSE EXCLUDED."firstAt" END,
      "dueAt" = CASE
        -- A pass is reading now: what arrived meanwhile is queued when it ends.
        WHEN d.status = 'running' THEN NULL
        WHEN d.urgent OR EXCLUDED.urgent THEN LEAST(COALESCE(d."dueAt", EXCLUDED."firstAt"), EXCLUDED."firstAt")
        WHEN d.status = 'waiting' THEN LEAST(EXCLUDED."dueAt",
          COALESCE(d."firstAt", EXCLUDED."firstAt") + (${KOALA_WRITER_LATEST_MINUTES} * interval '1 minute'))
        ELSE EXCLUDED."dueAt" END,
      -- New words in a chat whose pass had failed for good give it another round of tries.
      attempts = CASE WHEN d.status = 'failed' THEN 0 ELSE d.attempts END,
      error = CASE WHEN d.status = 'failed' THEN NULL ELSE d.error END,
      status = CASE WHEN d.status = 'running' THEN 'running' ELSE 'waiting' END,
      "updatedAt" = EXCLUDED."updatedAt"
    -- Something new to read, or a note left for the writer with no new message yet.
    WHERE EXCLUDED."queuedSeq" > d."readSeq" OR EXCLUDED.urgent OR ${note}
    RETURNING d."threadId"`,
  );
  return rows.length > 0;
}

export type KoalaMemoryWriterJob = {
  threadId: string;
  spaceId: string;
  /** The pass reads the messages after this one… */
  readSeq: number;
  /** …up to this one. */
  queuedSeq: number;
  attempts: number;
};

/**
 * Takes the chat that has waited longest, in a space where no pass is running. A pass left
 * running by a server that went away goes back to waiting first. One writer at a time in a space:
 * the unique index refuses a second one, so two servers asking together cannot both win.
 */
export async function claimKoalaMemoryWriter(
  prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  now: Date = new Date(),
): Promise<KoalaMemoryWriterJob | null> {
  return runAsSystem("koala memory writer: take the next chat", async () => {
    await prisma.$executeRaw`
      UPDATE koala_memory_writer_due SET status = 'waiting', "startedAt" = NULL,
        "dueAt" = ${now}::timestamptz, "updatedAt" = ${now}::timestamptz
      WHERE status = 'running'
        AND "startedAt" < ${now}::timestamptz - (${KOALA_WRITER_STALE_MINUTES} * interval '1 minute')`;
    try {
      const [job] = await prisma.$queryRaw<KoalaMemoryWriterJob[]>`
        UPDATE koala_memory_writer_due d SET status = 'running', "startedAt" = ${now}::timestamptz,
          "dueAt" = NULL, attempts = d.attempts + 1, "updatedAt" = ${now}::timestamptz
        WHERE d."threadId" = (
          SELECT w."threadId" FROM koala_memory_writer_due w
          JOIN koala_memory_writer_settings s ON s."spaceId" = w."spaceId" AND s.enabled
          WHERE s."companyConnectionId" IS NOT NULL AND w.status = 'waiting' AND w."dueAt" <= ${now}::timestamptz
            AND (w.error IS DISTINCT FROM ${KOALA_WRITER_GUEST} OR NOT EXISTS (
              SELECT 1 FROM koala_levels_audience(w."spaceId",w."threadId") a WHERE NOT a.internal))
            AND NOT EXISTS (SELECT 1 FROM koala_memory_writer_due r
              WHERE r."spaceId" = w."spaceId" AND r.status = 'running')
          ORDER BY w."dueAt", w."threadId" LIMIT 1 FOR UPDATE OF w SKIP LOCKED)
        RETURNING d."threadId", d."spaceId", d."readSeq", d."queuedSeq", d.attempts`;
      return job ?? null;
    } catch (error) {
      // Another server took a chat of the same space in the same instant.
      if (/koala_memory_writer_due_one_running/.test(String((error as Error)?.message ?? error)))
        return null;
      throw error;
    }
  });
}

export type KoalaMemoryWriterPass = {
  outcome: "written" | "nothing" | "closed" | "failed" | "budget";
  added?: number;
  replaced?: number;
  removed?: number;
  refused?: number;
  modelCalls?: number;
  millis?: number;
  error?: string;
};

function passRow(job: KoalaMemoryWriterJob, throughSeq: number, pass: KoalaMemoryWriterPass) {
  return {
    id: randomUUID(),
    fromSeq: job.readSeq,
    throughSeq,
    added: pass.added ?? 0,
    replaced: pass.replaced ?? 0,
    removed: pass.removed ?? 0,
    refused: pass.refused ?? 0,
    modelCalls: pass.modelCalls ?? 0,
    millis: Math.max(0, Math.round(pass.millis ?? 0)),
    error: pass.error ? pass.error.slice(0, 300) : null,
  };
}

/**
 * The end of a pass that read the chat: the mark moves to the last message read. Call it in the
 * same transaction that saves what the pass wrote, so that both happen or neither does. What
 * arrived in the chat meanwhile waits for the silence again.
 */
export async function finishKoalaMemoryWriter(
  tx: Tx,
  job: KoalaMemoryWriterJob,
  pass: KoalaMemoryWriterPass,
  now: Date = new Date(),
  /** The last message this pass read, when a long conversation is read a part at a time. */
  throughSeq: number = job.queuedSeq,
): Promise<void> {
  const through = Math.min(Math.max(throughSeq, job.readSeq), job.queuedSeq);
  const row = passRow(job, through, pass);
  // The rest of a conversation read in parts follows at once; new words wait for the silence.
  const wait = through < job.queuedSeq ? 0 : KOALA_WRITER_SILENCE_MINUTES;
  const updated = await tx.$executeRaw`
    UPDATE koala_memory_writer_due SET "readSeq" = ${through}, attempts = 0, error = NULL,
      "startedAt" = NULL, urgent = false,
      status = CASE WHEN "queuedSeq" > ${through} THEN 'waiting' ELSE 'idle' END,
      "firstAt" = CASE WHEN "queuedSeq" > ${through} THEN ${now}::timestamptz END,
      "dueAt" = CASE WHEN "queuedSeq" > ${through}
        THEN ${now}::timestamptz + (${wait} * interval '1 minute') END,
      "updatedAt" = ${now}::timestamptz
    WHERE "threadId" = ${job.threadId} AND status = 'running' AND "readSeq" = ${job.readSeq}`;
  // The row was taken back as stale and another pass owns it now: this one must not write.
  if (updated !== 1) throw new Error("Koala memory writer: this pass no longer owns the chat");
  await tx.$executeRaw`
    INSERT INTO koala_memory_writer_passes (id, "spaceId", "threadId", "fromSeq", "throughSeq",
      outcome, added, replaced, removed, refused, "modelCalls", millis, error, "createdAt")
    VALUES (${row.id}, ${job.spaceId}, ${job.threadId}, ${row.fromSeq}, ${row.throughSeq},
      ${pass.outcome}, ${row.added}, ${row.replaced}, ${row.removed}, ${row.refused},
      ${row.modelCalls}, ${row.millis}, ${row.error}, ${now}::timestamptz)`;
}

/**
 * The end of a pass that could not read the chat (the model did not answer, the budget was
 * over). Nothing was written and the mark stays where it was: the next try starts from the same
 * message. After the last try the row stays failed, with the reason, until the chat moves again.
 */
export async function failKoalaMemoryWriter(
  prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  job: KoalaMemoryWriterJob,
  pass: KoalaMemoryWriterPass,
  now: Date = new Date(),
): Promise<"retry" | "failed"> {
  // An access refusal never consumes the last retry or advances the conversation.
  const suspended =
    pass.error === KOALA_WRITER_NO_MODEL ||
    pass.error === KOALA_WRITER_NO_LENDER ||
    pass.error === KOALA_WRITER_GUEST;
  const wait = suspended ? 10 : KOALA_WRITER_RETRY_MINUTES[job.attempts - 1];
  const row = passRow(job, job.readSeq, pass);
  const reason = row.error ?? "Lo scrittore non ha finito il passaggio.";
  await runAsSystem("koala memory writer: record a failed pass", async () => {
    await prisma.$executeRaw`
      UPDATE koala_memory_writer_due SET "startedAt" = NULL, error = ${reason},
        attempts = CASE WHEN ${suspended} THEN 0 ELSE attempts END,
        status = ${wait === undefined ? "failed" : "waiting"},
        "dueAt" = CASE WHEN ${wait === undefined} THEN NULL
          ELSE ${now}::timestamptz + (${wait ?? 0} * interval '1 minute') END,
        "updatedAt" = ${now}::timestamptz
      WHERE "threadId" = ${job.threadId} AND status = 'running'`;
    await prisma.$executeRaw`
      INSERT INTO koala_memory_writer_passes (id, "spaceId", "threadId", "fromSeq", "throughSeq",
        outcome, refused, "modelCalls", millis, error, "createdAt")
      VALUES (${row.id}, ${job.spaceId}, ${job.threadId}, ${row.fromSeq}, ${row.throughSeq},
        ${pass.outcome}, ${row.refused}, ${row.modelCalls}, ${row.millis}, ${reason},
        ${now}::timestamptz)`;
  });
  return wait === undefined ? "failed" : "retry";
}

export type KoalaMemoryWriterNote = {
  id: string;
  botId: string | null;
  content: string;
  /** The turn had read a text from outside, or no person had started it. */
  outside: boolean;
};

/**
 * A line an agent leaves for the writer, in a space whose switch is on: it writes nothing in the
 * memory, it puts the chat at the head of the queue. False when the space's switch is off.
 */
export async function addKoalaMemoryWriterNote(
  prisma: Db,
  input: {
    spaceId: string;
    threadId: string;
    botId: string;
    runId: string;
    content: string;
    outside: boolean;
    now?: Date;
  },
): Promise<boolean> {
  const id = randomUUID();
  const sealed = await koalaText(prisma, "koala_memory_writer_notes", id, input.spaceId).seal(
    "content",
    input.content,
  );
  const written = await runAsSystem(
    "koala memory writer: an agent's note",
    () =>
      prisma.$executeRaw`
      INSERT INTO koala_memory_writer_notes (id, "spaceId", "threadId", "botId", "runId", content, outside)
      SELECT ${id}, t."spaceId", t.id, ${input.botId}, ${input.runId}, ${sealed}, ${input.outside}
      FROM threads t JOIN koala_memory_writer_settings s ON s."spaceId" = t."spaceId" AND s.enabled
      WHERE t.id = ${input.threadId} AND t."spaceId" = ${input.spaceId}`,
  );
  if (written !== 1) return false;
  await queueKoalaMemoryWriter(prisma, {
    spaceId: input.spaceId,
    threadId: input.threadId,
    note: true,
    ...(input.now ? { now: input.now } : {}),
  });
  return true;
}

/** How many notes a turn has left: the tool stops at a few. */
export async function countKoalaMemoryWriterNotes(prisma: Db, runId: string): Promise<number> {
  const [row] = await runAsSystem(
    "koala memory writer: notes of one turn",
    () =>
      prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM koala_memory_writer_notes WHERE "runId" = ${runId}`,
  );
  return row?.n ?? 0;
}

/** The notes of a chat the writer has not read yet, oldest first. Call it as the system. */
export async function koalaMemoryWriterNotes(
  prisma: Pick<PrismaClient, "$queryRaw">,
  input: { spaceId: string; threadId: string },
): Promise<KoalaMemoryWriterNote[]> {
  const rows = await prisma.$queryRaw<KoalaMemoryWriterNote[]>`
    SELECT id, "botId", content, outside FROM koala_memory_writer_notes
    WHERE "threadId" = ${input.threadId} AND "spaceId" = ${input.spaceId} AND "readAt" IS NULL
    ORDER BY "createdAt", id LIMIT 20`;
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      content: await koalaText(prisma, "koala_memory_writer_notes", row.id, input.spaceId).open(
        "content",
        row.content,
      ),
    })),
  );
}

/** Marks the notes a pass read, in the transaction that saves what it wrote. */
export async function readKoalaMemoryWriterNotes(
  tx: Tx,
  ids: readonly string[],
  now: Date = new Date(),
): Promise<void> {
  if (!ids.length) return;
  await tx.$executeRaw`UPDATE koala_memory_writer_notes SET "readAt" = ${now}::timestamptz
    WHERE id = ANY(${[...ids]}::text[]) AND "readAt" IS NULL`;
}

/**
 * What the one-time rewrite of a space's memory would change, as numbers only: never a word of a
 * document. `merged` are identical or duplicate lines, `superseded` old values with a newer one,
 * `toConfirm` pairs that disagree with nothing to say which holds.
 */
export type KoalaMemoryWriterPreviewCounts = {
  documents: number;
  /** By where they are kept: agents' notes, chats' notes, the company's memory. */
  agentDocuments: number;
  chatDocuments: number;
  companyDocuments: number;
  lines: number;
  kept: number;
  merged: number;
  superseded: number;
  toConfirm: number;
  /** Long paragraphs the writer would split into facts. */
  paragraphs: number;
  bytesBefore: number;
  bytesAfter: number;
  /** Documents the model could not finish within the budget: counted without it. */
  incomplete: number;
  modelCalls: number;
  model: string | null;
};
export type KoalaMemoryWriterPreview = {
  id: string;
  status: "requested" | "running" | "finished" | "failed";
  counts: KoalaMemoryWriterPreviewCounts | null;
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};
export const KOALA_WRITER_PREVIEW_CALLS = 30;
/** A preview left running this long belongs to a server that went away. */
export const KOALA_WRITER_PREVIEW_STALE_MINUTES = 30;

/**
 * Asks for the count, as the owner or an administrator. One waits or runs at a time in a space:
 * asking again while it does returns that one. Run it inside the person's own tenant context.
 */
export async function requestKoalaMemoryWriterPreview(
  db: Db,
  scope: KoalaMemoryWriterScope,
): Promise<string> {
  if (!(await koalaMemoryWriterMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono chiedere l'anteprima.",
    );
  const [open] = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM koala_memory_writer_previews
    WHERE "spaceId" = ${scope.spaceId} AND status IN ('requested', 'running') LIMIT 1`;
  if (open) return open.id;
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO koala_memory_writer_previews
      (id, "spaceId", "requestedByUserId", "maxModelCalls")
    VALUES (${id}, ${scope.spaceId}, ${scope.userId}, ${KOALA_WRITER_PREVIEW_CALLS})`;
  return id;
}

/** The last count of the space, for who may read it: the database shows it to its managers only. */
export async function latestKoalaMemoryWriterPreview(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<KoalaMemoryWriterPreview | null> {
  const [row] = await db.$queryRaw<KoalaMemoryWriterPreview[]>`
    SELECT id, status, counts, error, "createdAt", "finishedAt" FROM koala_memory_writer_previews
    WHERE "spaceId" = ${spaceId} ORDER BY "createdAt" DESC, id LIMIT 1`;
  return row ?? null;
}

/** The counts that wait, taken by the service; one left running by a lost server is closed. */
export async function claimKoalaMemoryWriterPreviews(
  prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  now: Date = new Date(),
): Promise<Array<{ id: string; spaceId: string; userId: string | null; maxModelCalls: number }>> {
  return runAsSystem("koala memory writer: take the counts that wait", async () => {
    await prisma.$executeRaw`
      UPDATE koala_memory_writer_previews SET status = 'failed', "finishedAt" = ${now}::timestamptz,
        error = 'Il conteggio non è finito: il server è ripartito. Chiedilo di nuovo.'
      WHERE status = 'running' AND "startedAt" < ${now}::timestamptz
        - (${KOALA_WRITER_PREVIEW_STALE_MINUTES} * interval '1 minute')`;
    return prisma.$queryRaw`
      UPDATE koala_memory_writer_previews SET status = 'running', "startedAt" = ${now}::timestamptz
      WHERE status = 'requested'
      RETURNING id, "spaceId", "requestedByUserId" AS "userId", "maxModelCalls"`;
  });
}

export async function finishKoalaMemoryWriterPreview(
  prisma: Pick<PrismaClient, "$executeRaw">,
  id: string,
  outcome: { counts: KoalaMemoryWriterPreviewCounts } | { error: string },
  now: Date = new Date(),
): Promise<void> {
  const counts = "counts" in outcome ? JSON.stringify(outcome.counts) : null;
  const error = "error" in outcome ? outcome.error.slice(0, 300) : null;
  await runAsSystem(
    "koala memory writer: record a count",
    () =>
      prisma.$executeRaw`
      UPDATE koala_memory_writer_previews SET status = ${counts ? "finished" : "failed"},
        counts = ${counts}::jsonb, error = ${error}, "finishedAt" = ${now}::timestamptz
      WHERE id = ${id} AND status = 'running'`,
  );
}
