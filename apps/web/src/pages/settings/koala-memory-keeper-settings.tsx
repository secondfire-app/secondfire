import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { KoalaKeeperRunDto, KoalaKeeperStatus } from "@rakazo/contracts";
import { Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/**
 * Koala fork, custode della memoria: its switch in Space settings and the register of its last
 * run. Only the owner and the company administrators see it, and only where the space has a
 * memory of sheets.
 */
export function KoalaMemoryKeeperSettings() {
  const queries = useSpaceQueries();
  const status = useQuery({ ...queries.memoryKeeper.status.queryOptions(), retry: false });
  if (!status.data?.canManage || !status.data.available) return null;
  return <KoalaMemoryKeeperSwitch status={status.data} />;
}

export function KoalaMemoryKeeperSwitch({ status }: { status: KoalaKeeperStatus }) {
  const { t } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SettingsGroup title={<Trans>Memory keeper</Trans>} data-testid="koala-memory-keeper">
      <SettingsRow
        label={
          <label htmlFor={id}>
            <Trans>Look after the memory every night</Trans>
          </label>
        }
        control={
          <Switch
            id={id}
            checked={status.enabled}
            disabled={pending}
            onCheckedChange={(enabled) => {
              setPending(true);
              setError(null);
              void rpc.memoryKeeper
                .setEnabled({ enabled })
                .then((next) => client.setQueryData(queries.memoryKeeper.status.queryKey(), next))
                .catch(() => setError(t`Could not change the memory keeper. Try again.`))
                .finally(() => setPending(false));
            }}
          />
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            Every night it checks the sheets changed during the day, and all of them on Sunday. It
            fixes links, missing titles and identical copies on its own, and never deletes anything.
            For contradictions, outdated statements and sheets without links it asks a person in «To
            review» on the Memory page.
          </Trans>
        </p>
        {error ? (
          <p role="alert" className="pt-2 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
        {status.lastRun ? <LastRun run={status.lastRun} /> : null}
      </SettingsRow>
    </SettingsGroup>
  );
}

function Exit({ run }: { run: KoalaKeeperRunDto }) {
  if (run.status === "stopped") return <Trans>stopped</Trans>;
  if (run.status === "failed") return <Trans>interrupted by an error</Trans>;
  if (run.status === "running") return <Trans>in progress</Trans>;
  if (run.exit === "budget") return <Trans>budget used up</Trans>;
  if (run.exit === "no_progress")
    return <Trans>stopped after two rounds without improvement</Trans>;
  return <Trans>goal reached</Trans>;
}

function LastRun({ run }: { run: KoalaKeeperRunDto }) {
  const { i18n } = useLingui();
  const when = new Intl.DateTimeFormat(i18n.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(run.startedAt));
  return (
    <details className="pt-3 text-body-sm" data-testid="koala-memory-keeper-last-run">
      <summary className="cursor-pointer text-foreground">
        <Trans>
          Last run: {when}, <Exit run={run} />
        </Trans>
      </summary>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-muted-foreground">
        <li>
          <Plural value={run.looked.length} one="# sheet looked at" other="# sheets looked at" />
        </li>
        <li>
          <Plural value={run.fixed.length} one="# fix made" other="# fixes made" />
        </li>
        <li>
          <Plural value={run.asked.length} one="# question asked" other="# questions asked" />
        </li>
        <li>
          <Plural value={run.broken.length} one="# broken link left" other="# broken links left" />
        </li>
        <li>
          <Plural
            value={run.modelCalls}
            one="# model call through Koala Gateway"
            other="# model calls through Koala Gateway"
          />
        </li>
        {run.reason ? <li>{run.reason}</li> : null}
      </ul>
      {run.fixed.length ? (
        <ul className="mt-2 space-y-1 ps-1 text-muted-foreground">
          {run.fixed.map((fix, index) => (
            <li key={`${index}-${fix.path}`}>
              <FixKind kind={fix.kind} />: {fix.path}
              {fix.target ? ` → ${fix.target}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

function FixKind({ kind }: { kind: string }) {
  if (kind === "link_form") return <Trans>link rewritten</Trans>;
  if (kind === "link_moved") return <Trans>link to a moved sheet</Trans>;
  if (kind === "title_added") return <Trans>title added</Trans>;
  if (kind === "duplicate_marked") return <Trans>identical copy marked</Trans>;
  return <>{kind}</>;
}
