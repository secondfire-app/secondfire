import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaMemoryAnswerSwitchDto } from "@rakazo/contracts";
import { Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/**
 * Koala fork, memoria (23/11/2026), experimental: the space switch «Risposta scritta in Chiedi
 * alla memoria» in Settings → Labs. Only the owner and the company administrators see it and
 * change it; off by default. Off, «Chiedi alla memoria» shows the places found. On, it also
 * writes a short answer above them, marked as experimental (MemoryAsk.tsx).
 */
export function KoalaMemoryAnswerSettings() {
  const { t } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const status = useQuery({ ...queries.koalaMemory.answerSwitch.queryOptions(), retry: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Not this space's memory, no agent that answers, or not an administrator: nothing to show.
  if (!status.data?.available || !status.data.canManage) return null;
  const save = (saved: KoalaMemoryAnswerSwitchDto) =>
    client.setQueryData(queries.koalaMemory.answerSwitch.queryKey(), saved);
  return (
    <SettingsGroup data-testid="koala-memory-answer">
      <SettingsRow
        label={
          <label htmlFor={id}>
            <Trans>Written answer in «Ask the memory» (experimental)</Trans>
          </label>
        }
        control={
          <Switch
            id={id}
            data-testid="koala-memory-answer-toggle"
            checked={status.data.enabled}
            disabled={pending}
            onCheckedChange={(next) => {
              setPending(true);
              setError(null);
              void rpc.koalaMemory
                .setAnswerSwitch({ enabled: next })
                .then(save)
                .catch(() => setError(t`Could not change the written answer. Try again.`))
                .finally(() => setPending(false));
            }}
          />
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            Above the places found, Koala also writes a short answer, after checking that the
            sources speak of exactly what was asked. The check is strict: it often shows only the
            sources even when the answer was there. It can still be wrong: check the sources. It
            uses the model of the person who asks, up to nine requests a question. Applies to the
            whole space.
          </Trans>
        </p>
        {error ? (
          <p role="alert" className="pt-2 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}
