import { MEMORY_INDEX_PATH } from "@rakazo/contracts";
import {
  koalaUseApprovedCommon,
  koalaUseExplicitMemoryPath,
  koalaUseMemoryDraftPath,
  koalaUseNarrowAudience,
  koalaUseOrigin,
} from "@rakazo/db";
import { editMemory } from "./memory/memory-tools.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { sharedMemorySaveError } from "./tools/builtin.tool-definition.js";

type MemoryPublication = {
  kind: "memory";
  scope: "bot" | "user";
  path: string;
  content: string;
  expectedRevision: number;
};

const NEEDS_A_PERSON =
  "Not everyone in the company sees this agent: saving to the company's shared memory from here needs a person's approval, and no person started this turn. Keep it in this agent's own notes with remember. Nothing changed.";

/** Only resolved, persisted approval replay arguments may carry a prepared publication. */
function replayPublication(request: ToolRequest): MemoryPublication | undefined {
  if (request.nextApprovedTool !== request.name) return undefined;
  const value = request.args.koalaPublication as MemoryPublication | undefined;
  return value?.kind === "memory" &&
    ["bot", "user"].includes(value.scope) &&
    typeof value.path === "string" &&
    typeof value.content === "string" &&
    Number.isSafeInteger(value.expectedRevision) &&
    value.expectedRevision >= 0
    ? value
    : undefined;
}

/** Preserve a private draft before asking, and bind approval to the exact common document version. */
export async function koalaUsePreparePublication(ctx: RunContext, request: ToolRequest) {
  if (!["remember", "save_shared_memory", "save_memory"].includes(request.name)) return undefined;
  if (
    request.koalaUseConsent === "edit" ||
    request.args.read_only === true ||
    (typeof request.args.path === "string" &&
      koalaUseExplicitMemoryPath(request.args.path) !== undefined &&
      request.args.make_common !== true)
  )
    return undefined;
  const origin = await koalaUseOrigin(ctx.deps.prisma, ctx.context);
  // Koala fork, attività riservata (24/11/2026): a chat the database calls common, such as the
  // agent's activity chat, is read only by who sees the agent. When some member of the space
  // does not, writing the company's memory from there asks a person, as from a private chat.
  const toCompany = request.name === "save_shared_memory" || request.args.scope === "user";
  const narrow =
    Boolean(origin) &&
    !origin?.chatScoped &&
    toCompany &&
    (await koalaUseNarrowAudience(ctx.deps.prisma, ctx.context));
  if (!origin?.chatScoped && request.args.make_common !== true && !narrow) return undefined;
  if (!origin?.personal) return { error: narrow ? NEEDS_A_PERSON : "Resource not found" };
  const replay = replayPublication(request);
  const { koalaPublication: _untrusted, ...args } = request.args;
  if (!replay && request.name !== "save_shared_memory" && args.make_common !== true && !narrow) {
    request.args = args;
    request.effectRequest = args;
    return undefined;
  }
  let publication = replay;
  if (!publication) {
    const whole = request.name === "save_shared_memory";
    const scope = whole || narrow ? "user" : "bot";
    if (whole) {
      const invalid = sharedMemorySaveError(args);
      if (invalid) return { error: invalid };
    }
    const path = whole ? String(args.path).trim() : MEMORY_INDEX_PATH;
    const common = await koalaUseApprovedCommon(ctx.runId, () =>
      ctx.deps.memory.read(
        { scope, ...(scope === "bot" ? { botId: ctx.bot.id } : {}), path },
        ctx.context,
      ),
    );
    const existing = common.documents[0];
    const proposed = whole
      ? { content: String(args.content ?? "") }
      : editMemory(
          existing?.content ?? "",
          String(args.content ?? ""),
          String(args.old_text ?? ""),
        );
    if ("error" in proposed) return proposed;
    publication = {
      kind: "memory",
      scope,
      path,
      content: proposed.content,
      expectedRevision: existing?.revision ?? 0,
    };
    // Pending drafts stay private; denial keeps the fact as an ordinary note.
    const draftPath = koalaUseMemoryDraftPath(publication);
    const draft = await ctx.deps.memory.read(
      { scope: "bot", botId: ctx.bot.id, path: draftPath },
      ctx.context,
    );
    if (origin.chatScoped && !draft.documents.length)
      await ctx.deps.memory.commit(
        {
          scope: "bot",
          botId: ctx.bot.id,
          path: draftPath,
          content: publication.content,
          expectedRevision: 0,
          sourceRunId: ctx.runId,
          sourceThreadId: ctx.thread.id,
        },
        ctx.context,
      );
  }
  request.args = { ...args, koalaPublication: publication };
  request.effectRequest = request.args;
  request.heldForApproval = true;
  request.koalaUseConsent = "memory";
  request.fleetSummary = {
    useConsent: {
      operation: "publish",
      subject: "memory",
      audience:
        publication.scope === "user"
          ? { kind: "company" }
          : { kind: "agents", names: [ctx.bot.name] },
      preview: [publication.path, publication.content],
    },
    title: "Make this memory common?",
    lines: [
      publication.scope === "user"
        ? "Everyone in the company will see it."
        : `Everyone who uses ${ctx.bot.name} will see it.`,
      publication.path,
      publication.content,
    ],
    onceOnly: true,
    completeDetail: true,
  };
  return undefined;
}

/** The gate must have claimed a person's approved effect; policy approval cannot publish. */
export async function koalaUsePublish(ctx: RunContext, request: ToolRequest, call: ToolCall) {
  if (request.koalaUseConsent !== "memory") return undefined;
  if (call.bypassApproval || !call.claimedEffect || call.applied?.effect.status !== "approved") {
    return call.finish({ error: "This publication needs the person's approval." });
  }
  const publication = request.args.koalaPublication as MemoryPublication;
  // Re-read access after waiting for the answer. A departed reader cannot publish the draft.
  const origin = await koalaUseOrigin(ctx.deps.prisma, ctx.context);
  if (!origin?.personal) return call.finish({ error: "Resource not found" });
  const allowed = await ctx.deps.prisma.$queryRaw<Array<{ allowed: boolean }>>`
    SELECT ${ctx.thread.id} IN (SELECT koala_use_full_threads(${ctx.run.userId})) AS allowed`;
  if (allowed[0]?.allowed !== true) return call.finish({ error: "Resource not found" });
  const saved = await koalaUseApprovedCommon(ctx.runId, () =>
    ctx.deps.memory.commit(
      {
        scope: publication.scope,
        ...(publication.scope === "bot" ? { botId: ctx.bot.id } : {}),
        path: publication.path,
        content: publication.content,
        expectedRevision: publication.expectedRevision,
        sourceRunId: ctx.runId,
        sourceThreadId: ctx.thread.id,
      },
      ctx.context,
    ),
  );
  await ctx.deps.memory.remove(
    {
      scope: "bot",
      botId: ctx.bot.id,
      path: koalaUseMemoryDraftPath(publication),
    },
    ctx.context,
  );
  return call.finish({ ok: true, path: saved.path, revision: saved.revision, common: true });
}
