import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import {
  HistoryReadInputSchema,
  HistorySearchInputSchema,
  MEMORY_INDEX_PATH,
} from "@rakazo/contracts";
import {
  koalaRaiseRunLevel,
  koalaUseExplicitMemoryPath,
  koalaUseOrigin,
  readHistory,
  requestKoalaMemoryCleaning,
  searchHistory,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { redactConnectorPayload } from "../../integrations/connector-safety.js";
import { koalaJohnnyTaughtContent } from "../../koala-johnny-teaching.js";
import { koalaMemoryEdit } from "../../koala-memory-room.js";
import { koalaUseSemanticReadAllowed } from "../../koala-use-semantic.js";
import { reportRecallFailure } from "../../memory/memory-failures.js";
import { MAX_RECALLED_MEMORIES } from "../../runtime/context/history-compaction.prompt.js";
import { sharedMemorySaveError } from "../../tools/builtin.tool-definition.js";
import type { RunContext } from "../assembly/run-context.js";
import { markReadOutsideContent } from "../assembly/run-context.js";
import { argsError } from "../turn/tool-args.js";
import type { ToolCall, ToolHandlers } from "./run-tool-gate.js";

/** Cross-chat history requires a surviving direct human request in this app thread. */
export function historyMyChatsAllowed(
  run: { trigger: string; threadId: string },
  source: { role: string; threadId: string } | null,
  external: boolean,
): boolean {
  return (
    !external &&
    (run.trigger === "user" || run.trigger === "follow_up") &&
    source?.role === "user" &&
    source.threadId === run.threadId
  );
}

/**
 * Models often fill optional fields they do not use with "" or null (botId: "", linkedRunId: "").
 * No history field means anything when blank, so a blank field counts as not given.
 */
export function withoutBlankFields(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(args).filter(
      ([, value]) => value !== null && !(typeof value === "string" && !value.trim()),
    ),
  );
}

async function readHistoryTool(ctx: RunContext, call: ToolCall) {
  const { deps, run } = ctx;
  const { name, args } = call;
  const crossChat =
    name === "search_history"
      ? args.scope === "my_chats"
      : typeof args.threadId === "string" &&
        args.threadId !== (ctx.source.conversationThreadId ?? run.threadId);
  // Channel or webhook text claimed mid-turn revokes the grant for the rest of the run.
  const allowMyChats =
    crossChat && ctx.source.myChatsAllowed && !(await ctx.trust.receivedOutsideMessage());
  const scope = {
    userId: ctx.source.myChatsAllowed ? run.userId : undefined,
    spaceId: run.spaceId,
    threadId: ctx.source.conversationThreadId ?? run.threadId,
    botId: run.botId,
    channelId: ctx.source.channelId,
    searchBeforeSeq: ctx.source.historySearchBeforeSeq,
    allowMyChats,
    searchAt: run.createdAt,
    ...(run.trigger === "routine" ? { ownerOnly: run.userId } : {}),
  };
  // Koala fork, agenti nella chat: an agent added to a person's chat never reads their others.
  if (crossChat && ctx.source.koalaAddedAgent)
    return call.finish({
      error:
        "You were added to this chat for one request: read only this chat (scope this_chat), never the person's other chats.",
    });
  const given = withoutBlankFields(args);
  let response: Awaited<ReturnType<typeof searchHistory | typeof readHistory>>;
  if (name === "search_history") {
    const parsed = HistorySearchInputSchema.safeParse(given);
    if (!parsed.success) return call.finish({ error: argsError(parsed.error) });
    response = await searchHistory(deps.prisma, scope, parsed.data);
  } else {
    const parsed = HistoryReadInputSchema.safeParse(given);
    if (!parsed.success) return call.finish({ error: argsError(parsed.error) });
    response = await readHistory(deps.prisma, scope, parsed.data);
  }
  const redacted = redactConnectorPayload(response, ctx.secrets);
  // Redaction can expand short synthetic credentials; never let Pi clip the JSON.
  if (Buffer.byteLength(JSON.stringify(redacted), "utf8") > 11_000) {
    return call.finish({
      untrusted: true,
      error:
        "Redacted history exceeds the response budget. Retry with limit 1 or a narrower linked run.",
    });
  }
  await koalaRaiseHistoryLevel(ctx, response, crossChat ? args.threadId : undefined);
  // Files the bot can now see are copied before its next computer tool.
  ctx.computer.copyEarlierFiles(
    response.messages.flatMap((message) =>
      (message.attachments ?? []).map((file) => ({
        kind: "file" as const,
        artifactId: file.artifactId,
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
      })),
    ),
  );
  return call.finish(redacted);
}

/**
 * Koala fork, livelli: another chat's history, and the files it lists, reach this run. The run,
 * and every later call of its chat, carries their level from now on (raised, never lowered).
 */
async function koalaRaiseHistoryLevel(
  ctx: RunContext,
  response: {
    messages: ReadonlyArray<{
      threadId?: unknown;
      attachments?: ReadonlyArray<{ artifactId: string }>;
    }>;
  },
  readThreadId: unknown,
) {
  const own = ctx.source.conversationThreadId ?? ctx.run.threadId;
  const threadIds = [
    ...(typeof readThreadId === "string" ? [readThreadId] : []),
    ...response.messages.flatMap((message) =>
      typeof message.threadId === "string" ? [message.threadId] : [],
    ),
  ].filter((id) => id !== own);
  const artifactIds = response.messages.flatMap((message) =>
    (message.attachments ?? []).map((file) => file.artifactId),
  );
  if (!threadIds.length && !artifactIds.length) return;
  await koalaRaiseRunLevel(ctx.deps.prisma, ctx.run, { artifactIds, threadIds });
}

/** Koala fork, revisione coordinatore: the oldest entries go on at the end of the archive. */
async function koalaArchiveMemory(
  ctx: RunContext,
  scope: "bot" | "user",
  path: string,
  added: string,
) {
  const where = { scope, ...(scope === "bot" ? { botId: ctx.bot.id } : {}), path };
  for (let attempt = 1; ; attempt += 1) {
    const archive = (await ctx.deps.memory.read(where, ctx.context)).documents[0];
    const before = archive?.content ?? "# Memoria precedente\n";
    // A retried save after a revision conflict archives the same lines only once.
    if (before.endsWith(added)) return;
    try {
      await ctx.deps.memory.commit(
        {
          ...where,
          content: `${before}${before.endsWith("\n") ? "" : "\n"}${added}`,
          expectedRevision: archive?.revision ?? 0,
          sourceRunId: ctx.runId,
          sourceThreadId: ctx.thread.id,
        },
        ctx.context,
      );
      return;
    } catch (error) {
      if (!(error instanceof MemoryRevisionConflictError) || attempt >= 3) throw error;
    }
  }
}

/** Memory documents, semantic memory and thread history. */
export const memoryTools: ToolHandlers = {
  async remember(ctx, call) {
    const { deps, runId, bot, thread, context, run } = ctx;
    const { args } = call;
    if (args.operations !== undefined || args.until !== undefined)
      return call.finish({ error: "Save one fact at a time with content and old_text." });
    // One document per bot keeps the size cap meaningful.
    const path =
      typeof args.path === "string" && koalaUseExplicitMemoryPath(args.path.trim()) !== undefined
        ? args.path.trim()
        : MEMORY_INDEX_PATH;
    const scope = args.scope === "user" ? "user" : "bot";
    // A concurrent save changes the revision, so re-read and apply the edit again.
    for (let attempt = 1; ; attempt += 1) {
      const snapshot = await deps.memory.read(
        { scope, ...(scope === "bot" ? { botId: bot.id } : {}), path },
        context,
      );
      const existing = snapshot.documents[0];
      if (args.read_only === true) return call.finish(existing ?? { error: "Resource not found" });
      // Koala fork, revisione coordinatore (21/11/2026): a full memory never refuses the save.
      const edit = koalaMemoryEdit(
        existing?.content ?? "",
        // Koala fork, Johnny: a memory saved in a turn of Johnny says who taught it, and when.
        await koalaJohnnyTaughtContent(ctx, "remember", String(args.content ?? "")),
        String(args.old_text ?? ""),
      );
      if ("error" in edit) return call.finish(edit);
      const { content } = edit;
      if (content === (existing?.content ?? ""))
        return call.finish({
          ok: true,
          ...(edit.alreadySaved && { alreadySaved: edit.alreadySaved }),
        });
      const done = edit.consolidate
        ? {
            ok: true,
            consolidate: edit.consolidate,
            entries: edit.entries,
            ...(edit.entriesOmitted ? { entriesOmitted: edit.entriesOmitted } : {}),
          }
        : { ok: true };
      try {
        if (edit.archive?.added)
          await koalaArchiveMemory(ctx, scope, edit.archive.path, edit.archive.added);
        const saved = await deps.memory.commit(
          {
            scope,
            ...(scope === "bot" ? { botId: bot.id } : {}),
            path,
            content,
            expectedRevision: existing?.revision ?? 0,
            sourceRunId: runId,
            sourceThreadId: thread.id,
          },
          context,
        );
        // Koala fork, memoria pulita: a document past its cap waits for the memory keeper, which
        // cleans it as the person who turned it on, if that person may read it.
        if (edit.consolidate)
          await requestKoalaMemoryCleaning(deps.prisma, {
            spaceId: ctx.run.spaceId,
            documentId: saved.id,
          }).catch((error) =>
            getLogger().warn("memory cleaning not requested", {
              reason: error instanceof Error ? error.name : "unknown",
            }),
          );
        return call.finish(edit.archive?.added ? { ...done, archived: edit.archive.path } : done);
      } catch (error) {
        if (!(error instanceof MemoryRevisionConflictError) || attempt >= 3) throw error;
      }
    }
  },
  async save_shared_memory(ctx, call) {
    const { deps, runId, thread, context } = ctx;
    const { args } = call;
    const invalid = sharedMemorySaveError(args);
    if (invalid) return call.finish({ error: invalid });
    const path = String(args.path ?? "").trim();
    // The save replaces the whole document. Pass the revision just read so a
    // concurrent edit is rejected instead of overwritten.
    const snapshot = await deps.memory.read({ scope: "user", path }, context);
    const expectedRevision = snapshot.documents[0]?.revision ?? 0;
    try {
      const saved = await deps.memory.commit(
        {
          scope: "user",
          path,
          content: String(args.content ?? ""),
          expectedRevision,
          sourceRunId: runId,
          sourceThreadId: thread.id,
        },
        context,
      );
      return call.finish({ ok: true, path: saved.path, revision: saved.revision });
    } catch (error) {
      if (error instanceof MemoryRevisionConflictError)
        return call.finish({ error: error.message });
      throw error;
    }
  },
  async delete_shared_memory(_ctx, call) {
    // Refuse even a forced or preassembled call, before reading any memory.
    return call.finish({
      error:
        "Gli agenti non possono cancellare un intero documento condiviso. La cancellazione richiede una decisione di una persona.",
    });
  },
  async recall_memory(ctx, call) {
    const { bot, thread, context } = ctx;
    const { args } = call;
    if (!(await koalaUseSemanticReadAllowed(ctx.deps.prisma, context, ctx.memory.semantic!)))
      return { ok: true, value: [] };
    const response = await ctx.memory.semantic!.recall(
      {
        query: String(args.query ?? ""),
        scope: ctx.memory.scope!,
        botId: bot.id,
        ...(thread.historyCompactedUpToSeq == null
          ? {}
          : { historyGeneration: thread.historyCompactionGeneration }),
        limit: MAX_RECALLED_MEMORIES,
      },
      context,
    );
    if (!response.ok) reportRecallFailure(response);
    // All recalled knowledge is derived data; an omitted provider marker cannot certify it.
    if (response.ok && response.value.length > 0) {
      await markReadOutsideContent(ctx, response.value);
    }
    return response;
  },
  async reflect_memory(ctx, call) {
    const { bot, context } = ctx;
    const { args } = call;
    if (!ctx.memory.semantic?.reflect) {
      return { error: "This memory provider cannot answer questions from memory." };
    }
    if (!(await koalaUseSemanticReadAllowed(ctx.deps.prisma, context, ctx.memory.semantic)))
      return {
        error:
          "This provider cannot safely reflect on a private question. Use the chat's local memories.",
      };
    const response = await ctx.memory.semantic.reflect(
      { query: String(args.query ?? ""), botId: bot.id, scope: ctx.memory.scope! },
      context,
    );
    if (!response.ok) return response;
    const text = response.value.trim();
    // Reflection is provider-generated prose; it cannot attest that its answer is clean.
    if (text) await markReadOutsideContent(ctx, text);
    return { ok: true, value: text || "No relevant memories." };
  },
  search_history: readHistoryTool,
  read_history: readHistoryTool,
  async save_memory(ctx, call) {
    if ((await koalaUseOrigin(ctx.deps.prisma, ctx.context))?.chatScoped) {
      return memoryTools.remember!(ctx, call);
    }
    const { bot, context } = ctx;
    const { args } = call;
    return call.finish(
      await ctx.memory.semantic!.save(
        {
          content: await koalaJohnnyTaughtContent(ctx, "save_memory", String(args.content ?? "")),
          scope: ctx.memory.scope!,
          botId: bot.id,
          source: { kind: "durable" },
        },
        context,
      ),
    );
  },
  async forget_memory(ctx, call) {
    if ((await koalaUseOrigin(ctx.deps.prisma, ctx.context))?.chatScoped) {
      return call.finish({
        error:
          'Nothing changed. Tell the person to forget common memory from "Agent activity" or a chat shared with the whole company; a private forgetting reason must stay in this chat.',
      });
    }
    const { bot, context } = ctx;
    const { args } = call;
    if (!ctx.memory.semantic?.forget) {
      return call.finish({
        error: "This memory provider does not support forgetting individual facts.",
      });
    }
    return call.finish(
      await ctx.memory.semantic.forget(
        {
          id: String(args.id ?? ""),
          scope: ctx.memory.scope!,
          botId: bot.id,
          ...(typeof args.entity === "string" && args.entity.trim()
            ? { entity: args.entity.trim() }
            : {}),
          ...(typeof args.reason === "string" && args.reason.trim()
            ? { reason: args.reason.trim() }
            : {}),
        },
        context,
      ),
    );
  },
};
