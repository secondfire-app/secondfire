import { isRecord, operationName } from "@secondfire/core";
import { asRecord } from "./groups.js";

type Check = (value: unknown) => boolean;

/**
 * One small change that needs no mandatory confirmation. `reference` is the provider's own page
 * that says what it does; `parameters` are all it may carry, each with the values it may have.
 */
interface AppChange {
  app: string;
  names: string;
  reference: string;
  parameters: Readonly<Record<string, Check>>;
}

const text: Check = (value) => typeof value === "string";
const flag: Check = (value) => typeof value === "boolean";
const many =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) ? value.every(check) : check(value);
const texts = many(text);
const oneOf = (...values: string[]): Check => {
  const allowed = new Set(values);
  return (value) => typeof value === "string" && allowed.has(value.toLowerCase());
};
/** Another person's mailbox is never a small change. */
const me = oneOf("me");
const FILE_FIELDS = new Set(
  "filename name mimetype contenttype content s3key url inline".split(" "),
);
const files = many(
  (value) =>
    text(value) ||
    (isRecord(value) &&
      Object.entries(value).every(
        ([key, item]) => FILE_FIELDS.has(plain(key)) && (text(item) || flag(item)),
      )),
);
const plain = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The labels that only mark or file an email. In TRASH and SPAM Gmail deletes it by itself. */
const gmailLabels = many(
  (value) =>
    typeof value === "string" &&
    /^(?:STARRED|IMPORTANT|UNREAD|INBOX|CATEGORY_[A-Z]+|Label_\w+)$/.test(value),
);
const outlookFlag: Check = (value) =>
  isRecord(value) &&
  Object.entries(value).every(
    ([key, item]) =>
      plain(key) === "flagstatus" && oneOf("flagged", "complete", "notflagged")(item),
  );

const GMAIL = "https://developers.google.com/workspace/gmail/api/reference/rest/v1";
const GRAPH = "https://learn.microsoft.com/en-us/graph/api";
const ZOHO = "https://www.zoho.com/mail/help/api";

/** Few on purpose, all in mail apps: an app that moves money has none. */
export const APP_CHANGES: readonly AppChange[] = [
  {
    app: "gmail",
    names: "create draft, create email draft, draft create",
    reference: `${GMAIL}/users.drafts/create`,
    parameters: {
      userId: me,
      to: texts,
      recipientEmail: text,
      extraRecipients: texts,
      cc: texts,
      bcc: texts,
      subject: text,
      body: text,
      messageBody: text,
      htmlBody: text,
      isHtml: flag,
      bodyType: oneOf("plaintext", "html"),
      threadId: text,
      replyThreadId: text,
      replyToMessageId: text,
      inReplyToMessageId: text,
      replyAll: flag,
      replyTo: texts,
      fromName: text,
      fromEmail: text,
      timezone: text,
      includeSignature: flag,
      attachment: files,
      attachments: files,
      attachmentFilenames: texts,
    },
  },
  {
    // Star, mark as read or important, label and archive.
    app: "gmail",
    names: `
      add label to email, modify label, batch modify message, modify thread label, message modify,
      message batch modify, thread modify, update message label, label message, unlabel message,
      label thread, unlabel thread
    `,
    reference: `${GMAIL}/users.messages/modify`,
    parameters: {
      userId: me,
      id: text,
      ids: texts,
      messageId: text,
      messageIds: texts,
      threadId: text,
      labelIds: gmailLabels,
      addLabels: gmailLabels,
      addLabelIds: gmailLabels,
      removeLabels: gmailLabels,
      removeLabelIds: gmailLabels,
    },
  },
  {
    app: "gmail",
    names: "create label, label create",
    reference: `${GMAIL}/users.labels/create`,
    parameters: {
      userId: me,
      name: text,
      labelName: text,
      displayName: text,
      textColor: text,
      backgroundColor: text,
      colorPreset: text,
      labelListVisibility: text,
      messageListVisibility: text,
      autoCreateParentLabels: flag,
    },
  },
  {
    app: "outlook",
    names: "create draft, create draft email",
    reference: `${GRAPH}/user-post-messages`,
    parameters: {
      userId: me,
      subject: text,
      body: text,
      isHtml: flag,
      content: text,
      contentType: oneOf("text", "html"),
      recipients: texts,
      toRecipients: texts,
      ccRecipients: texts,
      bccRecipients: texts,
      attachment: files,
      files: texts,
    },
  },
  {
    app: "outlook",
    names: "create draft reply",
    reference: `${GRAPH}/message-createreply`,
    parameters: {
      userId: me,
      messageId: text,
      subject: text,
      comment: text,
      recipients: texts,
      ccRecipients: texts,
      bccRecipients: texts,
      ccEmails: texts,
      bccEmails: texts,
      files: texts,
    },
  },
  {
    app: "outlook",
    names: "create forward draft",
    reference: `${GRAPH}/message-createforward`,
    parameters: {
      userId: me,
      messageId: text,
      mailFolderId: text,
      comment: text,
      toRecipients: texts,
    },
  },
  {
    // Mark as unread, flag and categorize. Its other parameters rewrite the email.
    app: "outlook",
    names: "update email, add label to email, remove label from email",
    reference: `${GRAPH}/message-update`,
    parameters: {
      userId: me,
      messageId: text,
      // Marking as read can send the sender a receipt, and the page promises nothing about it.
      isRead: (value) => value === false,
      categories: texts,
      label: text,
      importance: oneOf("low", "normal", "high"),
      flag: outlookFlag,
    },
  },
  {
    // Archive, or back to the inbox. Any other folder is a code that says nothing.
    app: "outlook",
    names: "move message",
    reference: `${GRAPH}/message-move`,
    parameters: { userId: me, messageId: text, destinationId: oneOf("archive", "inbox") },
  },
  {
    app: "zoho_mail",
    names: "message create draft",
    reference: `${ZOHO}/post-save-draft-template.html`,
    parameters: {
      accountId: text,
      fromAddress: text,
      toAddress: text,
      ccAddress: text,
      bccAddress: text,
      subject: text,
      content: text,
      mailFormat: oneOf("html", "plaintext"),
      encoding: text,
      askReceipt: oneOf("yes", "no"),
      region: text,
      acceptLanguage: text,
    },
  },
  {
    // Mark as read, flag and label. Moving, archiving and spam are other values, so they ask.
    app: "zoho_mail",
    names: "message update email, message update message",
    reference: `${ZOHO}/put-mark-email-as-read.html`,
    parameters: {
      accountId: text,
      messageIds: texts,
      threadIds: texts,
      operation: oneOf("mark_read", "mark_unread", "set_flag", "apply_labels", "remove_labels"),
      mode: oneOf("mark_as_read", "mark_as_unread", "set_flag", "apply_labels", "remove_labels"),
      flag: oneOf("info", "important", "followup", "flag_not_set"),
      labelIds: texts,
      folderId: text,
      isFolderSpecific: flag,
      includeArchived: flag,
    },
  },
  {
    // "Create or update a mailbox draft for review; never sends." Updating one asks.
    app: "inbox_zero",
    names: "save mail draft",
    reference:
      "https://github.com/elie222/inbox-zero/blob/main/apps/web/utils/mcp/mail-client-ui.ts",
    parameters: {
      emailAccountId: text,
      to: text,
      cc: text,
      subject: text,
      body: text,
      replyToMessageId: text,
    },
  },
];

const compiled = APP_CHANGES.map(({ app, names, parameters }) => ({
  app,
  names: new Set(names.split(",").map((name) => operationName(name, app))),
  parameters: new Map(Object.entries(parameters).map(([key, check]) => [plain(key), check])),
}));

/**
 * Whether the call is one of the small changes and carries only what the list allows. A parameter
 * it does not name, a value of another type and arguments nobody can read all ask.
 */
export function isAppChange(app: string, name: string, args: unknown): boolean {
  const change = compiled.find((entry) => entry.app === app && entry.names.has(name));
  const given = change && asRecord(args);
  return Boolean(
    given &&
      Object.entries(given).every(([key, value]) => change.parameters.get(plain(key))?.(value)),
  );
}
