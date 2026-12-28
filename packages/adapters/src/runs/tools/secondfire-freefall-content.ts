import { FREEFALL_BROWSER_PATTERN, isRecord } from "@secondfire/core";
import { freefallAccess } from "@secondfire/db";
import { argumentGiven } from "../../bots/update-bot-patch.js";
import type { RunContext } from "../assembly/run-context.js";
import type { ReadKind } from "./secondfire-freefall-source.js";
import { captureFreefallRead, standardTool } from "./secondfire-freefall-source.js";

type Run = Pick<RunContext, "deps" | "runId" | "run">;

function browserWindow(result: unknown): boolean {
  const details = isRecord(result) && isRecord(result.details) ? result.details : result;
  const window = isRecord(details) ? details.activeWindow : undefined;
  if (isRecord(window) && window.browserVisible === true) return true;
  return isRecord(window) && browserApplication(window.title);
}

const browserPattern = new RegExp(FREEFALL_BROWSER_PATTERN, "i");
function browserApplication(name: unknown): boolean {
  return typeof name === "string" && browserPattern.test(name);
}

function opensUrl(uri: unknown): boolean {
  return typeof uri === "string" && URL.canParse(uri);
}

const OWN_STATE_RESULT_TOOLS = new Set([
  "ask_user",
  "get_current_location",
  // Only confirms what the bot itself sent.
  "send_email",
  "connect_app",
  // Only confirms the bot's own address.
  "claim_email_address",
  "delete_email",
  "diagnose",
  "end_call",
  "feedback",
  "generate_secret",
  // Only confirms the call was placed; what the other side said comes from read_phone_call.
  "place_call",
  "list_fleet",
  "list_secrets",
  "message_user",
  "read_history",
  "recall_memory",
  "reflect_memory",
  "remember",
  "render_plot",
  "show_products",
  "request_secret",
  "save_memory",
  "save_page",
  "delete_shared_memory",
  "suggest_team_learning",
  "schedule_cancel",
  "schedule_create",
  "schedule_list",
  "schedule_update",
  "scratchpad_add",
  "scratchpad_list",
  "scratchpad_remove",
  "scratchpad_update",
  "search_history",
  "skill_delete",
  "skill_manage",
  "skill_read",
  "task_catalog",
  "update_preferences",
  "write_file",
]);

export function pilotOutsideResult(toolName: string): boolean {
  return !OWN_STATE_RESULT_TOOLS.has(toolName);
}

export async function recordPilotResult(
  ctx: RunContext,
  call: { name: string; args: Record<string, unknown> },
  result: unknown,
) {
  if (call.name === "update_bot" && !argumentGiven(call.args.bot_id)) return;
  if (pilotOutsideResult(call.name))
    await recordFreefallRead(ctx, freefallReadKind(call.name, result, call.args), call.name);
}

// Called for every outside read, including ones without a tool name. Unknown sources
// are classified conservatively for diagnostics. They do not decide permissions.
export function freefallReadKind(
  name?: string,
  result?: unknown,
  args?: Record<string, unknown>,
): ReadKind {
  switch (name) {
    case "read_file":
    case "list_files":
    case "shell":
      return "local";
    case "computer_act":
      if (
        Array.isArray(args?.actions) &&
        args.actions.some((step) => isRecord(step) && step.kind === "focus" && opensUrl(step.uri))
      )
        return "web";
      return browserWindow(result) ? "web" : "local";
    case "computer_observe":
      return browserWindow(result) ? "web" : "local";
    case "browser_navigate":
    case "browser_snapshot":
    case "browser_run":
    case "browser_act":
    case "pilot_work":
    case "web_fetch":
    case "web_search":
      return "web";
    case "open_path":
      if (typeof args?.path === "string")
        return URL.canParse(args.path) || browserWindow(result) ? "web" : "local";
      break;
    case "launch_app":
      if (typeof args?.application === "string")
        return browserApplication(args.application) || opensUrl(args.uri) || browserWindow(result)
          ? "web"
          : "local";
      break;
  }
  return "other";
}

// These flags only advance. A fresh attempt starts without a cached value.
// Always capture the individual tool origin, even after both flags have been set.
const recorded = new WeakMap<Run, "web" | "other">();

// Never let a web read erase an earlier non-web read, including across worker retries.
export async function recordFreefallRead(
  ctx: Run,
  kind: ReadKind,
  tool?: string,
  source: "live" | "history" | "meeting" | "watched" | "incoming" = "live",
) {
  if (!freefallAccess.knownUnderPilot(ctx.run)) return;
  const activeTool = source === "live" ? captureFreefallRead(kind) : undefined;
  if (kind === "local") return;
  const previous = recorded.get(ctx);
  if (previous === "other" || previous === kind) return;
  const other = kind === "other";
  const changed = await ctx.deps.prisma.$executeRaw`
    UPDATE runs SET secondfire_external_read = true,
      secondfire_non_web_read = secondfire_non_web_read OR ${other}
    WHERE id = ${ctx.runId} AND (NOT secondfire_external_read OR
      (${other} AND NOT secondfire_non_web_read))
  `;
  if (other || !recorded.has(ctx)) recorded.set(ctx, kind);
  if (changed === 1) {
    // The usual logger attaches request identifiers. Emit only these two bounded fields.
    const category = `freefall.${source}.${kind}`;
    process.stderr.write(
      `${JSON.stringify({ category, tool: standardTool(activeTool ?? tool) })}\n`,
    );
  }
}

export async function recordIncomingFreefallRead(ctx: RunContext) {
  if (await ctx.trust.receivedOutsideMessage())
    await recordFreefallRead(ctx, "other", undefined, "incoming");
}

// A cross-origin redirect still requires a fresh confirmation, regardless of read history.
export async function freefallRedirectPending(ctx: RunContext) {
  const [run] = await ctx.deps.prisma.$queryRaw<{ redirect: boolean }[]>`
    SELECT secondfire_redirect_pending AS redirect FROM runs WHERE id = ${ctx.runId}
  `;
  return run?.redirect !== false;
}

export async function setFreefallRedirect(ctx: Run, pending: boolean) {
  await ctx.deps.prisma.$executeRaw`
    UPDATE runs SET secondfire_redirect_pending = ${pending}
    WHERE id = ${ctx.runId} AND secondfire_redirect_pending <> ${pending}
  `;
}
