import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { koalaJohnnyKeepInChat } from "./koala-johnny-call.js";
import {
  isKoalaJohnnyCheckWait,
  koalaJohnnyCheckWaitMessage,
  koalaJohnnyReviewAskNow,
} from "./koala-johnny-review.js";
import type { RouterDeps } from "./router.js";
import type { ThreadTarget } from "./threads/thread-target.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: «@Johnny controlla le chat» written by
 * a person of the company in a chat is the same request as the button in Labs: Johnny checks the
 * chats now and the report goes to the direction. The words stay in the chat without waking its
 * agent, with a note that says what happens, or from when it can be asked again.
 */
const ASK_CHECK =
  /(^|[^\p{L}\p{N}_@])@johnny[\s,:]+controlla\s+(?:le\s+|tutte\s+le\s+)?chat(?![\p{L}\p{N}_])/iu;

export const KOALA_JOHNNY_CHECK_NOTE =
  "Johnny controlla le chat adesso: il rapporto va alla regia.";

export function koalaJohnnyReviewAskedInChat(text: string | undefined): boolean {
  return ASK_CHECK.test(text ?? "");
}

/**
 * The check asked from a chat. Null where the space's switch is off: then «@Johnny» stays the
 * call it always was.
 */
export async function koalaJohnnyReviewFromChat(
  deps: Pick<RouterDeps, "prisma" | "env">,
  actor: Actor,
  target: ThreadTarget,
  input: { text?: string; clientNonce?: string },
): Promise<{ seq: number; messageId?: string; eventSeq?: number } | null> {
  let note = KOALA_JOHNNY_CHECK_NOTE;
  try {
    await koalaJohnnyReviewAskNow(deps, actor, "mention");
  } catch (error) {
    if (error instanceof ORPCError && error.code === "NOT_FOUND") return null;
    if (!isKoalaJohnnyCheckWait(error)) throw error;
    note = koalaJohnnyCheckWaitMessage(error.nextAt);
  }
  return koalaJohnnyKeepInChat(deps.prisma, actor, target, input, note);
}
