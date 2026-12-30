import { createHash } from "node:crypto";
import type { ConnectorCall, ToolBatch } from "@secondfire/adapter-kit";
import type { SecondfireGate } from "@secondfire/contracts";
import { isRecord } from "@secondfire/core";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import { bestEffort } from "@secondfire/logging";
import { withAllowedConnections } from "../../../integrations/connection-context.js";
import type { RunContext } from "../../assembly/run-context.js";
import { connectorOf } from "./account.js";
import type { OutgoingFile } from "./confirmed/attachments.js";
import { listed } from "./confirmed/attachments.js";
import { asRecord } from "./groups.js";
import type { Unshowable } from "./mandatory-actions.prompt.js";

type Fields = Record<string, unknown>;

/** The sends that name an email only by its code, and how the same app returns that email. */
interface Reader {
  read: string;
  id: string;
  with?: Fields;
  /** The answer is the email that leaves. Otherwise it is the one passed on. */
  draft?: true;
  /** Lists the attachments, inline ones too, for an app that keeps them apart from the email. */
  files?: string;
}
// https://docs.composio.dev/toolkits/gmail and https://docs.composio.dev/toolkits/outlook
const OUTLOOK = {
  read: "OUTLOOK_GET_MESSAGE",
  id: "message_id",
  files: "OUTLOOK_LIST_OUTLOOK_ATTACHMENTS",
};
const READS: Readonly<Record<string, Reader>> = {
  GMAIL_SEND_DRAFT: {
    read: "GMAIL_GET_DRAFT",
    id: "draft_id",
    with: { format: "full" },
    draft: true,
  },
  GMAIL_FORWARD_MESSAGE: {
    read: "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID",
    id: "message_id",
    with: { format: "full" },
  },
  OUTLOOK_SEND_DRAFT: { ...OUTLOOK, draft: true },
  OUTLOOK_FORWARD_MESSAGE: OUTLOOK,
};
/** More than this is not a list a card can show. */
const MAX_FILES = 100;

/** Fixed messages of the app itself: there is no subject or text to show, only who gets them. */
const NOTICES = new Set(
  `settings_send_as_verify invite_teammate create_verified_sender_request
   email_dns_records_to_a_co_worker send_order_invoice send_customer_invite`.split(/\s+/),
);

const tokens = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const says = (words: string) => {
  const set = new Set(words.split(" "));
  return (name: string) => tokens(name).some((word) => set.has(word));
};
const isRecipient = says(
  "to cc bcc recipient recipients email emails address addresses destination personalizations",
);
const isSender = says("from sender reply user account");
const isContent = says("subject body text html message content comment markdown title");
const isId = says("id ids uid key uuid type format encoding version");
const isDraft = says("draft drafts");
const isReply = says("reply");
const isForward = says("forward");
const passesOn = (action: string) => isDraft(action) || isReply(action) || isForward(action);

/** Every text in the arguments, with whether a key above it says recipient or content. */
function* texts(
  value: unknown,
  kind?: "recipient" | "content",
): Generator<[string, "recipient" | "content" | undefined]> {
  if (Array.isArray(value)) for (const item of value) yield* texts(item, kind);
  else if (asRecord(value))
    for (const [key, item] of Object.entries(asRecord(value)!))
      yield* texts(
        item,
        isSender(key) || isId(key)
          ? undefined
          : isRecipient(key)
            ? "recipient"
            : isContent(key)
              ? "content"
              : kind,
      );
  else if (typeof value === "string" && value.trim()) yield [value, kind];
}

/** Whether the arguments themselves say who receives the email and what it says. */
function saysAll(action: string, args: Fields): boolean {
  const said = [...texts(args)];
  const reaches = said.some(([text, kind]) => kind === "recipient" && text.includes("@"));
  const notice = [...NOTICES].some((name) => action.toLowerCase().endsWith(name));
  if (!reaches || notice) return reaches;
  // A draft, a reply or a forward also sends what its code stands for.
  const byCode = Object.entries(args).some(
    ([key, value]) =>
      value != null && value !== "" && (isDraft(key) || (passesOn(action) && isId(key))),
  );
  return !byCode && said.some(([, kind]) => kind === "content");
}

const isText = (value: unknown): value is string => typeof value === "string";

function gmailEmail(data: Fields) {
  const message = isRecord(data.message) ? data.message : data;
  const { payload } = message;
  if (!isRecord(payload) || !Array.isArray(payload.headers)) return;
  const header = (name: string) =>
    (payload.headers as unknown[])
      .flatMap((item) =>
        isRecord(item) &&
        isText(item.name) &&
        item.name.toLowerCase() === name &&
        isText(item.value)
          ? [item.value]
          : [],
      )
      .join(", ");
  const bodies: Record<string, string[]> = { "text/plain": [], "text/html": [] };
  const files: OutgoingFile[] = [];
  let whole = true;
  const walk = (part: unknown) => {
    if (!isRecord(part)) return;
    const body = isRecord(part.body) ? part.body : {};
    if (isText(part.filename) && part.filename) {
      if (!Number.isFinite(body.size)) whole = false;
      else files.push({ name: part.filename, size: Number(body.size) });
      return;
    }
    if (isText(part.mimeType) && Object.hasOwn(bodies, part.mimeType)) {
      if (isText(body.data))
        bodies[part.mimeType]!.push(Buffer.from(body.data, "base64url").toString("utf8"));
      else if (body.size !== 0) whole = false;
    }
    // What is neither text nor a named file cannot be shown.
    else if (!isText(part.mimeType) || !part.mimeType.startsWith("multipart/")) whole = false;
    if (Array.isArray(part.parts)) part.parts.forEach(walk);
  };
  walk(payload);
  if (!whole) return;
  return {
    from: header("from"),
    to: header("to"),
    cc: header("cc"),
    bcc: header("bcc"),
    subject: header("subject"),
    files,
    text: bodies["text/plain"]!.join("\n"),
    html: bodies["text/html"]!.join("\n"),
    // Gmail gives a draft a new message every time it changes.
    version: isText(message.id) ? message.id : undefined,
    codes: [message.id],
    thread: message.threadId,
  };
}

function outlookEmail(data: Fields) {
  const { body, changeKey } = data;
  if (!isRecord(body) || !isText(body.content) || !Array.isArray(data.toRecipients)) return;
  const people = (value: unknown) =>
    [value ?? []].flat().flatMap((item) => {
      const address = isRecord(item) && isRecord(item.emailAddress) ? item.emailAddress : {};
      return isText(address.address) ? [address.address] : [];
    });
  const html = String(body.contentType).toLowerCase() === "html";
  return {
    from: people(data.from).join(", "),
    to: people(data.toRecipients).join(", "),
    cc: people(data.ccRecipients).join(", "),
    bcc: people(data.bccRecipients).join(", "),
    subject: isText(data.subject) ? data.subject : "",
    files: [] as OutgoingFile[],
    text: html ? "" : body.content,
    html: html ? body.content : "",
    version: isText(changeKey) ? changeKey : undefined,
    codes: [data.id],
    thread: data.conversationId,
  };
}

/** Every attachment of an Outlook email, or nothing when the answer does not list them all. */
function outlookFiles(value: unknown, depth = 0): OutgoingFile[] | undefined {
  if (depth > 8) return;
  const record = asRecord(value);
  if (!Array.isArray(record?.value)) {
    for (const item of Array.isArray(value) ? value : Object.values(record ?? {})) {
      const files = outlookFiles(item, depth + 1);
      if (files) return files;
    }
    return;
  }
  if (record["@odata.nextLink"] || record.value.length >= MAX_FILES) return;
  const files = record.value.flatMap((item: unknown) =>
    isRecord(item) && isText(item.name) && item.name.trim() && Number.isFinite(item.size)
      ? [{ name: item.name, size: Number(item.size), sha256: fingerprint(item) }]
      : [],
  );
  return files.length === record.value.length ? files : undefined;
}

type Email = NonNullable<ReturnType<typeof gmailEmail> | ReturnType<typeof outlookEmail>>;

/** The one email inside a connector's answer, however deep the connector puts it. */
function findEmail(value: unknown, depth = 0): Email | undefined {
  if (depth > 8) return;
  const record = asRecord(value);
  if (record) {
    const email = gmailEmail(record) ?? outlookEmail(record);
    if (email) return email;
  }
  for (const item of Array.isArray(value) ? value : Object.values(record ?? {})) {
    const email = findEmail(item, depth + 1);
    if (email) return email;
  }
  return;
}

/** One read with the same connection and account as the send, in a group's form when it has one. */
async function ask(ctx: RunContext, mail: Mail, tool: string, wanted: Fields): Promise<unknown> {
  const { connector, prisma } = ctx.deps;
  const { call, batch, account, ref } = mail;
  const { route } = call;
  const entry = batch && {
    [batch.action]: tool,
    [batch.arguments]: wanted,
    ...(account == null ? {} : { account }),
  };
  const reading = batch
    ? { ...call, args: { [batch.items]: [entry] } }
    : { ...call, tool, args: wanted, ...(route ? { route: { ...route, toolName: tool } } : {}) };
  let answer: unknown;
  for await (const event of connector!.execute(
    { ...reading, executionId: `${call.executionId}:read`, withApp: false },
    {
      ...(await withAllowedConnections(prisma, ctx.context)),
      confirmCall: async (used) => {
        if (used !== ref) throw new Error("Another account answers");
      },
    },
  )) {
    if (event.type === "error") return;
    if (event.type === "result") answer = event.data;
  }
  return answer;
}

async function readEmail(
  ctx: RunContext,
  mail: Mail,
  { read, id, with: options, files }: Reader,
): Promise<Email | undefined> {
  const code = mail.args[id];
  if (!ctx.deps.connector || !isText(code) || !code.trim()) return;
  const own = {
    [id]: code,
    ...(mail.args.user_id === undefined ? {} : { user_id: mail.args.user_id }),
  };
  // The email comes last: its version also covers what changed while the list was read.
  const separate =
    files &&
    outlookFiles(
      await ask(ctx, mail, files, { ...own, response_detail: "minimal", top: MAX_FILES }),
    );
  if (files && !separate) return;
  const email = findEmail(await ask(ctx, mail, read, { ...own, ...options }));
  return email && separate ? { ...email, files: separate } : email;
}

const fingerprint = (value: unknown) =>
  createHash("sha256").update(stableJsonValue(value)).digest("hex");

export interface Mail {
  /** The call that sends it, as the connector gets it. */
  call: ConnectorCall;
  batch?: ToolBatch;
  action: string;
  args: Fields;
  /** The account its entry of a group names. */
  account?: unknown;
  /** The account the connector uses, by its own reference. */
  ref?: string;
}

/** A draft by every code that names it, its conversation and the mailbox it is in. */
export type Draft = NonNullable<SecondfireGate["holds"]>[number];

/** Which way is right for an email the card cannot show. */
function wayFor({ action, args }: Mail): Unshowable {
  if (isDraft(action)) return "draft";
  const app = tokens(action)[0];
  if (isReply(action))
    return app === "gmail" ? "replyGmail" : app === "outlook" ? "replyOutlook" : "reply";
  if (isForward(action)) return app === "outlook" ? "forwardOutlook" : "forward";
  return [...texts(args)].some(([, kind]) => kind) ? "email" : "code";
}

/**
 * What the card must add for an email that leaves: nothing when the arguments already say who gets
 * it and what it says, or what the server read from the app. Otherwise the way the bot should take.
 */
export async function shownEmail(
  ctx: RunContext,
  mail: Mail,
): Promise<{ lines: Fields; seen?: string; holds?: Draft } | { problem: Unshowable }> {
  if (saysAll(mail.action, mail.args)) return { lines: {} };
  const slug = mail.action.toUpperCase();
  const reader = Object.hasOwn(READS, slug) ? READS[slug] : undefined;
  const email =
    reader && (await bestEffort("read an email before it is sent", readEmail(ctx, mail, reader)));
  if (!email) return { problem: wayFor(mail) };
  const { version, codes, thread, files, from, to, cc, bcc, text, html } = email;
  const reaches = reader.draft
    ? Boolean(version) && [to, cc, bcc].some((people) => people.includes("@"))
    : [...texts(mail.args)].some(([said, kind]) => kind === "recipient" && said.includes("@"));
  if (!reaches) return { problem: wayFor(mail) };
  const prefix = reader.draft ? "email" : "original";
  const subject = email.subject || "—";
  const shown = { from, to, cc, bcc, subject, attachments: listed(files), text, html };
  const lines = Object.fromEntries(
    Object.entries(shown).flatMap(([name, value]) => (value ? [[`${prefix}_${name}`, value]] : [])),
  );
  if (!reader.draft) return { lines, seen: fingerprint({ lines, files }) };
  const ids = [mail.args[reader.id], ...codes].filter(isText);
  return {
    lines,
    seen: fingerprint({ lines, files, version }),
    holds: {
      ids: [...new Set(ids)],
      ...(isText(thread) ? { thread } : {}),
      ...(mail.ref ? { account: { connector: connectorOf(mail.call.route), ref: mail.ref } } : {}),
    },
  };
}
