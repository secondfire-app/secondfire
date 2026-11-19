import type { Actor, MemoryReceipt, MemoryReceiptOrigin, RunTrigger } from "@rakazo/contracts";
import { GROUP_MEMBER_MIN } from "@rakazo/contracts";
import { isKoalaPersonStartedRun, resolveMemoryLink } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import type { PrismaClient } from "./database/client.js";
import { Prisma } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/** The remote service omits hints on several read tools; only these tools write sheets. */
export const MEMORY_RECEIPT_WRITE_TOOLS: ReadonlySet<string> = new Set([
  "write",
  "edit",
  "delete",
  "move",
  "restore_version",
]);
/** Only explicit structured paths. Never inspect commands, content or arbitrary nested objects. */
export const MEMORY_RECEIPT_PATH_FIELDS = [
  "document.path",
  "documents[].path",
  "document",
  "from",
  "to",
] as const;
const MAX_PATHS = 20;
const MAX_PATH_LENGTH = 512;

/** A stable public origin, independent of future additions to the internal run triggers. */
export const MEMORY_RECEIPT_ORIGINS = {
  user: "person",
  routine: "routine",
  resume: "agent",
  follow_up: "agent",
  reaction: "person",
  call_end: "person",
  spawn: "agent",
  skill: "other",
  bot_message: "agent",
  webhook: "external",
  messaging: "external",
  cloud_agent: "external",
  purchase: "external",
  media: "external",
  created: "other",
  tickets: "external",
  helper: "agent",
  helper_result: "agent",
} as const satisfies Record<RunTrigger, MemoryReceiptOrigin>;

export function memoryReceiptOrigin(
  trigger: string | null,
  startedByPerson: boolean,
): MemoryReceiptOrigin {
  if ((trigger === "follow_up" || trigger === "skill") && startedByPerson) return "person";
  return Object.hasOwn(MEMORY_RECEIPT_ORIGINS, trigger ?? "")
    ? MEMORY_RECEIPT_ORIGINS[trigger as RunTrigger]
    : "other";
}

export function normalizeMemoryReceiptPath(path: string): string | null {
  if (!path || path.length > MAX_PATH_LENGTH) return null;
  // Structured paths are file names, not URLs: protect literal %, ? and # from link parsing.
  try {
    let canonical = path
      .normalize("NFC")
      .toLowerCase()
      .normalize("NFC")
      .replace(/\/+/g, "/")
      .replace(/^\//, "");
    if (!/\.mdx?$/.test(canonical)) canonical += ".md";
    // The sheet link validator accepts .md only; validate the same basename for .mdx receipts.
    const mdx = canonical.endsWith(".mdx");
    const normalized = resolveMemoryLink(
      "root.md",
      (mdx ? canonical.slice(0, -1) : canonical).split("/").map(encodeURIComponent).join("/"),
    );
    const result = normalized && (mdx ? `${normalized}x` : normalized);
    return result && result.length <= MAX_PATH_LENGTH ? result : null;
  } catch {
    return null;
  }
}

export function memoryReceiptPaths(args: Record<string, unknown>): string[] {
  const paths = new Set<string>();
  function visit(value: unknown, fields: string[]) {
    if (paths.size >= MAX_PATHS) return;
    if (!fields.length) {
      if (typeof value === "string") {
        const path = normalizeMemoryReceiptPath(value);
        if (path) paths.add(path);
      }
      return;
    }
    const [field, ...rest] = fields;
    const array = field!.endsWith("[]");
    const key = array ? field!.slice(0, -2) : field!;
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return;
    const child = (value as Record<string, unknown>)[key];
    if (array && Array.isArray(child)) {
      for (const item of child) {
        visit(item, rest);
        if (paths.size >= MAX_PATHS) break;
      }
    } else if (!array) visit(child, rest);
  }
  for (const field of MEMORY_RECEIPT_PATH_FIELDS) visit(args, field.split("."));
  return [...paths];
}

/** Exact file identity, case-insensitive but never LIKE-pattern matching for % or _. */
export async function listMemoryReceipts(prisma: PrismaClient, spaceId: string, path: string) {
  return prisma.$queryRaw<
    Array<
      Omit<MemoryReceipt, "originType" | "createdAt"> & {
        originType: string | null;
        createdAt: Date;
      }
    >
  >(Prisma.sql`
    SELECT id, "botId", "botName", "userName", "sourceAuthorName", "toolName", "startedByPerson",
      "originType", "routineName", "createdAt", "sourceThreadId", "sourceMessageId"
    FROM koala_memory_receipts
    WHERE "spaceId" = ${spaceId} AND lower(path) = lower(${path})
    ORDER BY "createdAt" DESC, id DESC LIMIT 20`);
}

/** Same targets as threads.get/messages: archived DMs, and active groups with enough active bots.
 * One SQL query also excludes helper-only and external threads that those routes cannot open. */
export async function visibleMemoryReceiptThreads(
  prisma: PrismaClient,
  spaceId: string,
  ids: string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT t.id FROM threads t
    WHERE t."spaceId" = ${spaceId} AND t.id IN (${Prisma.join(ids)})
      AND (EXISTS (SELECT 1 FROM bots b WHERE b.id = t."botId" AND b."spaceId" = ${spaceId})
        OR EXISTS (SELECT 1 FROM chat_groups g WHERE g.id = t."groupId" AND g."spaceId" = ${spaceId}
          AND g."archivedAt" IS NULL AND
            (SELECT count(*) FROM chat_group_members gm JOIN bots b ON b.id = gm."botId"
             WHERE gm."groupId" = g.id AND b."spaceId" = ${spaceId} AND b."archivedAt" IS NULL) >= ${GROUP_MEMBER_MIN}))`);
  return new Set(rows.map((row) => row.id));
}

type ReceiptContext = Pick<Actor, "spaceId" | "userId"> & { botId?: string; runId?: string };

/** Called only after the write succeeded. Receipt failure must never ask an agent to repeat it. */
export async function recordMemoryReceipts(
  prisma: PrismaClient,
  context: ReceiptContext,
  toolName: string,
  args: Record<string, unknown>,
): Promise<void> {
  try {
    if (!MEMORY_RECEIPT_WRITE_TOOLS.has(toolName)) return;
    const paths = memoryReceiptPaths(args);
    if (!paths.length) return;
    const run = context.runId
      ? await prisma.run.findFirst({
          where: { id: context.runId, spaceId: context.spaceId },
          select: {
            id: true,
            userId: true,
            botId: true,
            threadId: true,
            trigger: true,
            sourceMessageId: true,
            sourceMessage: { select: { id: true, threadId: true, authorUserId: true, role: true } },
            routine: { select: { name: true } },
            bot: { select: { id: true, name: true } },
          },
        })
      : null;
    if (context.runId && !run) throw new Error("Memory receipt run not found in its space");
    const bot =
      (run?.botId === context.botId ? run?.bot : null) ??
      (context.botId
        ? await prisma.bot.findFirst({
            where: { id: context.botId, spaceId: context.spaceId },
            select: { id: true, name: true },
          })
        : null);
    const userId = run?.userId ?? context.userId;
    const sourceAuthorId = run?.sourceMessage?.authorUserId;
    const [person, sourceAuthor] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } }),
      sourceAuthorId && sourceAuthorId !== userId
        ? prisma.user.findUnique({
            where: { id: sourceAuthorId },
            select: { id: true, name: true },
          })
        : null,
    ]);
    const snapshot = {
      spaceId: context.spaceId,
      botId: bot?.id ?? null,
      botName: bot?.name ?? null,
      userId: person?.id ?? null,
      userName: person?.name ?? null,
      sourceAuthorUserId: sourceAuthorId && sourceAuthorId !== userId ? sourceAuthorId : null,
      sourceAuthorName: sourceAuthor?.name ?? null,
      runId: run?.id ?? null,
      sourceMessageId: run?.sourceMessageId ?? null,
      sourceThreadId: run?.sourceMessage?.threadId ?? run?.threadId ?? null,
      toolName,
      originType: run?.trigger ?? (context.botId ? null : "user"),
      startedByPerson: run
        ? run.trigger === "reaction" ||
          (run.trigger === "skill" && run.sourceMessage?.role === "user") ||
          isKoalaPersonStartedRun(run.trigger, run.sourceMessage?.role === "user")
        : !context.botId,
      routineName: run?.trigger === "routine" ? (run.routine?.name ?? null) : null,
    };
    await runAsSystem("record a completed memory write regardless of requester read access", () =>
      prisma.memoryReceipt.createMany({ data: paths.map((path) => ({ ...snapshot, path })) }),
    );
  } catch (error) {
    getLogger().error("memory receipt persistence failed after successful write", error, {
      spaceId: context.spaceId,
      userId: context.userId,
      botId: context.botId,
      runId: context.runId,
      toolName,
    });
  }
}
