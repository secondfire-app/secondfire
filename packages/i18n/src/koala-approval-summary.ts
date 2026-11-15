import { ph, t } from "@lingui/core/macro";

type Summary =
  | { version: 2; kind: "email"; target: string; cc?: string; subject: string; preview: string }
  | { version: 2; kind: "delete"; target: string }
  | { version: 2; kind: "tool"; target: string; server: string }
  | {
      version?: undefined;
      kind: "email" | "delete" | "request" | "service" | "tool";
      target: string;
    };

/** Shared wording for web and native cards, using only the redacted facts in the message. */
export function koalaApprovalSummaryText(summary: Summary | undefined): string | undefined {
  if (summary?.version !== 2) return undefined;
  const target = summary.target;
  switch (summary.kind) {
    case "email":
      return [
        t`Send an email to ${ph({ recipients: target })}`,
        t`To: ${ph({ recipients: target })}`,
        summary.cc ? t`Cc: ${ph({ recipients: summary.cc })}` : undefined,
        t`Subject: ${ph({ subject: summary.subject })}`,
        t`Text: ${ph({ text: summary.preview })}`,
      ]
        .filter(Boolean)
        .join("\n");
    case "delete":
      return `${t`Delete ${ph({ target })}`}\n${t`This cannot be undone`}`;
    case "tool":
      return t`Use ${ph({ tool: target })} on ${ph({ server: summary.server })}`;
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
    case "tool":
      return t`Review before using the tool`;
    default:
      return undefined;
  }
}
