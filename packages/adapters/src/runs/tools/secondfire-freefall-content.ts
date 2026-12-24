import { FREEFALL_BROWSER_PATTERN, isRecord } from "@rakazo/core";
import { freefallAccess } from "@rakazo/db";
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
