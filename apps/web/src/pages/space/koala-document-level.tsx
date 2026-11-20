import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaDataLevel, KoalaDocumentLevelDto } from "@rakazo/contracts";
import { toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import {
  KoalaLevelIcon,
  KoalaLevelSelect,
  useKoalaLevelNames,
} from "../shell/composer/koala-level-select";

/**
 * Koala fork, livelli di riservatezza: the level of the document on screen. Everyone who sees
 * the file sees its level; its uploader, the owner and the administrators change it. Every
 * choice and change is listed with name and time.
 */
export function KoalaDocumentLevel({ artifactId }: { artifactId: string }) {
  const queries = useSpaceQueries();
  const query = useQuery(queries.koalaDataLevels.document.queryOptions({ input: { artifactId } }));
  if (!query.data) return null;
  return <KoalaDocumentLevelView level={query.data} />;
}

export function KoalaDocumentLevelView({ level }: { level: KoalaDocumentLevelDto }) {
  const { t, i18n } = useLingui();
  const names = useKoalaLevelNames();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const when = new Intl.DateTimeFormat(i18n.locale, { dateStyle: "short", timeStyle: "short" });
  const change = (next: KoalaDataLevel) => {
    if (next === level.level) return;
    setPending(true);
    void rpc.koalaDataLevels
      .change({ artifactId: level.artifactId, level: next })
      .then(async () => {
        await client.invalidateQueries({ queryKey: queries.koalaDataLevels.key() });
        const name = names[next];
        toast.success(t`Level changed to ${name}`);
      })
      .catch(() => toast.error(t`Could not change the level.`))
      .finally(() => setPending(false));
  };
  return (
    <section
      aria-label={t`Confidentiality level`}
      data-testid="koala-document-level"
      className="flex flex-col gap-2 border-b border-border px-6 py-3 text-body-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">
          <Trans>Level</Trans>
        </span>
        {level.canChange ? (
          <KoalaLevelSelect value={level.level} onChange={change} disabled={pending} />
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-caption">
            <KoalaLevelIcon level={level.level} size={12} />
            {names[level.level]}
          </span>
        )}
        {!level.chosen ? (
          <span className="text-caption text-muted-foreground">
            <Trans>Nobody chose it: an unknown level counts as Private.</Trans>
          </span>
        ) : null}
      </div>
      {level.events.length ? (
        <ol className="flex flex-col gap-0.5 text-caption text-muted-foreground">
          {level.events.slice(0, 5).map((event) => {
            const at = when.format(new Date(event.createdAt));
            const name = event.actorName;
            const from = event.fromLevel ? names[event.fromLevel] : "";
            const to = names[event.toLevel];
            return (
              <li key={`${event.createdAt}-${event.toLevel}`}>
                {event.fromLevel ? (
                  <Trans>
                    {name} changed it from {from} to {to} · {at}
                  </Trans>
                ) : (
                  <Trans>
                    {name} chose {to} when uploading · {at}
                  </Trans>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
