import {
  koalaUseEditAudience,
  koalaUseExplicitMemoryPath,
  koalaUseNarrowAudience,
  koalaUseOrigin,
} from "@rakazo/db";
import { editMemory } from "./memory/memory-tools.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";

/** A prompt handle can address another readable chat; that never grants permission to add text. */
export async function koalaUsePrepareMemoryEdit(ctx: RunContext, request: ToolRequest) {
  if (
    !["remember", "save_shared_memory"].includes(request.name) ||
    request.args.make_common === true ||
    request.args.read_only === true ||
    typeof request.args.path !== "string" ||
    koalaUseExplicitMemoryPath(request.args.path) === undefined
  )
    return;
  const { koalaEdit: untrusted, ...args } = request.args;
  const scope = request.name === "save_shared_memory" || args.scope === "user" ? "user" : "bot";
  const snapshot = await ctx.deps.memory.read(
    { scope, path: String(args.path), ...(scope === "bot" ? { botId: ctx.bot.id } : {}) },
    ctx.context,
  );
  const doc = snapshot.documents[0];
  if (!doc) return { error: "Resource not found" };
  const audience = await koalaUseEditAudience(ctx.deps.prisma, ctx.context, {
    kind: "memory",
    id: doc.id,
    botIds: scope === "bot" ? [ctx.bot.id] : [],
  });
  const replay =
    request.nextApprovedTool === request.name
      ? (untrusted as { kind: string; id: string; version: string; lines: string[] } | undefined)
      : undefined;
  request.args = args;
  request.effectRequest = args;
  // Koala fork, attività riservata (24/11/2026): the company's document, changed from a chat
  // some member of the space cannot read. The audience rule calls that chat common and asks nothing.
  const narrow =
    scope === "user" &&
    audience.common &&
    !audience.requiresConsent &&
    !(await koalaUseOrigin(ctx.deps.prisma, ctx.context))?.chatScoped &&
    (await koalaUseNarrowAudience(ctx.deps.prisma, ctx.context));
  if (!audience.requiresConsent && !replay && !narrow) return;
  const content =
    request.name === "remember"
      ? editMemory(doc.content, String(args.content ?? ""), String(args.old_text ?? ""))
      : { content: String(args.content ?? "") };
  if ("error" in content) return content;
  const edit = replay ?? {
    kind: "memory",
    id: doc.id,
    version: doc.updatedAt!,
    lines: [doc.path, content.content],
  };
  if (
    edit.kind !== "memory" ||
    edit.id !== doc.id ||
    typeof edit.version !== "string" ||
    !Array.isArray(edit.lines)
  )
    return { error: "Resource not found" };
  request.args = { ...args, koalaEdit: edit };
  request.effectRequest = request.args;
  request.heldForApproval = true;
  request.koalaUseConsent = "edit";
  request.fleetSummary = {
    useConsent: {
      operation: "edit",
      subject: "memory",
      audience: audience.common
        ? scope === "user"
          ? { kind: "company" }
          : { kind: "agents", names: [ctx.bot.name] }
        : { kind: "chat", name: audience.title ?? "" },
      preview: edit.lines,
    },
    title: "Update this shared item?",
    lines: [
      audience.common
        ? scope === "user"
          ? "Everyone in the company will see it."
          : `Everyone who uses ${ctx.bot.name} will see it.`
        : `People who read the chat ${audience.title ?? "Chat"} will see it.`,
      ...edit.lines,
    ],
    onceOnly: true,
    completeDetail: true,
  };
}
