import { createHash } from "node:crypto";
import path from "node:path";
import type {
  AdapterContext,
  ArtifactStore,
  ComputerFileEntry,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import { ATTACHMENT_MAX_BYTES } from "@rakazo/contracts";
import { inferAttachmentMimeType } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { koalaUseOrigin } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaUseFileWorkspace } from "./koala-use-files.js";
import { koalaUseListFiles, koalaUseReadFile, koalaUseWriteFile } from "./koala-use-files.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import {
  attachWorkspaceFileToThread,
  materializeEarlierFiles,
} from "./storage/thread-artifacts.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the owner added the Designer to
 * his chat with the Coordinator. Each agent works on its own computer, so the Designer saw neither
 * the files the Coordinator had saved for it nor the chat's attachments («File not found»).
 *
 * In a private chat with more agents, the chat's `shared/` folder is common to all of them, and
 * every agent finds the chat's attachments in `attachments/`. Koala keeps the shared files as files
 * of the chat (artifacts of a run of this chat, marked, posted in no message), so they follow the
 * chat's visibility and deletion like its attachments:
 * - at the first use of its computer in a turn, an agent gets the chat's latest shared files and
 *   the chat's recent attachments;
 * - at the end of its turn, what it changed in `shared/` becomes the chat's latest version.
 * A file the agent changed and did not yet hand back is never overwritten. The chat's own folder
 * keeps a small record of what was copied, so unchanged files are not read again.
 */
export const KOALA_CHAT_FILE_MARK = "koala:file-della-chat";
export const KOALA_CHAT_SHARED = "shared";
const RECORD = ".koala-file-della-chat.json";
const MAX_FILES = 100;
const MAX_DEPTH = 8;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_ATTACHMENTS = 30;

export type KoalaChatFilesDeps = {
  prisma: PrismaClient;
  artifacts: ArtifactStore;
  sandbox: SandboxProvider;
};

type Copied = { hash: string; size: number; modified?: number };
type Record_ = Record<string, Copied>;
type Stored = {
  id: string;
  name: string;
  hash: string;
  size: number;
  storageKey: string;
  mimeType: string;
};

/** A private chat this agent shares with at least one other agent. */
export async function koalaChatFilesApply(
  prisma: PrismaClient,
  context: AdapterContext,
  threadId: string,
): Promise<boolean> {
  if (!context.runId) return false;
  const origin = await koalaUseOrigin(prisma, context);
  if (!origin?.chatScoped || origin.sourceThreadId !== threadId) return false;
  const [row] = await prisma.$queryRaw<Array<{ shared: boolean }>>`
    SELECT (EXISTS(SELECT 1 FROM koala_chats_agents WHERE "threadId"=${threadId})
      OR EXISTS(SELECT 1 FROM koala_chats_teams WHERE "threadId"=${threadId})
      OR EXISTS(SELECT 1 FROM koala_chats WHERE "threadId"=${threadId} AND "teamId" IS NOT NULL)) AS shared`;
  return row?.shared === true;
}

/** The chat's latest shared files, one per path, whichever agent wrote it last. */
export async function koalaChatStoredFiles(
  prisma: PrismaClient,
  context: AdapterContext,
  threadId: string,
  name?: string,
): Promise<Map<string, Stored>> {
  const rows = await prisma.$queryRaw<Stored[]>`
    SELECT DISTINCT ON (a.name) a.id,a.name,a.hash,a.size,a."storageKey",a."mimeType"
    FROM artifacts a JOIN runs r ON r.id=a."runId"
    JOIN koala_use_origins origin ON origin.kind='artifact' AND origin."itemId"=a.id AND origin."removedAt" IS NULL
      AND origin."sourceThreadId"=r."threadId" AND origin."sourceRunId"=r.id
      AND origin."spaceId"=a."spaceId" AND origin."botId"=r."botId" AND origin."chatScoped"
    WHERE r."threadId"=${threadId} AND a."spaceId"=${context.spaceId} AND a."groupId" IS NULL
      AND a."botId"=r."botId" AND a."userId"=r."userId" AND a.description=${KOALA_CHAT_FILE_MARK}
      AND (CAST(${name ?? null} AS text) IS NULL OR a.name=${name ?? null})
      AND EXISTS (SELECT 1 FROM runs current_work WHERE current_work.id=${context.runId ?? null}
        AND current_work."threadId"=r."threadId" AND current_work."spaceId"=a."spaceId"
        AND current_work."userId"=${context.userId} AND current_work."botId"=${context.botId ?? null})
      AND EXISTS (SELECT 1 FROM koala_levels_audience(a."spaceId",r."threadId") reader WHERE reader.person=${context.userId})
      AND NOT EXISTS (SELECT 1 FROM koala_levels_audience(a."spaceId",r."threadId") reader
        LEFT JOIN LATERAL koala_chats_access_rows(reader.person) access ON access.thread_id=r."threadId"
        WHERE access.thread_id IS NULL OR (NOT access.full_history AND a."createdAt"<koala_chats_privacy_since(a."spaceId",reader.person)))
    ORDER BY a.name,a."createdAt" DESC,a.id DESC`;
  return new Map(rows.map((row) => [row.name, row]));
}

async function readRecord(sandbox: SandboxProvider, workspace: KoalaUseFileWorkspace) {
  try {
    const bytes = await koalaUseReadFile(sandbox, workspace, RECORD, { maxBytes: 1024 * 1024 });
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record_) : {};
  } catch {
    return {};
  }
}

async function writeRecord(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  record: Record_,
) {
  await koalaUseWriteFile(
    sandbox,
    workspace,
    RECORD,
    new TextEncoder().encode(JSON.stringify(record)),
  );
}

/** The files under shared/, at most MAX_FILES, without following anything outside it. */
async function sharedFiles(sandbox: SandboxProvider, workspace: KoalaUseFileWorkspace) {
  const files: ComputerFileEntry[] = [];
  const walk = async (folder: string, depth: number) => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
    for (const entry of await koalaUseListFiles(sandbox, workspace, folder)) {
      if (files.length >= MAX_FILES) return;
      if (entry.kind === "dir") await walk(entry.path, depth + 1);
      else files.push(entry);
    }
  };
  await walk(KOALA_CHAT_SHARED, 0);
  return files;
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sameStat = (copied: Copied | undefined, entry: ComputerFileEntry) =>
  copied !== undefined &&
  copied.size === entry.size &&
  entry.modified !== undefined &&
  copied.modified === entry.modified;

/** At the first use of the computer in a turn: the chat's attachments and shared files. */
export async function koalaChatFilesDown(
  deps: KoalaChatFilesDeps,
  workspace: KoalaUseFileWorkspace,
  threadId: string,
) {
  const { context } = workspace;
  if (!(await koalaChatFilesApply(deps.prisma, context, threadId))) return { copied: 0 };
  await koalaChatAttachmentsDown(deps, workspace, threadId);
  const stored = await koalaChatStoredFiles(deps.prisma, context, threadId);
  if (!stored.size) return { copied: 0 };
  const record = await readRecord(deps.sandbox, workspace);
  const local = new Map((await sharedFiles(deps.sandbox, workspace)).map((e) => [e.path, e]));
  let copied = 0;
  let total = 0;
  for (const file of stored.values()) {
    const target = file.name;
    if (
      !target.startsWith(KOALA_CHAT_SHARED + "/") ||
      target.split("/").some((part) => !part || part === "." || part === "..") ||
      target.includes("\\") ||
      file.size < 0 ||
      file.size > ATTACHMENT_MAX_BYTES
    )
      continue;
    if (record[target]?.hash === file.hash) continue;
    const here = local.get(target);
    // A local change not yet handed back stays; the end of the turn hands it back.
    if (here && record[target] && !sameStat(record[target], here)) continue;
    if (here && !record[target]) {
      const bytes = await koalaUseReadFile(deps.sandbox, workspace, target).catch(() => null);
      if (bytes && sha256(bytes) === file.hash) {
        record[target] = { hash: file.hash, size: here.size, modified: here.modified };
        continue;
      }
      if (bytes) continue;
    }
    total += file.size;
    if (total > MAX_TOTAL_BYTES) break;
    const bytes = await deps.artifacts.get(file.storageKey, context);
    if (bytes.byteLength !== file.size || sha256(bytes) !== file.hash) continue;
    const current = (await koalaChatStoredFiles(deps.prisma, context, threadId, target)).get(
      target,
    );
    if (
      current?.id !== file.id ||
      current.hash !== file.hash ||
      current.storageKey !== file.storageKey
    )
      continue;
    await koalaUseWriteFile(deps.sandbox, workspace, target, bytes, file.id);
    record[target] = { hash: file.hash, size: bytes.byteLength };
    copied += 1;
  }
  // The time each copy got on the computer, so the end of the turn knows it is unchanged.
  for (const entry of await sharedFiles(deps.sandbox, workspace)) {
    const copiedEntry = record[entry.path];
    if (copiedEntry && copiedEntry.modified === undefined && copiedEntry.size === entry.size)
      record[entry.path] = { ...copiedEntry, modified: entry.modified };
  }
  await writeRecord(deps.sandbox, workspace, record);
  return { copied };
}

/** Recent attachments of the chat, from any person or agent of it, in this agent's folder. */
async function koalaChatAttachmentsDown(
  deps: KoalaChatFilesDeps,
  workspace: KoalaUseFileWorkspace,
  threadId: string,
) {
  const rows = await deps.prisma.$queryRaw<
    Array<{ id: string; name: string; mimeType: string; size: number }>
  >`
    SELECT a.id,a.name,a."mimeType",a.size FROM artifacts a
    WHERE a."spaceId"=${workspace.context.spaceId} AND a."groupId" IS NULL
      AND a.description IS DISTINCT FROM ${KOALA_CHAT_FILE_MARK}
      AND a."mimeType" NOT LIKE '%profile=step-screenshot%'
      AND (a."runId" IN (SELECT id FROM runs WHERE "threadId"=${threadId})
        OR a.id IN (SELECT "artifactId" FROM koala_chats_artifacts WHERE "threadId"=${threadId}))
    ORDER BY a."createdAt" DESC LIMIT ${MAX_ATTACHMENTS}`;
  const blocks = rows.map(
    (row): Extract<MessageBlock, { kind: "file" }> => ({
      kind: "file",
      artifactId: row.id,
      name: row.name,
      mimeType: row.mimeType,
      size: row.size,
    }),
  );
  if (!blocks.length) return;
  await materializeEarlierFiles({ ...deps }, blocks, {
    context: { ...workspace.context, botId: workspace.botId },
    computer: workspace.computer,
    computerMode: workspace.computerMode,
  });
}

/** At the end of a turn that used the computer: what changed in shared/ becomes the chat's. */
export async function koalaChatFilesUp(
  deps: KoalaChatFilesDeps,
  workspace: KoalaUseFileWorkspace,
  threadId: string,
) {
  const { context } = workspace;
  if (!(await koalaChatFilesApply(deps.prisma, context, threadId))) return { handed: 0 };
  const files = await sharedFiles(deps.sandbox, workspace);
  if (!files.length) return { handed: 0 };
  const stored = await koalaChatStoredFiles(deps.prisma, context, threadId);
  const record = await readRecord(deps.sandbox, workspace);
  let handed = 0;
  let total = 0;
  for (const entry of files) {
    if (sameStat(record[entry.path], entry)) continue;
    if (entry.size > ATTACHMENT_MAX_BYTES) continue;
    total += entry.size;
    if (total > MAX_TOTAL_BYTES) break;
    const bytes = await koalaUseReadFile(deps.sandbox, workspace, entry.path).catch(() => null);
    if (!bytes) continue;
    const hash = sha256(bytes);
    if (stored.get(entry.path)?.hash !== hash) {
      if (!inferAttachmentMimeType(path.posix.basename(entry.path))) {
        getLogger().info("koala chat file not handed back: type not kept", {
          "run.id": context.runId,
        });
        continue;
      }
      await attachWorkspaceFileToThread(deps, {
        spaceId: context.spaceId,
        userId: context.userId,
        botId: workspace.botId,
        runId: context.runId!,
        filePath: entry.path,
        bytes,
        operationId: `${context.operationId}:koala-chat-file:${handed}`,
        name: entry.path,
        description: KOALA_CHAT_FILE_MARK,
      });
      handed += 1;
    }
    record[entry.path] = { hash, size: entry.size, modified: entry.modified };
  }
  await writeRecord(deps.sandbox, workspace, record);
  return { handed };
}

/** Never fatal: a turn's work stands even when its files could not be shared. */
export async function koalaChatFilesSafely<T>(
  what: "down" | "up",
  runId: string | undefined,
  work: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    getLogger().warn(`koala chat files ${what} failed`, {
      "run.id": runId,
      "error.message": error instanceof Error ? error.message.slice(0, 200) : String(error),
    });
    return undefined;
  }
}

/** End of a turn: hand back shared files, when the turn used its computer. */
export async function koalaChatFilesAfterTurn(ctx: RunContext) {
  const computer = ctx.computer.lazy.ready;
  const artifacts = ctx.deps.artifacts;
  if (!computer || !artifacts) return;
  await koalaChatFilesSafely("up", ctx.runId, () =>
    koalaChatFilesUp(
      { prisma: ctx.deps.prisma, artifacts, sandbox: ctx.deps.sandbox },
      {
        prisma: ctx.deps.prisma,
        botId: ctx.bot.id,
        computerMode: ctx.computer.mode,
        computer: async () => computer,
        context: ctx.context,
      },
      ctx.thread.id,
    ),
  );
}
