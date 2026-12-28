import {
  freefallOnceOnly,
  isFreefallEnabled,
  isFreefallProposedAction,
  isRecord,
  SECONDFIRE_FREEFALL_READ_ONLY_TOOLS,
} from "@secondfire/core";
import { freefallAccess } from "@secondfire/db";
import { DEV_SANDBOX_TOOL } from "../../../computers/dev-sandboxes/dev-sandbox.tool-definition.js";
import { sandboxKindCapabilities } from "../../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import { loginFill } from "./login.js";
import { pilotRefusal } from "./pilot-choice.js";
import {
  ENGINE_STOPPED,
  INVALID_ASSIGNMENT,
  PRIVATE_REQUIRED,
} from "./secondfire-engine.prompt.js";

const { assignments, enrollment, isBotOwnComputer } = freefallAccess;

export function privateRun(ctx: RunContext) {
  const { stored, mode, kind } = ctx.computer;
  return (
    mode === "dedicated" &&
    stored?.scope === "dedicated" &&
    stored.homeKey === ctx.run.botId &&
    !sandboxKindCapabilities(kind).runsOnUserMachine &&
    isBotOwnComputer(ctx.deps.prisma, ctx.run, stored.id, kind)
  );
}

// A normal tree, title, download list or provider error can expose unrelated sections.
// Rebuild both the model text and the stored details from approved controls only.
export async function navigationSnapshot(
  ctx: RunContext,
  read: () => ReturnType<RunContext["providers"]["browser"]["snapshot"]>,
): ReturnType<RunContext["providers"]["browser"]["snapshot"]> {
  const target = freefallAccess.enrollment(ctx.run);
  const blocked = { url: "", title: "", tree: "", elements: [], error: ENGINE_STOPPED };
  if (target === false) return blocked;
  if (target?.screen) {
    // These are destinations from operator settings, never controls read from a canvas.
    const elements = target.screen.titles.map((name, i) => ({
      name,
      ref: `e${i + 1}`,
      role: "link",
      topLevel: true,
    }));
    return {
      url: target.site,
      title: "",
      elements,
      tree: elements.map(({ name, ref }) => `link "${name}" [ref=${ref}]`).join("\n"),
    };
  }
  if (!target?.navigation) return read();
  const { path, sections } = target.navigation;
  try {
    const view = await read();
    if (
      view.loading ||
      view.error ||
      view.dialog ||
      view.fallback ||
      view.url !== target.site + path
    )
      return blocked;
    const elements = view.elements.flatMap(({ ref, role, name, topLevel }) =>
      topLevel === true &&
      /^e\d{1,10}$/.test(ref) &&
      ["link", "menuitem", "tab"].includes(role) &&
      sections.some((section) => section.label === name)
        ? [{ ref, role, name, topLevel }]
        : [],
    );
    if (
      !elements.length ||
      new Set(elements.map((item) => item.name)).size !== elements.length ||
      new Set(elements.map((item) => item.ref)).size !== elements.length
    )
      return blocked;
    const tree = elements.map(({ ref, role, name }) => `${role} "${name}" [ref=${ref}]`).join("\n");
    return { url: view.url, title: "", tree, elements };
  } catch {
    ctx.context.signal.throwIfAborted();
    return blocked;
  }
}

export function navigationClicks(
  args: Record<string, unknown>,
): args is { actions: { kind: "click"; ref: string }[] } {
  return (
    Object.keys(args).length === 1 &&
    Array.isArray(args.actions) &&
    args.actions.length > 0 &&
    args.actions.length <= 8 &&
    args.actions.every(
      (action) =>
        isRecord(action) &&
        action.kind === "click" &&
        typeof action.ref === "string" &&
        Object.keys(action).length === 2,
    )
  );
}

// Run before tool preparation: snapshot and shell can both read a shared browser
// without asking for a page action. A tool grant never bypasses this check.
export async function computerRefusal(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  computerTools: ReadonlySet<string>,
) {
  const rows = assignments();
  if (!rows || (isFreefallEnabled() && !assignments(process.env.SECONDFIRE_FREEFALL_BOTS ?? "")))
    return refusal("freefall_invalid_assignment", INVALID_ASSIGNMENT);
  // Stop turns a Pilot computer off, so a bot under its rules changes only a Docker computer of its own.
  // Elsewhere it reads, with Pilot on or off; reading comes before the Pilot check.
  const sharedRead =
    !freefallOnceOnly(name) &&
    (computerTools.has(name) || isFreefallProposedAction(name, args)) &&
    (await freefallAccess.underPilot(ctx.deps.prisma, ctx.run)) &&
    !(ctx.computer.kind === "docker" && (await privateRun(ctx)));
  if (sharedRead && !SECONDFIRE_FREEFALL_READ_ONLY_TOOLS.has(name))
    return refusal("freefall_private_required", PRIVATE_REQUIRED);
  const pilot = await pilotRefusal(ctx, name, args, computerTools, !sharedRead);
  if (pilot) return pilot;
  if (!rows.length) return;
  const owner = ctx.run;
  // Check before connector resolution, even for a connector shadowing a builtin.
  const target = enrollment(owner);
  if (target === false) return refusal("freefall_invalid_assignment", INVALID_ASSIGNMENT);
  if (target?.screen && ctx.run.trigger === "routine")
    return refusal("freefall_stopped", ENGINE_STOPPED);
  if (target?.navigation || target?.screen) {
    const allowed =
      name === "browser_snapshot" ||
      (name === "browser_act" &&
        (ctx.tools.approvedReplays.nextToolName() === name ||
          navigationClicks(args) ||
          (target.screen && loginFill(args)?.name === target.screen.readOnlyLogin.name)));
    if (!allowed || ctx.tools.connector.has(name))
      return refusal("freefall_stopped", ENGINE_STOPPED);
  }
  if (!computerTools.has(name) && !isFreefallProposedAction(name, args)) return;
  // A native sandbox and the local desktop share an OS account across spaces.
  if (
    rows.some((row) => row.deviceId === "this-computer") &&
    sandboxKindCapabilities(ctx.computer.kind).runsOnUserMachine
  )
    return refusal("freefall_stopped", ENGINE_STOPPED);
  if (!rows.some((row) => row.spaceId === owner.spaceId)) return;
  if (target?.deviceId) return refusal("freefall_stopped", ENGINE_STOPPED);
  const { stored } = ctx.computer;
  const db = ctx.deps.prisma;
  if (target) {
    if (
      !isFreefallEnabled() ||
      ctx.bot.id !== owner.botId ||
      ctx.context.botId !== owner.botId ||
      ctx.context.spaceId !== owner.spaceId ||
      ctx.context.userId !== owner.userId ||
      ctx.context.runId !== ctx.runId
    )
      return refusal("freefall_stopped", ENGINE_STOPPED);
    if (sharedRead || (ctx.computer.kind === "docker" && (await privateRun(ctx)))) {
      // A site can echo a submission in pixels even after navigation. Only
      // redacted browser snapshots are suitable for an enrolled bot.
      if (name === "computer_observe" || (name === "attach_file" && args.screenshot === true))
        return refusal("freefall_stopped", ENGINE_STOPPED);
      if (name === DEV_SANDBOX_TOOL) return refusal("freefall_stopped", ENGINE_STOPPED);
      return;
    }
  } else if (
    stored &&
    (await freefallAccess.unassignedComputer(db, owner.spaceId, stored.id, stored.homeKey))
  )
    return;
  return refusal("freefall_private_required", PRIVATE_REQUIRED);
}
