import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaMemoryWriterPreviewDto, KoalaMemoryWriterSwitchDto } from "@rakazo/contracts";
import { Button, Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { errorCode } from "../../lib/query/user-error";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental: the space switch
 * «Scrittore unico della memoria» in Settings → Labs, and the count of what a one-time tidy-up of
 * today's memory would change. Only the owner and the company administrators see them. The count
 * shows numbers and never a word of the memory.
 */
const WAITING = new Set(["requested", "running"]);

export function KoalaMemoryWriterSettings() {
  const { t, i18n } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const status = useQuery({ ...queries.koalaMemoryWriter.get.queryOptions(), retry: false });
  const count = useQuery({
    ...queries.koalaMemoryWriter.preview.queryOptions(),
    retry: false,
    // A count that waits or runs is looked at again until it ends.
    refetchInterval: (query) =>
      WAITING.has(query.state.data?.preview?.status ?? "") ? 5000 : false,
  });
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!status.data?.canManage) return null;
  const save = (saved: KoalaMemoryWriterSwitchDto) =>
    client.setQueryData(queries.koalaMemoryWriter.get.queryKey(), saved);
  const change = (next: boolean) => {
    setPending(true);
    setError(null);
    void rpc.koalaMemoryWriter
      .set({ enabled: next })
      .then(save)
      .catch((refusal: unknown) =>
        setError(
          errorCode(refusal) === "KOALA_WRITER_NEEDS_MODEL"
            ? t`To turn on the writer of the memory you need a connected model: the writer uses yours. Connect one in the settings, then try again.`
            : t`Could not change the writer of the memory. Try again.`,
        ),
      )
      .finally(() => setPending(false));
  };
  const preview: KoalaMemoryWriterPreviewDto | null = count.data?.preview ?? null;
  const waiting = asking || WAITING.has(preview?.status ?? "");
  const number = (value: number) => new Intl.NumberFormat(i18n.locale).format(value);
  const counts = preview?.status === "finished" ? preview.counts : null;
  const rows: Array<[ReactNode, string]> = counts
    ? [
        [<Trans key="documents">Documents read</Trans>, number(counts.documents)],
        [<Trans key="lines">Lines</Trans>, number(counts.lines)],
        [<Trans key="kept">Lines that stay</Trans>, number(counts.kept)],
        [<Trans key="merged">Duplicates merged</Trans>, number(counts.merged)],
        [<Trans key="superseded">Outdated lines removed</Trans>, number(counts.superseded)],
        [<Trans key="confirm">Pairs to confirm</Trans>, number(counts.toConfirm)],
        [<Trans key="paragraphs">Long paragraphs to split</Trans>, number(counts.paragraphs)],
        [
          <Trans key="size">Size before and after</Trans>,
          `${number(counts.bytesBefore)} → ${number(counts.bytesAfter)} byte`,
        ],
        [<Trans key="calls">Model calls</Trans>, number(counts.modelCalls)],
        ...(counts.incomplete
          ? ([
              [<Trans key="incomplete">Documents not finished</Trans>, number(counts.incomplete)],
            ] as Array<[ReactNode, string]>)
          : []),
      ]
    : [];
  return (
    <SettingsGroup data-testid="koala-memory-writer">
      <SettingsRow
        label={
          <label htmlFor={id}>
            <Trans>Single writer of the memory (experimental)</Trans>
          </label>
        }
        control={
          <Switch
            id={id}
            data-testid="koala-memory-writer-toggle"
            checked={status.data.enabled}
            disabled={pending}
            onCheckedChange={change}
          />
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            Koala writes the memory by itself, reading each chat when it goes quiet. The agents no
            longer write it: they can only leave a note. What is said in a private chat stays in the
            notes of that chat. To read the chats, also the private ones of other people, it uses
            the model connected by the person who turns this on. Applies to the whole space.
          </Trans>
        </p>
        {status.data.lentByMe ? (
          <p className="pt-1 text-body-sm text-muted-foreground">
            <Trans>It is using your model.</Trans>
          </p>
        ) : null}
        {status.data.stopped ? (
          <div
            role="alert"
            className="pt-2 text-body-sm text-destructive"
            data-testid="koala-memory-writer-stopped"
          >
            <p>
              <Trans>
                The writer is stopped: the model of the person who turned it on is missing.
              </Trans>
            </p>
            <p className="pt-1 text-muted-foreground">
              <Trans>
                Until it starts again nobody writes the memory. If you have a model connected you
                can lend yours.
              </Trans>
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              data-testid="koala-memory-writer-lend"
              disabled={pending}
              onClick={() => change(true)}
            >
              <Trans>Use my model</Trans>
            </Button>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="pt-2 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
      </SettingsRow>
      <SettingsRow
        label={<Trans>Count what would change</Trans>}
        control={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="koala-memory-writer-count"
            disabled={waiting}
            onClick={() => {
              setAsking(true);
              setError(null);
              void rpc.koalaMemoryWriter
                .requestPreview()
                .then((saved) =>
                  client.setQueryData(queries.koalaMemoryWriter.preview.queryKey(), saved),
                )
                .catch(() => setError(t`Could not ask for the count. Try again.`))
                .finally(() => setAsking(false));
            }}
          >
            <Trans>Count</Trans>
          </Button>
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            Before turning it on: counts what a one-time tidy-up of today's memory would change.
            Numbers only, nothing is written.
          </Trans>
        </p>
        {waiting ? (
          <p
            className="pt-2 text-body-sm text-muted-foreground"
            data-testid="koala-memory-writer-counting"
          >
            <Trans>Counting… it can take a few minutes.</Trans>
          </p>
        ) : null}
        {preview?.status === "failed" ? (
          <p role="alert" className="pt-2 text-body-sm text-destructive">
            {preview.error}
          </p>
        ) : null}
        {counts ? (
          <dl className="pt-2 text-body-sm" data-testid="koala-memory-writer-counts">
            {rows.map(([label, value], index) => (
              <div key={index} className="flex flex-wrap justify-between gap-x-4 py-0.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
            {counts.model === null ? (
              <p className="pt-1 text-muted-foreground">
                <Trans>No model connected: only identical lines were counted.</Trans>
              </p>
            ) : null}
          </dl>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}
