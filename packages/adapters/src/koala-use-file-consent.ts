import { createHash } from "node:crypto";
import { koalaUseApprovedEdit, koalaUseOrigin } from "@rakazo/db";
import type { KoalaUseFileWorkspace } from "./koala-use-files.js";
import { koalaUseFileChange, koalaUseWriteFile } from "./koala-use-files.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { textContentArg } from "./runs/turn/tool-text.js";

export function koalaUseRunFiles(ctx: RunContext): KoalaUseFileWorkspace {
  return {
    prisma: ctx.deps.prisma,
    botId: ctx.bot.id,
    computerMode: ctx.computer.mode,
    computer: () => ctx.computer.get("tool", "write_file"),
    context: ctx.context,
  };
}
type FileEdit = {
  id: string;
  path: string;
  version: string;
  content: string;
  common: boolean;
  title: string | null;
};
export async function koalaUsePrepareFile(ctx: RunContext, request: ToolRequest) {
  if (request.name !== "write_file") return undefined;
  const { koalaFile: untrusted, ...args } = request.args;
  request.args = args;
  request.effectRequest = args;
  const origin = await koalaUseOrigin(ctx.deps.prisma, ctx.context);
  if (!origin?.chatScoped) return undefined;
  const workspace = koalaUseRunFiles(ctx);
  const requested = String(args.path ?? "notes/result.txt");
  const change = await koalaUseFileChange(ctx.deps.sandbox, workspace, requested);
  const replay =
    request.nextApprovedTool === request.name ? (untrusted as FileEdit | undefined) : undefined;
  if (!change.requiresConsent && !replay) return undefined;
  const edit = replay ?? {
    id: change.id,
    path: requested,
    version: change.version,
    content: textContentArg(args.content, ""),
    common: change.audience.common,
    title: change.audience.title,
  };
  if (
    edit.id !== change.id ||
    edit.path !== requested ||
    typeof edit.version !== "string" ||
    typeof edit.content !== "string"
  )
    return { error: "File not found" };
  if (!replay && change.version === "absent" && change.target.common) {
    const digest = createHash("sha256").update(JSON.stringify(edit)).digest("hex");
    // A new publication remains as a chat-owned draft after denial; edits never create a copy.
    await koalaUseWriteFile(
      ctx.deps.sandbox,
      workspace,
      `publication-${digest}.txt`,
      new TextEncoder().encode(edit.content),
    );
  }
  request.args = { ...args, content: edit.content, koalaFile: edit };
  request.effectRequest = request.args;
  request.heldForApproval = true;
  request.koalaUseConsent = "file";
  // Team computers expose common paths through shared/ and bots/ to other agents too.
  const company = edit.common && ctx.computer.mode === "team";
  request.fleetSummary = {
    useConsent: {
      operation: edit.common ? "publish" : "edit",
      subject: "file",
      audience: company
        ? { kind: "company" }
        : edit.common
          ? { kind: "agents", names: [ctx.bot.name] }
          : { kind: "chat", name: edit.title ?? "" },
      preview: [edit.path, edit.content],
    },
    title: edit.common ? "Make this file common?" : "Update this shared file?",
    lines: [
      company
        ? "Everyone in the company will see it."
        : edit.common
          ? `Everyone who uses ${ctx.bot.name} will see it.`
          : `People who read the chat ${edit.title ?? "Chat"} will see it.`,
      edit.path,
      edit.content,
    ],
    onceOnly: true,
    completeDetail: true,
  };
  return undefined;
}
export function koalaUseApplyFile(
  ctx: RunContext,
  request: ToolRequest,
  call: ToolCall,
  execute: () => Promise<unknown>,
) {
  if (call.bypassApproval || !call.claimedEffect || call.applied?.effect.status !== "approved")
    return call.finish({ error: "This change needs the person's approval. Nothing changed." });
  const edit = request.args.koalaFile as FileEdit;
  return koalaUseApprovedEdit(ctx.runId, "file", edit.id, edit.version, execute);
}
