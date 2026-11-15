import { ph, t } from "@lingui/core/macro";

/** Shared wording for web and native cards, using only the redacted facts in the message. */
export function koalaApprovalSummaryText(
  summary:
    | { kind: "email"; target: string; subject?: string; preview?: string }
    | { kind: "delete" | "request" | "service"; target: string }
    | { kind: "tool"; target: string; server: string; arguments: string[] },
): string {
  const target = summary.target;
  switch (summary.kind) {
    case "email":
      return [
        target ? t`Send an email to ${ph({ recipients: target })}` : t`Send an email`,
        summary.subject ? t`Subject: ${ph({ subject: summary.subject })}` : undefined,
        summary.preview,
      ]
        .filter(Boolean)
        .join("\n");
    case "delete":
      return `${t`Delete ${ph({ target })}`}\n${t`This cannot be undone`}`;
    case "request":
      return t`Send data to ${ph({ site: target })}`;
    case "service":
      return t`Send data to service ${ph({ service: target })}`;
    case "tool":
      return [
        t`Use ${ph({ tool: target })} on ${ph({ server: summary.server })}`,
        ...(summary.arguments ?? []),
      ].join("\n");
  }
}
