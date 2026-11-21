import { ph, t } from "@lingui/core/macro";
import { CARD_TITLE_ESCAPED_CHARACTERS } from "@rakazo/core";

type Summary =
  | {
      version: 2;
      kind: "email";
      target: string;
      cc?: string;
      subject: string;
      preview: string;
      omittedCharacters?: number;
    }
  | { version: 2; kind: "delete"; target: string }
  | { version: 2; kind: "tool"; target: string; server: string }
  | { version: 2; kind: "johnny"; problem: string; evidence?: string; links?: string }
  | {
      version?: undefined;
      kind: "email" | "delete" | "request" | "service" | "tool";
      target: string;
    };

/** Shared wording for web and native cards, using only the redacted facts in the message. */
export function koalaApprovalSummaryText(summary: Summary | undefined): string | undefined {
  if (summary?.version !== 2) return undefined;
  // Koala fork, collaudo 21/11/2026: a call to Johnny names no target.
  if (summary.kind === "johnny")
    return [
      t`The agent asks Johnny, Koala's technical support, for help.`,
      t`Problem: ${ph({ problem: summary.problem })}`,
      summary.evidence ? t`Evidence: ${ph({ evidence: summary.evidence })}` : undefined,
      summary.links ? t`Links: ${ph({ links: summary.links })}` : undefined,
    ]
      .filter(Boolean)
      .join("\n");
  const target = summary.target;
  switch (summary.kind) {
    case "email": {
      const count = summary.omittedCharacters ?? 0;
      const suffix =
        count === 1
          ? t`… (1 character omitted from the summary)`
          : count > 1
            ? t`… (${ph({ count })} characters omitted from the summary)`
            : "";
      return [
        t`Send an email to ${ph({ recipients: target })}`,
        t`To: ${ph({ recipients: target })}`,
        summary.cc ? t`Cc: ${ph({ recipients: summary.cc })}` : undefined,
        t`Subject: ${ph({ subject: summary.subject })}`,
        t`Text: ${ph({ text: summary.preview + suffix })}`,
      ]
        .filter(Boolean)
        .join("\n");
    }
    case "delete":
      return `${t`Delete ${ph({ target })}`}\n${t`This cannot be undone`}`;
    default:
      return undefined;
  }
}

/** The original title stays visible when no conservative summary is available. */
export function koalaApprovalSummaryTitle(summary: Summary | undefined): string | undefined {
  if (summary?.version !== 2) return undefined;
  switch (summary.kind) {
    case "email":
      return t`Review before sending`;
    case "delete":
      return t`Review before deleting`;
    case "johnny":
      return t`Call Johnny?`;
    default:
      return undefined;
  }
}

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the card titles the server writes
 * in English («Review before web_fetch → sintra.ai», «Run on your computer?», a group or a
 * payment to approve) in the reader's language. Cards already in the chat are translated too, and
 * the English wording stays the same. `label` names a tool in the reader's language; without it
 * the tool's own name stays.
 */
const CARD_TITLES: ReadonlyArray<readonly [RegExp, (part: (index: number) => string) => string]> = [
  [/^Run on your computer\?$/su, () => t`Run on your computer?`],
  [/^Complete a payment on this page\?$/su, () => t`Complete a payment on this page?`],
  [/^Use (.+) on your computer\?$/su, (part) => t`Use ${ph({ app: part(0) })} on your computer?`],
  [/^Create space “(.+)”\?$/su, (part) => t`Create space “${ph({ name: part(0) })}”?`],
  [/^Create group “(.+)”\?$/su, (part) => t`Create group “${ph({ name: part(0) })}”?`],
  [/^Update group “(.+)”\?$/su, (part) => t`Update group “${ph({ name: part(0) })}”?`],
  [/^Change the model of (.+)\?$/su, (part) => t`Change the model of ${ph({ agent: part(0) })}?`],
  [
    /^Schedule “(.+)” for (.+)\?$/su,
    (part) => t`Schedule “${ph({ name: part(0) })}” for ${ph({ agent: part(1) })}?`,
  ],
  [
    /^Replace the instructions of (.+)\?$/su,
    (part) => t`Replace the instructions of ${ph({ agent: part(0) })}?`,
  ],
  [/^Update shared page “(.+)”\?$/su, (part) => t`Update shared page “${ph({ name: part(0) })}”?`],
  [/^Pay on (.+)\?$/su, (part) => t`Pay on ${ph({ site: part(0) })}?`],
  [
    /^Sign in to (.+) with (.+)\?$/su,
    (part) => t`Sign in to ${ph({ site: part(0) })} with ${ph({ login: part(1) })}?`,
  ],
  [
    /^Pay with (.+) on (.+)\?$/su,
    (part) => t`Pay with ${ph({ card: part(0) })} on ${ph({ site: part(1) })}?`,
  ],
];

export function koalaApprovalCardTitle(
  raw: string | undefined,
  label: (tool: string) => string = (tool) => tool,
): string | undefined {
  if (!raw) return undefined;
  // Names in a card title were escaped for web's Markdown; the translated title is plain text.
  const text = raw.replace(new RegExp(`\\\\(${CARD_TITLE_ESCAPED_CHARACTERS})`, "g"), "$1");
  const review = /^Review before (.+)$/su.exec(text);
  if (review) {
    const [head = "", target] = review[1]!.split(" → ", 2);
    const archive = /^archive bot(?: \((.+)\))?$/u.exec(head);
    const action = archive
      ? `${label("archive_bot")}${archive[1] ? ` (${archive[1]})` : ""}`
      : head
          .split(", ")
          .map((part) => (/^[A-Za-z][\w.-]*$/u.test(part) ? label(part) : part))
          .join(", ");
    return target
      ? t`Review before ${ph({ action })} → ${ph({ target })}`
      : t`Review before ${ph({ action })}`;
  }
  for (const [pattern, title] of CARD_TITLES) {
    const found = pattern.exec(text);
    if (found) return title((index) => found[index + 1] ?? "");
  }
  return undefined;
}

/**
 * Koala fork, caso dell'owner d991b41d (21/11/2026): why a card offers only «Solo questa volta»,
 * and the label of «Sempre per questo tipo di azione», for web and app alike.
 */
export function koalaOnceReasonText(reason: string | undefined): string | undefined {
  switch (reason) {
    case "payment":
      return t`Only this time: it is a payment.`;
    case "irreversible":
      return t`Only this time: it deletes something or cannot be undone.`;
    case "outside":
      return t`Only this time: outside content (a web page, an email or a file) entered this turn.`;
    case "email":
      return t`Only this time: it sends a message to a recipient.`;
    case "scheduled":
      return t`Only this time: it would repeat later without you.`;
    default:
      return undefined;
  }
}

export function koalaAlwaysKindLabel(): string {
  return t`Always allow this kind of action`;
}
