import { createHash } from "node:crypto";
import type { ConnectorCall, ToolBatch } from "@secondfire/adapter-kit";
import { isRecord } from "@secondfire/core";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import { bestEffort } from "@secondfire/logging";
import { withAllowedConnections } from "../../../integrations/connection-context.js";
import type { RunContext } from "../../assembly/run-context.js";
import { asRecord } from "./groups.js";

type Fields = Record<string, unknown>;

/**
 * The sends that name an email only by its code, and the read of the same app that returns it. For
 * a draft the answer is the email that leaves; for a forward it is the one passed on.
 */
const READS: Readonly<Record<string, { read: string; id: string; with?: Fields; draft?: true }>> = {
  // https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/get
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
  // https://learn.microsoft.com/en-us/graph/api/message-get
  OUTLOOK_SEND_DRAFT: { read: "OUTLOOK_GET_MESSAGE", id: "message_id", draft: true },
  OUTLOOK_FORWARD_MESSAGE: { read: "OUTLOOK_GET_MESSAGE", id: "message_id" },
};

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
const passesOn = says("draft drafts forward");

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
  // A draft or a forward also sends what its code stands for.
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
  const attachments: string[] = [];
  let whole = true;
  const walk = (part: unknown) => {
    if (!isRecord(part)) return;
    const body = isRecord(part.body) ? part.body : {};
    if (isText(part.filename) && part.filename) attachments.push(part.filename);
    else if (isText(part.mimeType) && Object.hasOwn(bodies, part.mimeType)) {
      if (isText(body.data))
        bodies[part.mimeType]!.push(Buffer.from(body.data, "base64url").toString("utf8"));
      else if (body.size !== 0) whole = false;
    }
    // What is neither text nor a named file cannot be shown.
    else if (!Array.isArray(part.parts)) whole = false;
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
    attachments: attachments.join(", "),
    text: bodies["text/plain"]!.join("\n"),
    html: bodies["text/html"]!.join("\n"),
    // Gmail gives a draft a new message every time it changes.
    version: isText(message.id) ? message.id : undefined,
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
    attachments: data.hasAttachments === true ? "Yes" : "",
    text: html ? "" : body.content,
    html: html ? body.content : "",
    version: isText(changeKey) ? changeKey : undefined,
  };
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

async function readEmail(
  ctx: RunContext,
  { call, batch, args, account }: Mail,
  { read, id, with: options }: (typeof READS)[string],
): Promise<Email | undefined> {
  const { connector, prisma } = ctx.deps;
  const code = args[id];
  if (!connector || !isText(code) || !code.trim()) return;
  const wanted = {
    [id]: code,
    ...options,
    ...(args.user_id === undefined ? {} : { user_id: args.user_id }),
  };
  const { route } = call;
  // The same connection, and in a group the same account, as the send itself.
  const reading = batch
    ? {
        ...call,
        args: {
          [batch.items]: [
            {
              [batch.action]: read,
              [batch.arguments]: wanted,
              ...(account == null ? {} : { account }),
            },
          ],
        },
      }
    : {
        ...call,
        tool: read,
        args: wanted,
        ...(route ? { route: { ...route, toolName: read } } : {}),
      };
  let found: Email | undefined;
  for await (const event of connector.execute(
    { ...reading, executionId: `${call.executionId}:read`, withApp: false },
    await withAllowedConnections(prisma, ctx.context),
  )) {
    if (event.type === "error") return;
    if (event.type === "result") found = findEmail(event.data);
  }
  return found;
}

export interface Mail {
  /** The call that sends it, as the connector gets it. */
  call: ConnectorCall;
  batch?: ToolBatch;
  action: string;
  args: Fields;
  account?: unknown;
}

/**
 * What the card must add for an email that leaves: nothing when the arguments already say who gets
 * it and what it says, or what the server read from the app. Undefined when neither can tell.
 */
export async function shownEmail(
  ctx: RunContext,
  mail: Mail,
): Promise<{ lines: Fields; seen?: string } | undefined> {
  if (saysAll(mail.action, mail.args)) return { lines: {} };
  const reader = Object.hasOwn(READS, mail.action.toUpperCase())
    ? READS[mail.action.toUpperCase()]
    : undefined;
  const email =
    reader && (await bestEffort("read an email before it is sent", readEmail(ctx, mail, reader)));
  if (!email) return;
  const { version, ...fields } = email;
  const reaches = reader.draft
    ? [email.to, email.cc, email.bcc].some((text) => text.includes("@"))
    : [...texts(mail.args)].some(([text, kind]) => kind === "recipient" && text.includes("@"));
  if (!reaches) return;
  const prefix = reader.draft ? "email" : "original";
  const lines = Object.fromEntries(
    Object.entries({ ...fields, subject: email.subject || "—" }).flatMap(([name, value]) =>
      value ? [[`${prefix}_${name}`, value]] : [],
    ),
  );
  const seen = createHash("sha256").update(stableJsonValue({ ...lines, version: version ?? null }));
  return { lines, seen: seen.digest("hex") };
}
