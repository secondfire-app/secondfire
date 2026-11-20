import { useLingui } from "@lingui/react/macro";
import type { KoalaDataLevel } from "@rakazo/contracts";
import { KoalaLevelIcon, useKoalaLevelNames } from "../shell/composer/koala-level-select";

/**
 * Koala fork, chat di pratica with the levels: the level of a document of the practice, with its
 * icon, the same words and icons as the «File» screen.
 */
export function PracticeLevelBadge({ level }: { level: KoalaDataLevel }) {
  const { t } = useLingui();
  const names = useKoalaLevelNames();
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-label text-muted-foreground"
      title={t`Confidentiality level`}
      data-testid="practice-document-level"
    >
      <KoalaLevelIcon level={level} size={12} />
      {names[level]}
    </span>
  );
}
