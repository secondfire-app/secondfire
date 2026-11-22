import { Trans, useLingui } from "@lingui/react/macro";
import { Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/**
 * Koala fork, file dei risultati in chat (22/11/2026), approved by the owner: «Allega da solo i
 * file dei risultati», the space's switch. Everyone in the space sees it; only the owner and the
 * company administrators change it. On until someone turns it off.
 */
export function KoalaResultFilesSettings() {
  const { t } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const setting = useQuery({ ...queries.koalaResultFiles.get.queryOptions(), retry: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!setting.data) return null;
  const { autoAttach, canEdit } = setting.data;
  return (
    <SettingsGroup data-testid="koala-result-files">
      <SettingsRow
        label={
          <label htmlFor={id}>
            <Trans>Attach result files automatically</Trans>
          </label>
        }
        control={
          <Switch
            id={id}
            data-testid="koala-result-files-toggle"
            checked={autoAttach}
            disabled={pending || !canEdit}
            onCheckedChange={(next) => {
              setPending(true);
              setError(null);
              void rpc.koalaResultFiles
                .set({ autoAttach: next })
                .then((saved) =>
                  client.setQueryData(queries.koalaResultFiles.get.queryKey(), saved),
                )
                .catch(() => setError(t`Could not change this setting. Try again.`))
                .finally(() => setPending(false));
            }}
          />
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            When an agent finishes a reply, Koala puts in the chat the new documents, sheets,
            presentations, images, pages, audio, video and archives it made in that reply, at most
            10. Code and working files stay on the agent's computer.
          </Trans>
        </p>
        {canEdit ? null : (
          <p className="pt-1 text-body-sm text-muted-foreground">
            <Trans>Applies to the whole space. Only an administrator can change it.</Trans>
          </p>
        )}
        {error ? (
          <p role="alert" className="pt-2 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}
