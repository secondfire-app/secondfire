import { UpdateTicketInput } from "@rakazo/contracts";
import type { KoalaUseEditAudience, KoalaUseEditKind } from "@rakazo/db";
import {
  KOALA_USE_PRIVATE_ASSIGNMENT,
  koalaTicketAssignee,
  koalaUseApprovedEdit,
  koalaUseEditAudience,
  koalaUseRecordWhere,
} from "@rakazo/db";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import {
  isScratchpadStatus,
  SCRATCHPAD_NOTES_MAX_LENGTH,
  SCRATCHPAD_TITLE_MAX_LENGTH,
} from "./tasks/scratchpad-tools.js";
import { getTicket } from "./tasks/ticket-tools.js";

type Edit = {
  kind: KoalaUseEditKind;
  id: string;
  version: string;
  audience: KoalaUseEditAudience;
  lines: string[];
};
const TOOLS = new Set([
  "scratchpad_update",
  "scratchpad_complete",
  "scratchpad_remove",
  "ticket_update",
]);

/** Prepare only visible, valid edits; no saved content changes before the answer. */
export async function koalaUsePrepareEdit(ctx: RunContext, request: ToolRequest) {
  if (!TOOLS.has(request.name)) return undefined;
  const { koalaEdit: untrusted, ...args } = request.args;
  const kind = request.name === "ticket_update" ? "ticket" : "scratchpad";
  const id = String(kind === "ticket" ? (args.id ?? "") : (args.itemId ?? "")).trim();
  const missing = { error: kind === "ticket" ? "Ticket not found." : "Scratchpad item not found." };
  const scope = { ...ctx.run, runId: ctx.runId };
  let version: string;
  let botIds: string[];
  let nextBotIds: string[] | undefined;
  let lines: string[];
  let addsText = false;
  let sourceBotId: string | null = null;
  if (kind === "ticket") {
    const found = await getTicket(ctx.deps, { ...scope, ref: id });
    if (!found.ticket) return missing;
    const current = found.ticket;
    sourceBotId = current.createdByBotId;
    const parsed = UpdateTicketInput.safeParse({ ...args, id, assigneeBotId: args.ownerBotId });
    if (!parsed.success) return { error: "Invalid ticket update. Nothing changed." };
    addsText =
      (parsed.data.title !== undefined && parsed.data.title !== current.title) ||
      (parsed.data.description !== undefined && parsed.data.description !== current.description);
    const proposed = {
      ...current,
      ...Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined)),
    };
    if (
      parsed.data.assigneeBotId &&
      !(await koalaTicketAssignee(ctx.deps.prisma, ctx.run, parsed.data.assigneeBotId))
    )
      return { error: "Unknown bot." };
    const assignee = proposed.assigneeBotId
      ? await ctx.deps.prisma.bot.findFirst({
          where: { id: proposed.assigneeBotId, spaceId: ctx.run.spaceId },
          select: { name: true },
        })
      : null;
    version = current.updatedAt;
    botIds = [
      ...new Set(
        [current.assigneeBotId, current.createdByBotId].filter((id): id is string => Boolean(id)),
      ),
    ];
    nextBotIds = [
      ...new Set(
        [proposed.assigneeBotId, proposed.createdByBotId].filter((id): id is string => Boolean(id)),
      ),
    ];
    lines = [
      proposed.title,
      proposed.description ?? "",
      `Status: ${proposed.status}`,
      `Priority: ${proposed.priority}`,
      `Agent: ${assignee?.name ?? ""}`,
    ];
  } else {
    const current = await ctx.deps.prisma.scratchpadItem.findFirst({
      where: {
        id,
        spaceId: ctx.run.spaceId,
        botId: ctx.bot.id,
        AND: [await koalaUseRecordWhere(ctx.deps.prisma, "scratchpad", scope)],
      },
    });
    if (!current) return missing;
    const updating = request.name === "scratchpad_update";
    const title = !updating || args.title === undefined ? current.title : String(args.title).trim();
    const notes = !updating || args.notes === undefined ? current.notes : String(args.notes).trim();
    const status =
      request.name === "scratchpad_complete" ? "done" : (args.status ?? current.status);
    if (
      !title ||
      title.length > SCRATCHPAD_TITLE_MAX_LENGTH ||
      notes.length > SCRATCHPAD_NOTES_MAX_LENGTH ||
      !isScratchpadStatus(status)
    )
      return { error: "Invalid scratchpad update. Nothing changed." };
    version = current.updatedAt.toISOString();
    addsText = title !== current.title || notes !== current.notes;
    botIds = [current.botId];
    lines = [title, notes, `Status: ${status}`];
  }
  const audience = await koalaUseEditAudience(ctx.deps.prisma, ctx.context, {
    kind,
    id,
    botIds,
    nextBotIds,
  });
  if (!audience.common && kind === "ticket" && args.ownerBotId && args.ownerBotId !== sourceBotId)
    return { error: KOALA_USE_PRIVATE_ASSIGNMENT };
  const replay =
    request.nextApprovedTool === request.name ? (untrusted as Edit | undefined) : undefined;
  request.args = args;
  request.effectRequest = args;
  if (
    (!audience.requiresConsent ||
      (audience.common && !addsText && request.name !== "scratchpad_remove")) &&
    !replay
  )
    return undefined;
  const edit: Edit = replay ?? { kind, id, version, audience, lines };
  if (
    edit.kind !== kind ||
    edit.id !== id ||
    typeof edit.version !== "string" ||
    !Array.isArray(edit.lines)
  )
    return missing;
  request.args = { ...args, koalaEdit: edit };
  request.effectRequest = request.args;
  request.heldForApproval = true;
  request.koalaUseConsent = "edit";
  const removing = request.name === "scratchpad_remove";
  request.fleetSummary = {
    useConsent: {
      operation: removing ? "delete" : "edit",
      subject: "item",
      audience: audience.common
        ? { kind: "agents", names: [ctx.bot.name] }
        : { kind: "chat", name: audience.title ?? "" },
      preview: edit.lines,
    },
    title: removing ? "Delete this shared item?" : "Update this shared item?",
    lines: [
      audience.common
        ? `Everyone who uses ${ctx.bot.name} will see it.`
        : `People who read the chat ${audience.title ?? "Chat"} will see it.`,
      ...(removing ? ["This item will be deleted."] : []),
      ...edit.lines,
    ],
    onceOnly: true,
    completeDetail: true,
  };
  return undefined;
}

/** The low-level write repeats access, audience and exact-version checks under its row lock. */
export async function koalaUseApplyEdit(
  ctx: RunContext,
  request: ToolRequest,
  call: ToolCall,
  execute: () => Promise<unknown>,
) {
  if (call.bypassApproval || !call.claimedEffect || call.applied?.effect.status !== "approved")
    return call.finish({ error: "This change needs the person's approval. Nothing changed." });
  const edit = request.args.koalaEdit as Edit;
  return koalaUseApprovedEdit(ctx.runId, edit.kind, edit.id, edit.version, execute);
}
