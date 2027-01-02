import type { ConnectorTool } from "@secondfire/adapter-kit";
import type { MessageBlock } from "@secondfire/contracts";
import type { MandatoryAppAction } from "@secondfire/core";
import { freefallOnceOnly, isSecondfirePilot, mcpCatalogApp } from "@secondfire/core";
import { UNAVAILABLE_TOOL } from "../../../mcp/mcp-connector.tool-definition.js";
import { messagesFor } from "../../../mcp/secondfire-gmail.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { UnlistedAction } from "./app-operations.js";
import { appAction } from "./app-operations.js";
import { groupEntries, strayFields, unclearGroup } from "./groups.js";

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

type Action = MandatoryAppAction | UnlistedAction;

/**
 * One tool can carry several names. Any of them can say that it sends, deletes or pays; only the
 * one the connector runs can say that nobody needs to be asked.
 */
function toolActions(tool: Partial<ConnectorTool>, args?: unknown): Action[] {
  // The server builds this only for a tool that sends the email it describes.
  if (tool.outgoingDraft?.kind === "email") return ["send_email"];
  const runs = tool.route?.toolName ?? tool.providerName ?? tool.name;
  // It stands for a server that did not answer, and only says so.
  if (!runs || runs === UNAVAILABLE_TOOL) return [];
  // A connected server's own name can say which app it is.
  const server = /(?:^|\.)mcp__(.+?)__/i.exec(tool.name ?? "")?.[1];
  const app = [toolApp(tool), server].filter(Boolean).join(" ");
  const names = [runs, tool.providerName, tool.name, tool.previousName];
  const sure = names.flatMap((name) => (name && appAction(name, app, args)) || []);
  const said = sure.filter((action) => action !== "unlisted");
  if (said.length) return said;
  return appAction(runs, app, args) ? ["unlisted"] : [];
}

/**
 * The confirmations this call needs from a person in every mode: a built-in by its name, an app
 * action by what it does, and a group by each action it runs. A group nobody can be asked about is
 * "unidentified": the gate refuses it once it reaches the card.
 */
export function mandatoryActions(
  name: string,
  tool: ConnectorTool | undefined,
  args: Record<string, unknown>,
): readonly string[] {
  if (!isSecondfirePilot()) return [];
  if (freefallOnceOnly(name)) return [name];
  if (!tool) return [];
  const { batch } = tool;
  if (!batch) return [...new Set(toolActions(tool, args))];
  if (unclearGroup(name, batch, args)) return ["unidentified"];
  const drafts = batch.outgoingDrafts ?? {};
  // A small change is one only when nothing beside its arguments can change it.
  const stray = strayFields(batch, args);
  const found = groupEntries(batch, args).flatMap(({ action, args: own }) =>
    Object.hasOwn(drafts, action) && drafts[action]!.kind === "email"
      ? "send_email"
      : (appAction(action, toolApp(tool), stray ? undefined : own) ?? []),
  );
  return [...new Set(found)];
}

/** A page or a routine check runs its tool without asking, so it can only use one that reads. */
export function runsOnlyWithConsent(tool: ConnectorTool): boolean {
  return isSecondfirePilot() && toolActions(tool).length > 0;
}

/** Message ids of what a person is asked for, in `packages/i18n/secondfire/messages.json`. */
const ASKED = {
  send_email: "grbJpt",
  reply_business_chat: "biNGR9",
  send_mac_message: "R8MOE-",
  paid_request: "vp8gwz",
  secret_request: "wlWNez",
  forget_secret: "3RUvWk",
  delete_email: "nJglNn",
  delete_shared_memory: "Z1z3XG",
  forget_memory: "fHMD7D",
  skill_delete: "iKFLDZ",
  remove_mcp_server: "Qm7qrR",
  unlisted: "255_gc",
} as const;

/** When the wait ends, as the person's clock shows it. */
async function clock(ctx: RunContext, expiresAt: number, locale: string): Promise<string> {
  const { timezone } = (await ctx.deps.prisma.user.findUnique({
    where: { id: ctx.run.userId },
    select: { timezone: true },
  })) ?? { timezone: null };
  const format = (timeZone: string, zone?: "short") =>
    new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: zone,
    }).format(expiresAt);
  try {
    if (timezone) return format(timezone);
  } catch {
    // A zone this server does not know.
  }
  return format("UTC", "short");
}

/**
 * What an unattended run waits for and until when, in the person's language. A card in a chat stays
 * open until answered, so it needs none.
 */
export async function waitNote(
  ctx: RunContext,
  actions: readonly string[] | undefined,
  expiresAt: number | undefined,
): Promise<string | undefined> {
  if (!actions?.length || expiresAt === undefined) return;
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  const wait = m["wC9-fZ"];
  // English is the source text, so an unchanged message is the English one.
  const time = await clock(ctx, expiresAt, wait.translation === wait.message ? "en" : "it");
  const asked = actions.flatMap((action) =>
    Object.hasOwn(ASKED, action) ? m[ASKED[action as keyof typeof ASKED]].translation : [],
  );
  return wait.translation
    .replace("{action}", () => [...new Set(asked)].join(", "))
    .replace("{time}", () => time);
}

/** Puts the note on the card, above what the action would do. */
export function withWaitNote(note: string | undefined, block: MessageBlock): MessageBlock {
  if (!note || block.kind !== "ask") return block;
  if (!block.detail) return { ...block, detail: note, detailFormat: "text" };
  // The email layout shows its detail as the email itself; the plain one names the same people.
  const { emailEnvelope: _, ...plain } = block;
  return { ...plain, detail: `${note}\n\n${block.detail}` };
}
