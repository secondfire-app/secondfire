import { ph, t } from "@lingui/core/macro";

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
