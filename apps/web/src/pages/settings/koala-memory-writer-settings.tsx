import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaMemoryWriterPreviewDto, KoalaMemoryWriterSwitchDto } from "@rakazo/contracts";
import { Button, OptionSelect, Switch } from "@rakazo/ui-web";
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
  const [picked, setPicked] = useState("");
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!status.data?.canManage) return null;
  const choices = status.data.choices ?? [];
  const keyOf = (value: { connectionId: string; modelId: string }) =>
    JSON.stringify([value.connectionId, value.modelId]);
  const selectedKey = picked || (status.data.modelChoice ? keyOf(status.data.modelChoice) : "");
  const selected = choices.find((option) => keyOf(option) === selectedKey);
  const save = (saved: KoalaMemoryWriterSwitchDto) =>
    client.setQueryData(queries.koalaMemoryWriter.get.queryKey(), saved);
  const change = (next: boolean) => {
    if (next && !selected) {
      setError("Scegli il modello aziendale da assegnare allo scrittore.");
      return;
    }
    setPending(true);
    setError(null);
    void rpc.koalaMemoryWriter
      .set({
        enabled: next,
        ...(next && selected
          ? { modelChoice: { connectionId: selected.connectionId, modelId: selected.modelId } }
          : {}),
      })
      .then(save)
      .catch((refusal: unknown) =>
        setError(
          errorCode(refusal) === "KOALA_WRITER_NEEDS_MODEL"
            ? "Scegli un modello aziendale disponibile e conferma."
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
          Lo scrittore legge le chat quando si fermano, comprese le chat private. Le note di una
          chat privata restano visibili ai suoi lettori. Gli agenti possono lasciare una nota. Il
          titolare o un amministratore conferma il modello aziendale per questo spazio.
        </p>
        <label className="block pt-2 text-body-sm" htmlFor={`${id}-model`}>
          Modello aziendale dello scrittore
          <OptionSelect
            id={`${id}-model`}
            aria-label="Modello aziendale dello scrittore"
            value={selectedKey}
            onValueChange={setPicked}
            disabled={pending}
            options={[
              { value: "", label: "Scegli il modello" },
              ...choices.map((option) => ({ value: keyOf(option), label: option.label })),
            ]}
          />
        </label>
        {status.data.stopped ? (
          <p
            role="alert"
            className="pt-2 text-body-sm text-destructive"
            data-testid="koala-memory-writer-stopped"
          >
            Lo scrittore è sospeso. La coda è conservata. Verifica le concessioni della chat e
            conferma un modello aziendale disponibile.
          </p>
        ) : null}
        {status.data.enabled && (status.data.stopped || picked) ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            data-testid="koala-memory-writer-confirm"
            disabled={pending || !selected}
            onClick={() => change(true)}
          >
            Conferma il modello aziendale
          </Button>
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
