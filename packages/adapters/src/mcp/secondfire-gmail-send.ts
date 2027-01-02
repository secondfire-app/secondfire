import type { ConnectorTool } from "@secondfire/adapter-kit";
import type { Actor, HomeMailRevision, MessageBlock } from "@secondfire/contracts";
import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import {
  ClientError,
  formatFileSize,
  isRecord,
  isSecondfirePilot,
  redactSecrets,
} from "@secondfire/core";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import type { PrismaClient } from "@secondfire/db";
import { availableInSpace } from "@secondfire/db";
import { markCardText } from "../approvals/approval-ask.js";
import {
  approvalRequestRoute,
  approvalRoutesMatch,
  boundDirectApprovalDetails,
  catalogApprovalDetails,
  catalogApprovalInnerArgs,
  catalogIdForRoute,
} from "../approvals/approval-effect.js";
import { mcpAccount } from "../integrations/secondfire-connected-source.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { fingerprintOf } from "../runs/tools/freefall/confirmed/fingerprint.js";
import { isGmail, messagesFor } from "./secondfire-gmail.js";

type Args = Record<string, unknown>;
const gmailSend = Symbol("Gmail send");
export function isGmailSend(endpoint: string | null | undefined, name: string) {
  return name === "send_message" && isGmail(URL.parse(endpoint ?? "")?.origin);
}

export function gmailSendFields(endpoint: string | null | undefined, name: string) {
  return isGmailSend(endpoint, name)
    ? { [gmailSend]: true, explicitApproval: true, readOnly: false }
    : {};
}

export function needsGmailReview(tool?: Partial<ConnectorTool>) {
  return !!tool && gmailSend in tool;
}

function savedSend(request: unknown) {
  const route = approvalRequestRoute(request, CATALOG_APPROVAL_TOOL);
  if (!route || !("gmailConfirmation" in route) || route.gmailConfirmation !== true) return;
  const catalog = catalogApprovalDetails(request, CATALOG_APPROVAL_TOOL);
  const args = catalog
    ? catalogApprovalInnerArgs(catalog)
    : boundDirectApprovalDetails(request, CATALOG_APPROVAL_TOOL)?.args;
  if (!args) return;
  const original = "homeOriginal" in route ? route.homeOriginal : undefined;
  if (
    original !== undefined &&
    (!isRecord(original) ||
      typeof original.subject !== "string" ||
      typeof original.body !== "string" ||
      !headers(original.to))
  )
    return;
  return { route, args, original };
}

/** The saved turn can still contain the original text. Restore only a correction made on the
 * server, for precisely that turn. A different tool argument, including a file, still retires it. */
function matchesTurn(saved: NonNullable<ReturnType<typeof savedSend>>, turn: Args) {
  const value = stableJsonValue(turn);
  if (stableJsonValue(saved.args) === value) return true;
  if (!saved.original) return false;
  const { to, subject, body } = saved.original;
  return stableJsonValue({ ...saved.args, to, subject, body }) === value;
}

/** Tell the bot which parts of its proposal differ from the approved version, without
 * copying the recipient, the owner's words or any file into the result. */
export function reportMailEdits(request: unknown, result: unknown) {
  if (!isRecord(result) || "error" in result || result.isError) return result;
  const saved = savedSend(request);
  if (!saved?.original) return result;
  const { args, original } = saved;
  const fields = ["to", "subject", "body"].filter(
    (field) => stableJsonValue(original[field]) !== stableJsonValue(args[field]),
  );
  return fields.length ? { ...result, emailFieldsChangedByUser: fields } : result;
}

// Other connectors restore the old arguments on replay. A changed Gmail message needs a new card.
export async function retireChangedSend(
  ctx: RunContext,
  name: string,
  args: Args,
  catalog: boolean,
) {
  const queue = ctx.tools.approvedReplays;
  const previous = savedSend(queue.nextRequest());
  if (!previous) return;
  const next = queue.nextToolName();
  const key = queue.nextIdempotencyKey();
  if (!next || !key || (!catalog && next !== name)) return;
  const current = catalog ? args.arguments : args;
  const sameTarget = !catalog || args.id === catalogIdForRoute(previous.route);
  if (sameTarget && isRecord(current) && matchesTurn(previous, current)) return;
  const { claimEffect, completeEffect } = await import("../runs/lifecycle/run-effects.js");
  const row = await ctx.deps.prisma.externalEffect.findUnique({ where: { idempotencyKey: key } });
  if (
    !row ||
    row.runId !== ctx.runId ||
    !(await claimEffect(ctx.deps, ctx.runId, row.id, "approved"))
  )
    throw await confirmationRequired();
  if (
    !(await completeEffect(ctx.deps.prisma, row.id, "executing", {
      sent: false,
      reason: "changed",
    }))
  )
    throw await confirmationRequired();
  queue.take(next);
}

// Do not accept a newly introduced message format until the card can display it.
const reviewedFields = new Set([
  "to",
  "cc",
  "bcc",
  "subject",
  "body",
  "htmlBody",
  "attachments",
  "replyThreadId",
  "replyToMessageId",
  "includeSignature",
  "draftId",
]);

const headers = (value: unknown) => {
  const values = Array.isArray(value) ? value : [value];
  if (!values.every((v) => typeof v === "string" && !/[\r\n]/.test(v))) return;
  return values.join(", ");
};

/** A file's name, with its size when the arguments carry the file itself. */
function withSize(item: Record<string, unknown>) {
  const name = String(item.filename ?? item.fileName);
  if (!isSecondfirePilot() || typeof item.data !== "string") return name;
  return `${name} (${formatFileSize(Buffer.byteLength(item.data, "base64url"))})`;
}

function mailFields(args: Args, m: Awaited<ReturnType<typeof messagesFor>>) {
  const { replyThreadId, replyToMessageId } = args;
  const to = headers(args.to ?? []),
    cc = headers(args.cc ?? []),
    bcc = headers(args.bcc ?? []);
  const { subject = "", body = "", htmlBody = "", attachments = [] } = args;
  if (
    [replyThreadId, replyToMessageId].some(
      (id) => id !== undefined && (typeof id !== "string" || !id.trim() || /[\r\n]/.test(id)),
    ) ||
    Object.keys(args).some((key) => !reviewedFields.has(key)) ||
    args.draftId ||
    args.includeSignature ||
    to === undefined ||
    cc === undefined ||
    bcc === undefined ||
    !(to || cc || bcc) ||
    typeof subject !== "string" ||
    /[\r\n]/.test(subject) ||
    typeof body !== "string" ||
    typeof htmlBody !== "string" ||
    !Array.isArray(attachments)
  )
    return;
  const files = attachments.map((item) =>
    isRecord(item) ? (item.filename ?? item.fileName) : undefined,
  );
  if (files.some((file) => typeof file !== "string" || !file.trim() || /[\r\n]/.test(file))) return;
  const lines = [
    (replyThreadId || replyToMessageId) && m.exLugd.translation,
    replyThreadId && `${m._z8kVt.translation}: ${replyThreadId}`,
    replyToMessageId && `${m["5sZaM4"].translation}: ${replyToMessageId}`,
    to && `${m.Mzc75O.translation}: ${to}`,
    cc && `${m.vjFihW.translation}: ${cc}`,
    bcc && `${m["2wJb1y"].translation}: ${bcc}`,
    `${m.loo4Ol.translation}: ${subject}`,
    files.length && `${m.JXGkBy.translation}: ${attachments.map(withSize).join(", ")}`,
    `\n${m.O8yRkP.translation}\n${body}`,
    htmlBody && `\n${m.XsZbZl.translation}\n${htmlBody}`,
  ];
  return {
    detail: lines.filter(Boolean).join("\n"),
    to,
    cc,
    bcc,
    subject,
    body,
    attachments,
    reply: Boolean(replyThreadId || replyToMessageId),
    html: Boolean(htmlBody),
  };
}

/** Only fields the owner can correct. Never accept a tool, route or attachment from the client. */
export function correctMail(
  request: unknown,
  { subject, body, address }: Pick<HomeMailRevision, "subject" | "body" | "address">,
  messages: Awaited<ReturnType<typeof messagesFor>>,
) {
  const next = structuredClone(request);
  const saved = savedSend(next);
  if (!saved || !subject.trim() || !body.trim() || /\p{Bidi_Control}/u.test(subject + body)) return;
  const { args, route, original } = saved;
  const before = mailFields(args, messages);
  if (
    !before ||
    before.html ||
    before.reply ||
    before.cc ||
    before.bcc ||
    !before.to ||
    (address && before.attachments.length > 0)
  )
    return;
  if (subject === before.subject && body === before.body && (!address || address === before.to))
    return;
  if (!original)
    Object.assign(route, {
      homeOriginal: { to: args.to, subject: args.subject, body: args.body },
    });
  if (address) args.to = Array.isArray(args.to) ? [address] : address;
  args.subject = subject;
  args.body = body;
  const after = mailFields(args, messages);
  if (after) return { request: next, detail: after.detail, before: before.detail };
}

/** The fingerprint of a saved send, as its card keeps it and as the call that leaves has it. */
export function mailFingerprint(request: unknown) {
  const saved = savedSend(request);
  if (!saved) return;
  const { route, args } = saved;
  const { resourceId, resourceRevision, toolName } = route;
  return fingerprintOf({ action: toolName, args, ref: mcpAccount(resourceId, resourceRevision) });
}

/** Flattening an address array into its display string must not hide another recipient. */
export function singleMailbox(request: unknown) {
  const saved = savedSend(request);
  if (!saved) return false;
  const { to, cc, bcc } = saved.args;
  const empty = (field: unknown) =>
    field === undefined || field === "" || (Array.isArray(field) && field.length === 0);
  return (!Array.isArray(to) || to.length === 1) && empty(cc) && empty(bcc);
}

export function originalMail(request: unknown) {
  const original = savedSend(request)?.original;
  if (!original) return;
  const { to, subject, body } = original;
  if (typeof subject === "string" && typeof body === "string")
    return { to: headers(to)!, subject, body };
}

/** An exact replay-only send. Refuse a different account, revision, or displayed proposal. */
export async function savedMailForReview(
  prisma: Pick<PrismaClient, "user" | "mcpServer">,
  actor: Pick<Actor, "userId" | "spaceId">,
  botId: string,
  request: unknown,
  detail: string,
) {
  const saved = savedSend(request);
  if (!saved) return;
  const { route, args } = saved;
  if (
    route.connectorId !== "mcp" ||
    route.toolName !== "send_message" ||
    typeof route.resourceRevision !== "number"
  )
    return;
  const { spaceId, userId } = actor;
  const server = await prisma.mcpServer.findFirst({
    where: {
      ...availableInSpace(actor),
      id: route.resourceId,
      enabled: true,
      revision: route.resourceRevision,
      AND: [{ OR: [{ allBots: true }, { assignments: { some: { spaceId, userId, botId } } }] }],
    },
    select: { endpoint: true, name: true },
  });
  if (!server || !isGmailSend(server.endpoint, route.toolName)) return;
  const review = mailFields(args, await messagesFor({ prisma, userId }));
  if (!review) return;
  // The card was saved with its marks drawn as codes, and a routine's card starts with what the
  // work waits for and until when (`withWaitNote`).
  const shown = [review.detail, markCardText(review.detail)];
  if (shown.some((text) => detail === text || detail.endsWith(`\n\n${text}`)))
    return { ...review, account: server.name };
}

export async function gmailReview(ctx: RunContext, args: Args, request: unknown) {
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  if (
    !ctx.source.ownerStartedRun ||
    ctx.source.messagingChannelRun ||
    ctx.thread.groupId ||
    !["user", "follow_up", "routine"].includes(ctx.run.trigger)
  )
    return { error: m.x9ZQEF.translation };
  const invalid = { error: m["3Fs4Ph"].translation };
  const route = approvalRequestRoute(request, CATALOG_APPROVAL_TOOL);
  if (route?.toolName !== "send_message") return invalid;
  const server = await ctx.deps.prisma.mcpServer.findUnique({
    where: { id: route.resourceId },
    select: { userId: true },
  });
  if (!server?.userId || server.userId !== ctx.run.userId) return { error: m.nBpAyt.translation };
  const review = mailFields(args, m);
  if (!review) return invalid;
  const { detail } = review;
  if (redactSecrets(detail, ctx.secrets) !== detail) return invalid;
  Object.assign(route, { gmailConfirmation: true });
  return {
    card: (approvalEffectId: string): Extract<MessageBlock, { kind: "ask" }> => ({
      kind: "ask",
      approvalEffectId,
      status: "pending",
      detailFormat: "text",
      detail,
      text: ctx.run.trigger === "routine" ? m.HOTp5C.translation : m.RXly2o.translation,
      actions: [
        { id: "allow", label: m.pPk8f4.translation },
        { id: "deny", label: m["6K9o3s"].translation },
      ],
    }),
  };
}

// Only an atomic claim of a human-approved effect can issue this in-process, single-use grant.
const confirmed = new WeakMap<Args, string>();
export async function confirmSend(args: Args, saved: unknown, live: unknown) {
  const approved = savedSend(saved);
  const content = stableJsonValue(args);
  if (
    !approved ||
    !approvalRoutesMatch(approved.route, approvalRequestRoute(live, CATALOG_APPROVAL_TOOL)) ||
    stableJsonValue(approved.args) !== content
  )
    return { error: (await confirmationRequired()).message };
  confirmed.set(args, content);
}

export async function confirmationRequired() {
  return new ClientError("FORBIDDEN", (await messagesFor())["1Qa_jQ"].translation);
}

export function checkSend(origin: string | undefined, name: string, args: Args) {
  if (!isGmailSend(origin, name)) return args;
  const expected = confirmed.get(args);
  confirmed.delete(args);
  if (!expected || expected !== stableJsonValue(args)) return;
  return structuredClone(args);
}
