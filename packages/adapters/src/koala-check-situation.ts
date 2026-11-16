import type { MessageBlock } from "@rakazo/contracts";
import { KOALA_CHECK_SITUATION_MAX_CHARS } from "@rakazo/contracts";
import { copyableMessageText } from "@rakazo/core";

type Source = { role: string; authorUserId: string | null; blocks: unknown } | null;

/**
 * Koala fork: the person's request a reply answered, only when it is certain. A reply that quotes a
 * message answers that message; otherwise it answers the message that started its run, when a
 * person wrote it and started the run. A quoted agent message, a handoff between agents or a run
 * with no person's message gives null: the form then starts empty rather than wrong.
 */
export function koalaCheckSituation(input: {
  /** Undefined when the reply quotes nothing; null when the quoted message is gone. */
  quoted?: Source;
  run: { userId: string; source: Source } | null;
}): string | null {
  const request =
    input.quoted !== undefined
      ? input.quoted?.role === "user"
        ? input.quoted
        : null
      : input.run?.source?.role === "user" &&
          (!input.run.source.authorUserId || input.run.source.authorUserId === input.run.userId)
        ? input.run.source
        : null;
  if (!request || !Array.isArray(request.blocks)) return null;
  const text = copyableMessageText({ blocks: request.blocks as MessageBlock[] });
  return text ? Array.from(text).slice(0, KOALA_CHECK_SITUATION_MAX_CHARS).join("") : null;
}
