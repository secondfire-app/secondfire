import type { ComposioClient } from "../../../../providers/integration/composio/composio-connector.js";

type Field = "string" | "array" | "boolean" | "integer" | "object" | "file";
interface Schema {
  fields: Record<string, Field>;
  required?: string[];
}

/**
 * The public input schemas of the mail operations the confirmations rely on, reduced to names and
 * types. Gmail: https://docs.composio.dev/toolkits/gmail (version 20261216_01). Outlook:
 * https://docs.composio.dev/toolkits/outlook (version 20261225_00). Read on 2026-12-29.
 */
export const COMPOSIO_MAIL: Record<string, Schema> = {
  GMAIL_SEND_EMAIL: {
    fields: {
      cc: "array",
      bcc: "array",
      body: "string",
      is_html: "boolean",
      subject: "string",
      user_id: "string",
      attachment: "file",
      from_email: "string",
      recipient_email: "string",
      extra_recipients: "array",
      include_signature: "boolean",
    },
  },
  GMAIL_CREATE_EMAIL_DRAFT: {
    fields: {
      cc: "array",
      bcc: "array",
      body: "string",
      is_html: "boolean",
      // "Leave this empty to stay in the same thread." The answer keeps the thread's subject.
      subject: "string",
      user_id: "string",
      timezone: "string",
      thread_id: "string",
      attachment: "file",
      recipient_email: "string",
      extra_recipients: "array",
      include_signature: "boolean",
    },
  },
  GMAIL_GET_DRAFT: {
    fields: { format: "string", user_id: "string", draft_id: "string" },
    required: ["draft_id"],
  },
  // No field names a version, so nothing can bind the send to the draft that was read.
  GMAIL_SEND_DRAFT: {
    fields: { user_id: "string", draft_id: "string" },
    required: ["draft_id"],
  },
  GMAIL_UPDATE_DRAFT: {
    fields: { user_id: "string", draft_id: "string", body: "string" },
    required: ["draft_id"],
  },
  GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID: {
    fields: { format: "string", user_id: "string", message_id: "string" },
    required: ["message_id"],
  },
  GMAIL_FORWARD_MESSAGE: {
    fields: {
      cc: "array",
      bcc: "array",
      user_id: "string",
      message_id: "string",
      recipients: "array",
      additional_text: "string",
      include_signature: "boolean",
    },
    required: ["message_id", "recipients"],
  },
  OUTLOOK_GET_MESSAGE: {
    fields: {
      select: "array",
      user_id: "string",
      message_id: "string",
      include_sensitivity_label: "boolean",
    },
    required: ["message_id"],
  },
  // "Including inline images and signatures. Results are under data.response_data.value."
  OUTLOOK_LIST_OUTLOOK_ATTACHMENTS: {
    fields: { top: "integer", user_id: "string", message_id: "string", response_detail: "string" },
    required: ["message_id"],
  },
  OUTLOOK_CREATE_DRAFT_REPLY: {
    fields: {
      comment: "string",
      user_id: "string",
      cc_emails: "array",
      bcc_emails: "array",
      message_id: "string",
    },
    required: ["message_id"],
  },
  OUTLOOK_CREATE_FORWARD_DRAFT: {
    fields: {
      comment: "string",
      user_id: "string",
      message_id: "string",
      to_recipients: "array",
      mail_folder_id: "string",
    },
    required: ["message_id", "mail_folder_id"],
  },
  // No version here either.
  OUTLOOK_SEND_DRAFT: {
    fields: { user_id: "string", message_id: "string" },
    required: ["message_id"],
  },
  OUTLOOK_FORWARD_MESSAGE: {
    fields: {
      comment: "string",
      user_id: "string",
      message_id: "string",
      to_recipients: "array",
    },
    required: ["message_id", "to_recipients"],
  },
};

/** Fails as the provider does when a call does not fit its operation's schema. */
function checkFields(tool: string, args: Record<string, unknown>) {
  const schema = COMPOSIO_MAIL[tool];
  if (!schema) throw new Error(`Unknown operation ${tool}`);
  for (const name of schema.required ?? [])
    if (args[name] === undefined) throw new Error(`${tool} needs ${name}`);
  for (const [name, value] of Object.entries(args)) {
    const type = schema.fields[name];
    const given = Array.isArray(value) ? "array" : typeof value;
    const fits =
      type === given ||
      (type === "integer" && given === "number") ||
      (type === "file" && given === "object");
    if (!fits) throw new Error(`${tool} does not take ${name} as ${given}`);
  }
}

interface FakeDraft {
  version: number;
  to: string;
  body: string;
  subject: string;
  files: { name: string; size: number; inline?: boolean }[];
  thread: string;
}

const base64 = (text: string) => Buffer.from(text).toString("base64url");

/** One Gmail and one Outlook mailbox behind the Composio client the real connector uses. */
export class FakeMailboxes {
  drafts = new Map<string, FakeDraft>();
  /** Every call that left, in order, with the account it used. */
  calls: { tool: string; args: Record<string, unknown>; account?: string }[] = [];
  uploads: string[] = [];
  accounts = [
    { id: "ca_gmail", toolkit: "gmail" },
    { id: "ca_outlook", toolkit: "outlook" },
  ];
  /** Changes what the provider answers after the named operation, or loses the answer. */
  replies = new Map<string, (answer: Record<string, unknown>) => unknown>();
  /** Runs once, right before the named operation or upload is served. */
  before = new Map<string, () => void>();

  get sent() {
    return this.calls.filter(({ tool }) => /SEND|FORWARD_MESSAGE/.test(tool));
  }

  change(id: string, next: Partial<FakeDraft>) {
    const draft = this.drafts.get(id)!;
    this.drafts.set(id, { ...draft, ...next, version: draft.version + 1 });
  }

  private step(name: string) {
    const act = this.before.get(name);
    this.before.delete(name);
    act?.();
  }

  private serve(tool: string, args: Record<string, unknown>, held: Record<string, string[]>) {
    this.step(tool);
    try {
      checkFields(tool, args);
      const data = this.answer(tool, args);
      this.calls.push({ tool, args, account: held[tool.split("_")[0]!.toLowerCase()]?.[0] });
      return { successful: true, data, error: null };
    } catch (error) {
      return { successful: false, data: {}, error: String(error) };
    }
  }

  private answer(tool: string, args: Record<string, unknown>): Record<string, unknown> {
    const id = String(args.draft_id ?? args.message_id ?? "");
    const draft = this.drafts.get(id);
    if (tool.includes("CREATE_")) {
      const reply = tool === "OUTLOOK_CREATE_DRAFT_REPLY";
      const created = `created-${this.drafts.size}`;
      this.drafts.set(created, {
        version: 1,
        to: String(args.recipient_email ?? args.to_recipients ?? (reply ? draft?.to : "")),
        subject: String(args.subject ?? "Re: Offer"),
        body: String(args.body ?? args.comment ?? ""),
        files: [],
        thread: String(args.thread_id ?? draft?.thread ?? created),
      });
      return { id: created };
    }
    if (!draft && !tool.endsWith("SEND_EMAIL")) throw new Error(`${id} not found`);
    if (tool === "GMAIL_GET_DRAFT" || tool === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID")
      return this.gmail(id, draft!);
    if (tool === "OUTLOOK_GET_MESSAGE")
      return {
        response_data: {
          id,
          changeKey: `key-${draft!.version}`,
          conversationId: draft!.thread,
          subject: draft!.subject,
          body: { contentType: "text", content: draft!.body },
          toRecipients: [{ emailAddress: { address: draft!.to } }],
          // Microsoft Graph leaves inline files out of this.
          hasAttachments: draft!.files.some(({ inline }) => !inline),
        },
      };
    if (tool === "OUTLOOK_LIST_OUTLOOK_ATTACHMENTS")
      return {
        response_data: {
          value: draft!.files.map(({ name, size, inline = false }) => ({
            id: `file-${name}`,
            name,
            size,
            isInline: inline,
          })),
        },
      };
    return { id: "sent" };
  }

  private gmail(id: string, { version, to, subject, body, files, thread }: FakeDraft) {
    return {
      id,
      message: {
        id: `${id}-message-${version}`,
        threadId: thread,
        payload: {
          mimeType: "multipart/mixed",
          headers: [
            { name: "From", value: "me@example.test" },
            { name: "To", value: to },
            { name: "Subject", value: subject },
          ],
          parts: [
            { mimeType: "text/plain", body: { data: base64(body), size: body.length } },
            ...files.map(({ name, size }) => ({
              mimeType: "application/pdf",
              filename: name,
              body: { attachmentId: crypto.randomUUID(), size },
            })),
          ],
        },
      },
    };
  }

  client(): ComposioClient {
    const session = (config: { connectedAccounts?: Record<string, string[]> }) => ({
      sessionId: `session-${crypto.randomUUID()}`,
      toolkits: async () => ({
        items: ["gmail", "outlook"].map((slug) => ({ slug, name: slug, isNoAuth: false })),
      }),
      execute: async (_tool: string, args: Record<string, unknown> = {}) => {
        const group = args.tools as { tool_slug: string; arguments: never }[];
        // The provider runs a whole group in one call, so nothing can be checked in between.
        const results = group.map(({ tool_slug, arguments: own }) => ({
          tool_slug,
          response: this.serve(tool_slug, own, config.connectedAccounts ?? {}),
        }));
        const answer = {
          data: { results },
          error: null,
          logId: "log-1",
          resultType: "completed",
        };
        return this.replies.get(group[0]!.tool_slug)?.(answer) ?? answer;
      },
    });
    return {
      create: async (_user: string, config: never) => session(config),
      sessions: {
        use: async () => {
          throw new Error("No session is kept");
        },
      },
      connectedAccounts: {
        list: async ({ toolkitSlugs }: { toolkitSlugs?: string[] } = {}) => ({
          items: this.accounts
            .filter(({ toolkit }) => !toolkitSlugs || toolkitSlugs.includes(toolkit))
            .map(({ id, toolkit }) => ({ id, status: "ACTIVE", toolkit: { slug: toolkit } })),
          nextCursor: null,
        }),
      },
      getClient: () => ({
        toolkits: { list: async () => ({ items: [] }) },
      }),
      authConfigs: { list: async () => ({ items: [], nextCursor: null }) },
      tools: {
        getRawComposioToolBySlug: async (slug: string) => ({
          toolkit: { slug: slug.split("_")[0]!.toLowerCase() },
          inputParameters: {
            type: "object",
            properties: Object.fromEntries(
              Object.entries(COMPOSIO_MAIL[slug]?.fields ?? {}).map(([name, type]) => [
                name,
                type === "file" ? { type: "object", file_uploadable: true } : { type },
              ]),
            ),
          },
        }),
      },
      files: {
        upload: async ({ file }: { file: File }) => {
          this.uploads.push(await file.text());
          this.step("upload");
          return { name: file.name, mimetype: file.type, s3key: `uploads/${this.uploads.length}` };
        },
      },
    } as unknown as ComposioClient;
  }
}
