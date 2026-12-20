import { FREEFALL_BROWSER_PATTERN, isFreefallEnabled, isRecord } from "@rakazo/core";
import type { RunContext } from "../assembly/run-context.js";

type Run = Pick<RunContext, "deps" | "runId">;
type Read = "local" | "web" | "other";

function browserWindow(result: unknown): boolean {
  const details = isRecord(result) && isRecord(result.details) ? result.details : result;
  const window = isRecord(details) ? details.activeWindow : undefined;
  if (isRecord(window) && window.browserVisible === true) return true;
  if (typeof result === "string" && /"browserVisible"\s*:\s*true/.test(result)) return true;
  // Older providers and replayed screenshots may carry only the window title in the text.
  return browserApplication(isRecord(window) ? window.title : result);
}

const browserPattern = new RegExp(FREEFALL_BROWSER_PATTERN, "i");
function browserApplication(name: unknown): boolean {
  return typeof name === "string" && browserPattern.test(name);
}

function opensUrl(uri: unknown): boolean {
  return typeof uri === "string" && URL.canParse(uri);
}

// Called for every outside read, including ones without a tool name. Unknown sources
// always block both kinds of standing permission. Only the bot's own tools can be local.
export function freefallReadKind(
  name?: string,
  result?: unknown,
  args?: Record<string, unknown>,
): Read {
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

// Never let a web read erase an earlier non-web read, including across worker retries.
export async function recordFreefallRead(ctx: Run, kind: Read) {
  if (!isFreefallEnabled() || kind === "local") return;
  const other = kind === "other";
  await ctx.deps.prisma.$executeRaw`
    UPDATE runs SET secondfire_external_read = true,
      secondfire_non_web_read = secondfire_non_web_read OR ${other}
    WHERE id = ${ctx.runId} AND (NOT secondfire_external_read OR
      (${other} AND NOT secondfire_non_web_read))
  `;
}

export async function freefallReadState(ctx: RunContext, browser: boolean) {
  if (await ctx.trust.receivedOutsideMessage()) {
    await recordFreefallRead(ctx, "other");
    return "external";
  }
  const [run] = await ctx.deps.prisma.$queryRaw<
    { external: boolean; other: boolean; redirect: boolean }[]
  >`
    SELECT secondfire_external_read AS external, secondfire_non_web_read AS other,
      secondfire_redirect_pending AS redirect FROM runs WHERE id = ${ctx.runId}
  `;
  if (run?.other !== false || (!browser && run.external !== false)) return "external";
  return run.redirect ? "redirect" : "allowed";
}

export async function setFreefallRedirect(ctx: Run, pending: boolean) {
  await ctx.deps.prisma.$executeRaw`
    UPDATE runs SET secondfire_redirect_pending = ${pending}
    WHERE id = ${ctx.runId} AND secondfire_redirect_pending <> ${pending}
  `;
}
