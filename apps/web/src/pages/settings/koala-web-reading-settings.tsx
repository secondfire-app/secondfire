import { Trans, useLingui } from "@lingui/react/macro";
import { Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/**
 * Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026): the space switch at the top
 * of Settings → Approvals. Everyone in the company sees it; only the owner and the company
 * administrators change it.
 */
export function KoalaWebReadingSettings() {
  const { t } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const status = useQuery({ ...queries.koalaWebReading.get.queryOptions(), retry: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!status.data) return null;
  const { readAllSites, canManage } = status.data;
  return (
    <SettingsGroup data-testid="koala-web-reading">
      <SettingsRow
        label={
          <label htmlFor={id}>
            <Trans>Always allow reading websites</Trans>
          </label>
        }
        control={
          <Switch
            id={id}
            checked={readAllSites}
            disabled={pending || !canManage}
            onCheckedChange={(next) => {
              setPending(true);
              setError(null);
              void rpc.koalaWebReading
                .set({ readAllSites: next })
                .then((saved) => client.setQueryData(queries.koalaWebReading.get.queryKey(), saved))
                .catch(() => setError(t`Could not change website reading. Try again.`))
                .finally(() => setPending(false));
            }}
          />
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>Agents can open and read any site without asking.</Trans>
        </p>
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            A question remains only when an agent, after reading an email or a page, wants to open
            an address that contains data.
          </Trans>
        </p>
        {canManage ? null : (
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
