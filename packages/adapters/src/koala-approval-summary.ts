import type { KoalaApprovalSummary } from "@rakazo/contracts";
import {
  BotEmailRecipientSchema,
  KOALA_JOHNNY_CALL_TOOL,
  KoalaJohnnyCallInputSchema,
} from "@rakazo/contracts";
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
// Koala fork, collaudo 21/11/2026: only a call the tool itself would accept is described.
const johnnyCall = KoalaJohnnyCallInputSchema.strict();

/** Only known arguments are described; the original detail remains untouched. */
export function koalaApprovalSummary(
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[],
): KoalaApprovalSummary | undefined {
  // Redact first, so invisible characters cannot split a secret before it is masked.
  const clean = (value: string) =>
    redactSecrets(value, secrets)
      .replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu, " ")
      .replace(/\s+/gu, " ");
  if (toolName === "send_email") {
    const parsed = email.safeParse(args);
    if (!parsed.success) return undefined;
    const { to, cc, subject, text } = parsed.data;
    const address = (value: string) => {
      const redacted = clean(value);
      const normalized = BotEmailRecipientSchema.safeParse(redacted);
      return normalized.success ? normalized.data : redacted;
    };
    const characters = Array.from(clean(text).trim());
    return {
      version: 2,
      kind: "email",
      target: to.map(address).join(", "),
      ...(cc?.length ? { cc: cc.map(address).join(", ") } : {}),
      subject: clean(subject).trim(),
      preview: characters.slice(0, 240).join(""),
      ...(characters.length > 240 ? { omittedCharacters: characters.length - 240 } : {}),
    };
  }
  if (toolName === KOALA_JOHNNY_CALL_TOOL) {
    const parsed = johnnyCall.safeParse(args);
    if (!parsed.success) return undefined;
    const { problem, evidence, links } = parsed.data;
    return {
      version: 2,
      kind: "johnny",
      problem: clean(problem).trim(),
      ...(evidence ? { evidence: clean(evidence).trim() } : {}),
      ...(links?.length ? { links: links.map((link) => clean(link).trim()).join(", ") } : {}),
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
  return undefined;
}
