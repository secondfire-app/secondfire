import { useLingui } from "@lingui/react/macro";
import type { KoalaUseArchiveSkipped } from "@rakazo/contracts";

/** The import can succeed while explicitly leaving private records whose agent is absent. */
export function KoalaUseImportResult({ skipped }: { skipped: KoalaUseArchiveSkipped }) {
  const { t } = useLingui();
  if (!skipped.length) return null;
  const labels = {
    memory: t`Memory documents`,
    scratchpad: t`Scratchpad items`,
    ticket: t`Tickets`,
    comment: t`Ticket comments`,
    artifact: t`Attachments`,
  };
  return (
    <div role="status" className="mt-2 text-body-sm text-muted-foreground">
      <p>{t`These private items were not imported because their agent is missing from the archive:`}</p>
      <ul>
        {skipped.map((row) => (
          <li key={row.kind}>
            {labels[row.kind]}: {row.count}
          </li>
        ))}
      </ul>
    </div>
  );
}
