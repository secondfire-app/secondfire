import { newClientId } from "../primitives/client-id.js";
import { callClientNonce, isCallClientNonce } from "./call-nonce.js";

/** The saved reply a caller cut off, and how many characters of it were said until then. */
export type HeardReply = { messageId: string; chars: number };

const MESSAGE_ID = /^[\w-]{1,64}$/;
const MAX_CHARS = 99_999;
const CUT = /:cut-([\w-]{1,64})-(\d{1,5})-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

/**
 * The nonce of a turn of a call. After a cut it also names the reply: the nonce is saved with the
 * message, so it reaches whichever process answers, and it carries no words for the bot to read.
 */
export function callTurnNonce(callId: string, cut?: HeardReply): string {
  const nonce = callClientNonce(callId);
  if (!cut || !MESSAGE_ID.test(cut.messageId)) return nonce;
  const chars = Math.min(Math.max(0, Math.floor(cut.chars)), MAX_CHARS);
  const callPart = nonce.slice(0, nonce.lastIndexOf(":") + 1);
  return `${callPart}cut-${cut.messageId}-${chars}-${newClientId()}`;
}

export function heardReplyOf(clientNonce: string | null | undefined): HeardReply | undefined {
  if (!isCallClientNonce(clientNonce)) return undefined;
  const [, messageId, chars] = clientNonce?.match(CUT) ?? [];
  return messageId ? { messageId, chars: Number(chars) } : undefined;
}

/** The first `chars` characters as someone heard them: a word cut in the middle was not heard. */
export function wordsHeard(text: string, chars: number): string {
  const said = text.slice(0, chars);
  const whole = /\S/.test(text.charAt(chars)) ? said.replace(/\S*$/, "") : said;
  const heard = whole.trim().replace(/[.,;:!?…]+$/, "");
  return heard && `${heard}…`;
}
