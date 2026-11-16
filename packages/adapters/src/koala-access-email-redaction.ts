import type { MessageBlock } from "@rakazo/contracts";
import { KoalaEmailDraftSchema } from "@rakazo/contracts";
import { redactSecrets } from "@rakazo/core";

/** A card and its plain-text fallback must redact the same secrets before either is shown. */
export function koalaRedactDraftMetadata(
  block: Extract<MessageBlock, { kind: "text" }>,
  secrets: string[],
) {
  const draft = block.koalaEmailDraft;
  if (!draft) return {};
  const redacted = KoalaEmailDraftSchema.safeParse({
    to: draft.to.map((value) => redactSecrets(value, secrets)),
    subject: redactSecrets(draft.subject, secrets),
    body: redactSecrets(draft.body, secrets),
    botName: redactSecrets(draft.botName, secrets),
  });
  return redacted.success ? { koalaEmailDraft: redacted.data } : {};
}
