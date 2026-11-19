import type { KoalaPendingAnswer } from "@rakazo/adapters";
import type { KoalaApprovalChannel } from "@rakazo/db";

/**
 * Koala fork, memoria fase 5: an answer to a waiting approval from outside the app. The person
 * writes «sì 4KX9P2» or «no 4KX9P2» in the first line of an email or a chat-app message; the code
 * is the short one the card sent to them carries. Only the person the run asked can answer it.
 */
export type KoalaApprovalReply = { decision: "allow" | "deny" } & (
  | { code: string }
  | { pendingId: string }
);
export type KoalaApprovalAnswerer = (
  input: ({ pendingId: string } | { code: string; spaceId: string }) & {
    userId: string;
    decision: "allow" | "deny";
    channel: KoalaApprovalChannel;
  },
) => Promise<KoalaPendingAnswer>;

// The short code of the card (six characters, no 0, O, 1, I or L); the long id still answers.
const REPLY =
  /^\s*(s[iìí]|si'|ok|approvo|no|nego)\s*[,.:;!-]?\s*([23456789abcdefghjkmnpqrstuvwxyz]{6}|kp_[0-9a-f]{32})\s*[.!]?\s*$/i;

export function parseKoalaApprovalReply(
  text: string | null | undefined,
): KoalaApprovalReply | undefined {
  const first = (text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  const match = first ? REPLY.exec(first) : null;
  if (!match) return undefined;
  const word = match[1]!.toLowerCase();
  const decision = word === "no" || word === "nego" ? "deny" : "allow";
  const code = match[2]!;
  return code.toLowerCase().startsWith("kp_")
    ? { decision, pendingId: code.toLowerCase() }
    : { decision, code: code.toUpperCase() };
}

const CHANNELS: Record<string, KoalaApprovalChannel> = {
  whatsapp: "whatsapp",
  telegram: "telegram",
  slack: "slack",
  sms: "sms",
  email: "email",
};

/** The channel an approval names, from the chat app it came through. */
export function koalaApprovalChannel(provider: string): KoalaApprovalChannel {
  return CHANNELS[provider.toLowerCase()] ?? "chat";
}

/** The short line sent back, so the person knows what their answer did. */
export function koalaApprovalReplyText(
  result: KoalaPendingAnswer,
  decision: "allow" | "deny",
): string {
  if (result.ok)
    return decision === "allow"
      ? "Fatto: approvato. Il lavoro riprende da dove si era fermato."
      : "Fatto: negato. Il lavoro riprende senza fare quell'azione.";
  switch (result.reason) {
    case "expired":
      return "Questa richiesta è scaduta: non è ripartito nulla.";
    case "revoked":
      return "Questa richiesta è stata revocata: non è ripartito nulla.";
    case "answered":
      return "Questa richiesta ha già una risposta.";
    default:
      return "Non trovo una richiesta che aspetta una tua risposta con questo codice.";
  }
}
