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
const CARD_TITLES: ReadonlyArray<readonly [RegExp, (found: string[]) => string]> = [
  [/^Run on your computer\?$/su, () => t`Run on your computer?`],
  [/^Complete a payment on this page\?$/su, () => t`Complete a payment on this page?`],
  [/^Use (.+) on your computer\?$/su, ([app]) => t`Use ${ph({ app })} on your computer?`],
  [/^Create space “(.+)”\?$/su, ([name]) => t`Create space “${ph({ name })}”?`],
  [/^Create group “(.+)”\?$/su, ([name]) => t`Create group “${ph({ name })}”?`],
  [/^Update group “(.+)”\?$/su, ([name]) => t`Update group “${ph({ name })}”?`],
  [/^Change the model of (.+)\?$/su, ([agent]) => t`Change the model of ${ph({ agent })}?`],
  [
    /^Schedule “(.+)” for (.+)\?$/su,
    ([name, agent]) => t`Schedule “${ph({ name })}” for ${ph({ agent })}?`,
  ],
  [
    /^Replace the instructions of (.+)\?$/su,
    ([agent]) => t`Replace the instructions of ${ph({ agent })}?`,
  ],
  [/^Update shared page “(.+)”\?$/su, ([name]) => t`Update shared page “${ph({ name })}”?`],
  [/^Pay on (.+)\?$/su, ([site]) => t`Pay on ${ph({ site })}?`],
  [
    /^Sign in to (.+) with (.+)\?$/su,
    ([site, login]) => t`Sign in to ${ph({ site })} with ${ph({ login })}?`,
  ],
  [
    /^Pay with (.+) on (.+)\?$/su,
    ([card, site]) => t`Pay with ${ph({ card })} on ${ph({ site })}?`,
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
    if (found) return title(found.slice(1).map((value) => value ?? ""));
  }
  return undefined;
}
