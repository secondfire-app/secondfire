import { createHash } from "node:crypto";
import type { ConnectorCall } from "@secondfire/adapter-kit";
import type { OutgoingDraft } from "@secondfire/contracts";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import { bestEffort } from "@secondfire/logging";
import type { ApprovalCardOptions } from "../../../../approvals/approval-ask.js";
import type { RunContext } from "../../../assembly/run-context.js";
import type { ToolCall } from "../../run-tool-gate.js";
import { accountOf } from "../account.js";
import { appAction } from "../app-operations.js";
import { asRecord, groupEntries } from "../groups.js";
import type { Unshowable } from "../mandatory-actions.prompt.js";
import type { Draft } from "../outgoing-mail.js";
import { shownEmail } from "../outgoing-mail.js";
import type { OutgoingFile } from "./attachments.js";
import { carriedFiles, computerFiles, listed } from "./attachments.js";

type Fields = Record<string, unknown>;

/** One action of a card: the whole call, or one entry of its group as a group of its own. */
export interface Action {
  action: string;
  /** Its own arguments, as sent. */
  args: unknown;
  account?: unknown;
  /** The arguments of the call that runs only this action. */
  alone: Fields;
}

export function actionsOf(
  { name, args, connectorCall }: ToolCall,
  { batch }: Pick<ApprovalCardOptions, "batch">,
): Action[] {
  if (!batch) return [{ action: connectorCall.route?.toolName ?? name, args, alone: args }];
  const value = args[batch.items];
  const items = Array.isArray(value) ? value : [value];
  return groupEntries(batch, args).map((entry, index) => ({
    ...entry,
    // A group of one stays the same object: a connector can recognize what it was given.
    alone: items.length === 1 ? args : { ...args, [batch.items]: [items[index]] },
  }));
}

/** What decides the effect at the moment of the send, as the connector has it. */
export interface Leaving {
  account: string | undefined;
  files: readonly OutgoingFile[];
}

export interface Shown {
  /** What the card says of the account, and what the server read. */
  account?: string;
  lines: Fields;
  fingerprint: string;
  holds?: Draft;
}

/** The person can still edit these fields of a draft card, so its answer is compared for them. */
function fixed(args: Fields, editable: OutgoingDraft | undefined): Fields {
  if (!editable) return args;
  const { replyTo: _, ...keys } = editable.keys;
  const free = new Set(Object.values(keys));
  return Object.fromEntries(Object.entries(args).filter(([key]) => !free.has(key)));
}

/**
 * Everything that decides what one action does, read now, with one fingerprint of it all: the
 * operation, its arguments, the account the connector uses, the email a code stands for and the
 * files. The card is built from it, and `leaving` computes it again for the call about to leave.
 */
export async function lookAt(
  ctx: RunContext,
  call: ToolCall,
  { batch, mandatoryActions, outgoingDraft, ownCard }: ApprovalCardOptions,
  { action, args, account, alone }: Action,
  { editable, leaving }: { editable?: OutgoingDraft; leaving?: Leaving } = {},
): Promise<Shown | { problem: Unshowable }> {
  const { connectorCall } = call;
  const { route } = connectorCall;
  const own = asRecord(args) ?? {};
  const connector: ConnectorCall = {
    ...connectorCall,
    tool: route?.toolName ?? connectorCall.tool,
    args: alone,
  };
  const gateway = Boolean(batch?.approvalScope);
  const used = leaving
    ? { ref: leaving.account }
    : await accountOf(ctx, route, { action, account, gateway });
  if (used === "hidden") return { problem: "account" };
  const read = leaving
    ? undefined
    : await bestEffort("read the files of an action", computerFiles(ctx, call, connector));
  if (!leaving && !read) return { problem: "attachments" };
  const files = leaving?.files ?? read!.files;
  // Another action of the group asks for the yes: what this one does, its arguments say.
  const sends =
    mandatoryActions?.includes("send_email") &&
    (!batch || appAction(action, route?.resourceId, own) === "send_email");
  const carried = sends && read && !ownCard ? carriedFiles(own, read.paths) : [];
  if (!carried) return { problem: "attachments" };
  const email =
    sends && !outgoingDraft && !ownCard
      ? await shownEmail(ctx, {
          call: connector,
          batch,
          action,
          args: own,
          account,
          ref: used.ref,
        })
      : { lines: {} };
  if ("problem" in email) return email;
  const attached = listed([...files, ...carried]);
  const decides = [action, fixed(own, editable), used.ref ?? null, email.seen ?? null, files];
  return {
    account: used.name,
    lines: { ...(attached ? { attached_files: attached } : {}), ...email.lines },
    fingerprint: createHash("sha256").update(stableJsonValue(decides)).digest("hex"),
    holds: email.holds,
  };
}
