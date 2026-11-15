import type { Actor } from "@rakazo/contracts";
import { resolveMemoryLink } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import type { PrismaClient } from "./client.js";

/** Only explicit structured paths. Never inspect commands, content or arbitrary nested objects. */
export const MEMORY_RECEIPT_PATH_FIELDS = ["document.path", "path", "from", "to"] as const;
const MAX_PATHS = 20;
const MAX_PATH_LENGTH = 512;

export function normalizeMemoryReceiptPath(path: string): string | null {
  if (path.length > MAX_PATH_LENGTH) return null;
  // Structured paths are file names, not URLs: protect literal %, ? and # from link parsing.
  try {
    const normalized = resolveMemoryLink(
      "root.md",
      path.split("/").map(encodeURIComponent).join("/"),
    );
    return normalized && normalized.length <= MAX_PATH_LENGTH ? normalized : null;
  } catch {
    return null;
  }
}

export function memoryReceiptPaths(args: Record<string, unknown>): Array<string | null> {
  const paths = new Set<string | null>();
  function visit(value: unknown, fields: string[]) {
    if (paths.size >= MAX_PATHS) return;
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item, fields);
        if (paths.size >= MAX_PATHS) break;
      }
    } else if (!fields.length) {
      if (typeof value === "string") paths.add(normalizeMemoryReceiptPath(value));
    } else if (value && typeof value === "object" && Object.hasOwn(value, fields[0]!)) {
      visit((value as Record<string, unknown>)[fields[0]!], fields.slice(1));
    }
  }
  for (const field of MEMORY_RECEIPT_PATH_FIELDS) visit(args, field.split("."));
  return paths.size ? [...paths] : [null];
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
    const paths = memoryReceiptPaths(args);
    const run = context.runId
      ? await prisma.run.findFirst({
          where: { id: context.runId, spaceId: context.spaceId, botId: context.botId },
          select: {
            id: true,
            userId: true,
            botId: true,
            threadId: true,
            trigger: true,
            sourceMessageId: true,
            sourceMessage: { select: { id: true, threadId: true, authorUserId: true } },
            bot: { select: { id: true, name: true } },
          },
        })
      : null;
    if (context.runId && !run) throw new Error("Memory receipt run not found in its space");
    const bot =
      run?.bot ??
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
      originType: run?.trigger ?? (bot ? null : "user"),
    };
    await prisma.memoryReceipt.createMany({
      data: paths.map((path) => ({ ...snapshot, path })),
    });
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
