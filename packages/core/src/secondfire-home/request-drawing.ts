import type { MessageBlock } from "@secondfire/contracts";
import type { FeaturedConnectorId } from "../integrations/featured-connectors.js";

const marks = {
  email: "mail",
  message: "message",
  post: "website",
  payment: "bank",
  note: null,
} as const;
const connected = new Map(
  Object.entries({
    gmail: "mail",
    "google-calendar": "calendar",
    "google-drive": "folder",
    slack: "message",
    notion: "note",
  } as const satisfies Record<FeaturedConnectorId, string>),
);

/** A badge names the actual destination. A name in the question is never evidence of one. */
export function requestDrawing(block: MessageBlock, subject?: keyof typeof marks) {
  if (block.kind === "app_connect") {
    return connected.get(block.provider.toLowerCase().replaceAll("_", "-")) ?? "key";
  }
  if (block.kind === "mcp_approval") return "key";
  if (block.kind === "ask") {
    if (block.input === "secret" || block.credential || block.oneTimeCode) return "key";
    if (block.emailRecipients || block.emailEnvelope) return "mail";
    if (block.site) return "website";
  }
  return subject ? marks[subject] : null;
}
