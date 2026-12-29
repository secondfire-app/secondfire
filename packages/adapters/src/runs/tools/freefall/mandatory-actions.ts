import type { ConnectorTool } from "@secondfire/adapter-kit";
import type { MessageBlock } from "@secondfire/contracts";
import type { batchActions, MandatoryAppAction } from "@secondfire/core";
import {
  approvalCardExpires,
  freefallOnceOnly,
  isSecondfirePilot,
  mandatoryAppAction,
  mcpCatalogApp,
  unattendedApprovalExpireAfterMs,
} from "@secondfire/core";
import { messagesFor } from "../../../mcp/secondfire-gmail.js";
import type { RunContext } from "../../assembly/run-context.js";

const mcpApp = Symbol("App at an MCP address");

/** Remembers which catalog app an MCP tool belongs to: its server chooses the tool's name. */
export function mcpAppFields(endpoint: string | null | undefined) {
  const app = mcpCatalogApp(endpoint);
  return app ? { [mcpApp]: app } : {};
}

function toolApp(tool: Partial<ConnectorTool>): string | undefined {
  const app = (tool as { [mcpApp]?: unknown })[mcpApp];
  return typeof app === "string" ? app : tool.route?.resourceId;
}

function appActions(tool: Partial<ConnectorTool>): MandatoryAppAction[] {
  const app = toolApp(tool);
  const names = [tool.name, tool.providerName, tool.previousName, tool.route?.toolName];
  const found = names.flatMap((name) => (name && mandatoryAppAction(name, app)) || []);
  // The server builds this only for a tool that sends the email it describes.
  return tool.outgoingDraft?.kind === "email" ? ["send_email", ...found] : found;
}

/**
 * The confirmations this call needs from a person in every mode: a built-in by its name, an app
 * action by what it does, and a group by each action it runs. A group with an entry that names no
 * action can hide one of them, so it needs its own.
 */
export function mandatoryActions(
  name: string,
  tool: ConnectorTool | undefined,
  batch: ReturnType<typeof batchActions> | undefined,
): readonly string[] {
  if (!isSecondfirePilot()) return [];
  if (freefallOnceOnly(name)) return [name];
  if (!tool) return [];
  if (!batch) return [...new Set(appActions(tool))];
  const app = toolApp(tool);
  const drafts = tool.batch?.outgoingDrafts ?? {};
  const found = batch.actions.flatMap((action) =>
    Object.hasOwn(drafts, action) && drafts[action]!.kind === "email"
      ? "send_email"
      : (mandatoryAppAction(action, app) ?? []),
  );
  return [...new Set(batch.complete ? found : [...found, "unidentified"])];
}

/** A page or a routine check runs its tool without asking, so it can never use one of these. */
export function runsOnlyWithConsent(tool: ConnectorTool): boolean {
  return isSecondfirePilot() && appActions(tool).length > 0;
}

/** Message ids of what a person is asked for, in `packages/i18n/secondfire/messages.json`. */
const ASKED = {
  send_email: "grbJpt",
  send_mac_message: "R8MOE-",
  paid_request: "vp8gwz",
  secret_request: "wlWNez",
  forget_secret: "3RUvWk",
  delete_email: "nJglNn",
  delete_shared_memory: "Z1z3XG",
  forget_memory: "fHMD7D",
  skill_delete: "iKFLDZ",
  remove_mcp_server: "Qm7qrR",
  unidentified: "ma0dHj",
} as const;

/**
 * What an unattended run waits for and how the wait ends, in the person's language. A card in a
 * chat stays open until answered, so it needs none.
 */
export async function waitNote(
  ctx: RunContext,
  actions: readonly string[] | undefined,
): Promise<string | undefined> {
  if (!actions?.length || !approvalCardExpires(ctx.run.trigger)) return;
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  const wait = m.kwMsME;
  const minutes = Math.round(unattendedApprovalExpireAfterMs() / 60_000);
  const [value, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, "day"]
      : minutes % 60 === 0
        ? [minutes / 60, "hour"]
        : [minutes, "minute"];
  // English is the source text, so an unchanged message is the English one.
  const time = new Intl.NumberFormat(wait.translation === wait.message ? "en" : "it", {
    style: "unit",
    unit,
    unitDisplay: "long",
  }).format(value);
  const asked = actions.flatMap((action) =>
    Object.hasOwn(ASKED, action) ? m[ASKED[action as keyof typeof ASKED]].translation : [],
  );
  return wait.translation.replace("{action}", () => asked.join(", ")).replace("{time}", () => time);
}

/** Puts the note on the card, above what the action would do. */
export function withWaitNote(note: string | undefined, block: MessageBlock): MessageBlock {
  if (!note || block.kind !== "ask") return block;
  if (!block.detail) return { ...block, detail: note, detailFormat: "text" };
  // The email layout shows its detail as the email itself; the plain one names the same people.
  const { emailEnvelope: _, ...plain } = block;
  return { ...plain, detail: `${note}\n\n${block.detail}` };
}
