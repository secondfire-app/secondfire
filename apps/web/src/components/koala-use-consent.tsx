import { useLingui } from "@lingui/react/macro";
import type { KoalaUseConsent } from "@rakazo/contracts";

export function useKoalaUseConsent(preview?: KoalaUseConsent) {
  const { t } = useLingui();
  if (!preview) return undefined;
  const titles = {
    memory: t`Make this memory common?`,
    sheet: t`Make this memory sheet common?`,
    file: t`Make this file common?`,
    item: t`Make this saved item common?`,
    ticket_comment: t`Make this ticket and comment common?`,
  };
  const audience = preview.audience;
  return {
    title:
      preview.operation === "delete"
        ? t`Delete this shared item?`
        : preview.operation === "edit"
          ? t`Update this shared item?`
          : titles[preview.subject],
    audience:
      audience.kind === "company"
        ? t`Everyone in the company will see it.`
        : audience.kind === "chat"
          ? t`People who read the chat ${audience.name} will see it.`
          : audience.names.map((name) => t`Everyone who uses ${name} will see it.`).join("\n"),
    detail: [
      preview.operation === "delete" ? t`This item will be deleted.` : null,
      ...preview.preview,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
}
