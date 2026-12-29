import type { DashboardCardItem, MessageBlock } from "@secondfire/contracts";
import type { FeaturedConnectorId } from "@secondfire/core";
import type { CardSubject } from "@secondfire/i18n/secondfire-home";
import { cardSubject } from "@secondfire/i18n/secondfire-home";
import type { AppMarkName } from "@secondfire/secondfire-brand/look-app-marks";
import type { ReactNode } from "react";
import { AppLogo } from "../../components/integrations/AppLogo";
import { AppMark } from "../icons";
import { useReviewedMail } from "./mail-files";

const marks: Record<CardSubject["kind"], AppMarkName | null> = {
  email: "mail",
  message: "message",
  post: "website",
  payment: "bank",
  note: null,
};
const connected = new Map<string, AppMarkName>(
  Object.entries({
    gmail: "mail",
    "google-calendar": "calendar",
    "google-drive": "folder",
    slack: "message",
    notion: "note",
  } satisfies Record<FeaturedConnectorId, AppMarkName>),
);

/** A badge names the actual destination. A name in the question is never evidence of one. */
export function requestMark(block: MessageBlock, subject = cardSubject(block)): AppMarkName | null {
  if (block.kind === "app_connect") {
    return connected.get(block.provider.toLowerCase().replaceAll("_", "-")) ?? "key";
  }
  if (block.kind === "mcp_approval") return "key";
  if (block.kind === "ask") {
    if (block.input === "secret" || block.credential || block.oneTimeCode) return "key";
    if (block.emailRecipients || block.emailEnvelope) return "mail";
    if (block.site) return "website";
  }
  return subject && marks[subject.kind];
}

export function RequestFace({
  card,
  subject,
  children,
  size = 28,
  selected,
}: {
  card: DashboardCardItem;
  subject?: CardSubject | null;
  children: ReactNode;
  size?: number;
  selected?: boolean;
}) {
  const mark = requestMark(card.block, subject);
  return (
    <span className="look-face" style={{ width: size, height: size }} data-size={size}>
      {children}
      {mark ? (
        <Badge name={mark} block={card.block} />
      ) : selected ? (
        <ReviewedMark card={card} />
      ) : null}
    </span>
  );
}

/** A supplied logo uses the same loader as the authorization card, on the white plate. */
function Badge({ name, block }: { name: AppMarkName; block?: MessageBlock }) {
  const drawing = <AppMark name={name} />;
  return (
    <span className="look-app" aria-hidden="true">
      {block?.kind === "app_connect" && block.logo ? (
        <AppLogo
          key={block.logo}
          name={block.name}
          logo={block.logo}
          size="xs"
          fallback={drawing}
        />
      ) : (
        drawing
      )}
    </span>
  );
}

/** Only the file row can start the read. The two faces of the selected card share its result. */
function ReviewedMark({ card }: { card: DashboardCardItem }) {
  const { mail } = useReviewedMail(card, undefined, "observe");
  return mail ? <Badge name="mail" /> : null;
}
