import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaKeeperPreviewDto,
  KoalaKeeperRunDto,
  KoalaKeeperStatus,
} from "@rakazo/contracts";
import { Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/**
 * Koala fork, custode della memoria: its switch in Space settings and the register of its last
 * run. Only the owner and the company administrators see it.
 *
 * Memoria pulita (23/11/2026): it also offers a read-only preview of the cleaning, which counts
 * for each agent what would be removed and changes nothing.
 */
const previewInProgress = (status: KoalaKeeperStatus | undefined) =>
  status?.lastPreview?.status === "requested" || status?.lastPreview?.status === "running";

export function KoalaMemoryKeeperSettings() {
  const queries = useSpaceQueries();
  const status = useQuery({
    ...queries.memoryKeeper.status.queryOptions(),
    retry: false,
    // The service runs a preview within minutes: look again until it is done.
    refetchInterval: (query) => (previewInProgress(query.state.data) ? 10_000 : false),
  });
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
            Every night it cleans the agents' notes and the sheets changed during the day, and all
            of them on Sunday. It removes duplicates and entries replaced by a newer value, rewrites
            long notes as short dated facts, fixes links and missing titles, and deletes identical
            copies of a sheet. Every cleaning can be brought back from «To review» on the Memory
            page. For contradictions, outdated statements and sheets without links it asks a person
            there.
          </Trans>
        </p>
        {error ? (
          <p role="alert" className="pt-2 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
        {status.lastRun ? <LastRun run={status.lastRun} /> : null}
        <div className="pt-3" data-testid="koala-memory-keeper-preview">
          <button
            type="button"
            className="rounded-md border border-border px-3 py-1.5 text-body-sm text-foreground disabled:opacity-50"
            disabled={pending || previewInProgress(status)}
            onClick={() => {
              setPending(true);
              setError(null);
              void rpc.memoryKeeper
                .startPreview()
                .then((next) => client.setQueryData(queries.memoryKeeper.status.queryKey(), next))
                .catch(() => setError(t`Could not start the preview. Try again.`))
                .finally(() => setPending(false));
            }}
          >
            <Trans>Preview the cleaning</Trans>
          </button>
          <p className="pt-1 text-body-sm text-muted-foreground">
            <Trans>
              It reads the notes like a cleaning would and counts what it would remove. It changes
              nothing.
            </Trans>
          </p>
          {status.lastPreview ? <Preview preview={status.lastPreview} /> : null}
        </div>
      </SettingsRow>
    </SettingsGroup>
  );
}

function Preview({ preview }: { preview: KoalaKeeperPreviewDto }) {
  const { i18n } = useLingui();
  if (preview.status === "requested" || preview.status === "running")
    return (
      <p className="pt-2 text-body-sm text-foreground" role="status">
        <Trans>Preview in progress: it can take a few minutes.</Trans>
      </p>
    );
  const when = new Intl.DateTimeFormat(i18n.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(preview.finishedAt ?? preview.startedAt));
  const number = new Intl.NumberFormat(i18n.locale);
  return (
    <div className="pt-2 text-body-sm">
      <p className="text-foreground">
        <Trans>Last preview: {when}</Trans>
      </p>
      {preview.reason ? <p className="text-muted-foreground">{preview.reason}</p> : null}
      {preview.rows.length ? (
        <table className="mt-2 w-full text-start text-muted-foreground">
          <thead>
            <tr>
              <th className="pe-3 text-start font-medium">
                <Trans>Agent</Trans>
              </th>
              <th className="pe-3 text-end font-medium">
                <Trans>Documents</Trans>
              </th>
              <th className="pe-3 text-end font-medium">
                <Trans>Bytes now</Trans>
              </th>
              <th className="pe-3 text-end font-medium">
                <Trans>Bytes after</Trans>
              </th>
              <th className="pe-3 text-end font-medium">
                <Trans>Entries</Trans>
              </th>
              <th className="text-end font-medium">
                <Trans>To remove</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row) => (
              <tr key={row.botId ?? "common"}>
                <td className="pe-3">
                  {row.botName ??
                    (row.botId ? (
                      <Trans>Agent not visible to you</Trans>
                    ) : (
                      <Trans>Common memory</Trans>
                    ))}
                </td>
                <td className="pe-3 text-end">{number.format(row.documents)}</td>
                <td className="pe-3 text-end">{number.format(row.bytes)}</td>
                <td className="pe-3 text-end">{number.format(row.bytesAfter)}</td>
                <td className="pe-3 text-end">{number.format(row.entries)}</td>
                <td className="text-end">{number.format(row.removable)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted-foreground">
          <Trans>Nothing to clean.</Trans>
        </p>
      )}
    </div>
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
  if (kind === "duplicate_deleted") return <Trans>identical copy deleted</Trans>;
  if (kind === "link_duplicate") return <Trans>link moved to the sheet that stays</Trans>;
  if (kind === "memory_cleaned") return <Trans>notes cleaned</Trans>;
  return <>{kind}</>;
}
