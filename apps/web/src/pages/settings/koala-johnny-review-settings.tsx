import { Trans, useLingui } from "@lingui/react/macro";
import { ORPCError } from "@orpc/client";
import type { KoalaJohnnyReviewSettingDto } from "@rakazo/contracts";
import { Button, Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/** While a check runs, its state is read again this often. */
const RUNNING_REFRESH_MS = 15_000;

function clock(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale || "it", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function hour(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale || "it", { hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );
}

/** When the server refused a check because one was asked less than 15 minutes ago. */
function nextAtOf(error: unknown): string | null {
  if (!(error instanceof ORPCError) || error.status !== 429) return null;
  const nextAt = (error.data as { nextAt?: unknown } | undefined)?.nextAt;
  return typeof nextAt === "string" ? nextAt : null;
}

/** The last check of the space: when, and whether it is in progress, done or failed. */
function KoalaJohnnyLastCheck({ status }: { status: KoalaJohnnyReviewSettingDto }) {
  const { t, i18n } = useLingui();
  const last = status.lastCheck;
  if (!last)
    return (
      <p data-testid="koala-johnny-last-check" className="pt-1 text-body-sm text-muted-foreground">
        <Trans>No check yet.</Trans>
      </p>
    );
  const when = clock(last.at, i18n.locale);
  const state =
    last.status === "running"
      ? t({ message: "in progress", context: "check" })
      : last.status === "done"
        ? t({ message: "done", context: "check" })
        : t({ message: "failed", context: "check" });
  return (
    <p data-testid="koala-johnny-last-check" className="pt-1 text-body-sm text-muted-foreground">
      {t`Last check: ${when} · ${state}`}
    </p>
  );
}

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: the space switch in Settings → Labs.
 * Everyone in the company sees it and the last check; only the owner and the company
 * administrators change it, and ask Johnny for a check now (at most one every 15 minutes). Off by
 * default. While it is on, every chat of the space says so (koala-johnny-review-notice.tsx).
 */
export function KoalaJohnnyReviewSettings() {
  const { t, i18n } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const status = useQuery({
    ...queries.koalaJohnnyReview.get.queryOptions(),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.lastCheck?.status === "running" ? RUNNING_REFRESH_MS : false,
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  if (!status.data?.available) return null;
  const { enabled, canManage } = status.data;
  const save = (saved: KoalaJohnnyReviewSettingDto) =>
    client.setQueryData(queries.koalaJohnnyReview.get.queryKey(), saved);
  const askNow = () => {
    setChecking(true);
    setCheckNote(null);
    void rpc.koalaJohnnyReview
      .check()
      .then((saved) => {
        save(saved);
        setCheckNote(t`Johnny is checking the chats now: the report goes to the technical team.`);
      })
      .catch((failure: unknown) => {
        const nextAt = nextAtOf(failure) ?? status.data?.nextCheckAt ?? null;
        const time = nextAt ? hour(nextAt, i18n.locale) : null;
        setCheckNote(
          time
            ? t`Johnny checked less than 15 minutes ago. You can ask again from ${time}.`
            : t`Could not ask Johnny for a check. Try again.`,
        );
        void client.invalidateQueries({ queryKey: queries.koalaJohnnyReview.get.queryKey() });
      })
      .finally(() => setChecking(false));
  };
  return (
    <SettingsGroup data-testid="koala-johnny-review">
      <SettingsRow
        label={
          <label htmlFor={id}>
            <Trans>Johnny reads the chats to find errors (experimental)</Trans>
          </label>
        }
        control={
          <Switch
            id={id}
            data-testid="koala-johnny-review-toggle"
            checked={enabled}
            disabled={pending || !canManage}
            onCheckedChange={(next) => {
              setPending(true);
              setError(null);
              void rpc.koalaJohnnyReview
                .set({ enabled: next })
                .then(save)
                .catch(() => setError(t`Could not change Johnny's reading. Try again.`))
                .finally(() => setPending(false));
            }}
          />
        }
      >
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>
            Johnny, Koala's technical support, reads every chat of this space, private ones too, in
            read only, and once a day looks for errors. While it is on, every chat says so.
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
        {enabled ? (
          <div className="pt-3">
            {canManage ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="koala-johnny-check-now"
                disabled={checking}
                onClick={askNow}
              >
                <Trans>Have Johnny check now</Trans>
              </Button>
            ) : null}
            <KoalaJohnnyLastCheck status={status.data} />
            {checkNote ? (
              <p role="status" className="pt-1 text-body-sm text-muted-foreground">
                {checkNote}
              </p>
            ) : null}
          </div>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}
