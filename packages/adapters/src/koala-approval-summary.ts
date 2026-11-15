import type { KoalaApprovalSummary } from "@rakazo/contracts";
import { BotEmailRecipientSchema } from "@rakazo/contracts";
import { redactSecrets } from "@rakazo/core";
import { z } from "zod";

// Deliberately narrower than send_email: replies can derive recipients/subject from storage.
// Unknown fields (including future schema additions) must fall back to the raw card.
const recipients = z
  .union([
    z.string().refine((value) => BotEmailRecipientSchema.safeParse(value).success),
    z.array(z.string().refine((value) => BotEmailRecipientSchema.safeParse(value).success)),
  ])
  .transform((value) => (Array.isArray(value) ? value : [value]));
// Validate the sender's trimmed bounds without discarding characters before redaction.
const trimmedString = (max: number) =>
  z.string().refine((value) => value.trim().length > 0 && value.trim().length <= max);
const email = z
  .object({
    to: recipients.refine((value) => value.length > 0),
    cc: recipients.optional(),
    subject: trimmedString(500),
    text: trimmedString(20_000),
  })
  .strict()
  .refine((value) => value.to.length + (value.cc?.length ?? 0) <= 10);
const deletion = z.object({ ids: z.array(trimmedString(100)).min(1).max(50) }).strict();

/** Only known arguments are described; the original detail remains untouched. */
export function koalaApprovalSummary(
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[],
): KoalaApprovalSummary | undefined {
  // Redact first, so invisible characters cannot split a secret before it is masked.
  const clean = (value: string) =>
    redactSecrets(value, secrets).replace(
      /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu,
      " ",
    );
  if (toolName === "send_email") {
    const parsed = email.safeParse(args);
    if (!parsed.success) return undefined;
    const { to, cc, subject, text } = parsed.data;
    const address = (value: string) => {
      const redacted = clean(value);
      const normalized = BotEmailRecipientSchema.safeParse(redacted);
      return normalized.success ? normalized.data : redacted;
    };
    const preview = clean(text).trim();
    return {
      version: 2,
      kind: "email",
      target: to.map(address).join(", "),
      ...(cc?.length ? { cc: cc.map(address).join(", ") } : {}),
      subject: clean(subject).trim(),
      preview: preview.length > 240 ? `${preview.slice(0, 240)}…` : preview,
    };
  }
  if (toolName === "delete_email") {
    const parsed = deletion.safeParse(args);
    return parsed.success
      ? {
          version: 2,
          kind: "delete",
          target: parsed.data.ids.map((id) => clean(id).trim()).join(", "),
        }
      : undefined;
  }
  const mcp = /^mcp__(.+?)__(.+)$/s.exec(toolName);
  return mcp
    ? { version: 2, kind: "tool", server: clean(mcp[1]!), target: clean(mcp[2]!) }
    : undefined;
}
