import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaCheck } from "@rakazo/contracts";
import { Button, Spinner, toast } from "@rakazo/ui-web";
import { useQueryClient } from "@tanstack/react-query";
import { ListChecks, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { isValidElement, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { computersAreUnavailable } from "../../lib/computers/computer-sandbox";
import { errorText } from "../../lib/query/user-error";
import {
  koalaChecksBusy,
  refreshKoalaChecks,
  useKoalaCheckSummary,
  useKoalaChecks,
  useKoalaChecksClient,
} from "./koala-check-data";
import type { KoalaCheckDraft } from "./koala-check-dialog";
import { KoalaCheckDialog } from "./koala-check-dialog";
import { displayOrder, koalaCheckCount } from "./koala-check-format";
import type { KoalaCheckStartError } from "./koala-check-row";
import { KoalaCheckRow } from "./koala-check-row";

/**
 * Koala fork: whether computers are switched off on the server. The panel already receives the
 * computer block with the server's provider on it, so no new value travels through the shell.
 * With computers off the Computer tab has nothing to offer; the notice and "Check again" stay in
 * the Computer section of «Advanced».
 */
export function koalaComputersOff(computer: ReactNode): boolean {
  return (
    isValidElement<{ sandboxProvider?: string | null }>(computer) &&
    computersAreUnavailable(computer.props.sandboxProvider)
  );
}

/**
 * Koala fork: five tab names fit the agent panel down to a 360px screen. On a phone with a touch
 * screen the strip is 44px tall, so each tab is a full finger target.
 */
const KOALA_PANEL_TABS_CLASS =
  "w-full max-md:pointer-coarse:h-11 [&>[data-slot=tabs-trigger]]:px-1 [&>[data-slot=tabs-trigger]]:text-body-sm max-[380px]:[&>[data-slot=tabs-trigger]]:text-label";

/**
 * Koala fork: the class of the panel's tab strip. With computers off on the server it also takes
 * the Computer tab, the first one, off the strip; the original's own lines for that tab stay as
 * they are, which keeps the nightly merge from the original free of conflicts there.
 */
export function koalaPanelTabsClass(computer: ReactNode): string {
  return koalaComputersOff(computer)
    ? `${KOALA_PANEL_TABS_CLASS} [&>[data-slot=tabs-trigger]:first-child]:hidden`
    : KOALA_PANEL_TABS_CLASS;
}

/**
 * Koala fork: the "Checks" tab label, with a dot while a check is not respected. It lives in the
 * agent panel, so the panel's opening makes one light read; the open tab's list then takes over.
 */
export function KoalaChecksTabLabel({ botId }: { botId: string }) {
  const { data: list } = useKoalaChecks(botId, false);
  const summary = useKoalaCheckSummary(botId);
  const failed = list ? koalaCheckCount(list.checks).failed : Boolean(summary.data?.failed);
  return (
    <span className="inline-flex items-center gap-1.5">
      <Trans>Checks</Trans>
      {failed ? (
        <>
          <span
            data-testid="koala-checks-failed-dot"
            aria-hidden="true"
            className="size-1.5 rounded-full bg-foreground"
          />
          <span className="sr-only">
            <Trans>one check not respected</Trans>
          </span>
        </>
      ) : null}
    </span>
  );
}

function Header({
  checks,
  series,
  onRunAll,
  onStop,
  pending,
}: {
  checks: readonly KoalaCheck[];
  series: { total: number; done: number } | null;
  onRunAll: () => void;
  onStop: () => void;
  pending: boolean;
}) {
  const count = koalaCheckCount(checks);
  const passed = count.passed;
  const current = series ? Math.min(series.done + 1, series.total) : 0;
  const total = series?.total ?? 0;
  const summary = series ? (
    <Trans>
      Try {current} of {total}
    </Trans>
  ) : count.tried === 0 ? (
    plural(count.total, { one: "# check, never tried", other: "# checks, never tried" })
  ) : (
    plural(count.total, { one: `${passed} of # respected`, other: `${passed} of # respected` })
  );
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h3 data-testid="koala-checks-summary" className="text-body-lg font-semibold">
          {summary}
        </h3>
        {series ? (
          <Button
            variant="outline"
            className="h-8 rounded-[9px] px-3 text-body-sm"
            disabled={pending}
            onClick={onStop}
          >
            <Trans>Stop</Trans>
          </Button>
        ) : (
          <Button
            variant="outline"
            className="h-8 rounded-[9px] px-3 text-body-sm"
            disabled={pending || checks.length === 0}
            onClick={onRunAll}
          >
            <RotateCw size={14} strokeWidth={1.8} />
            <Trans>Try all again</Trans>
          </Button>
        )}
      </div>
      <p className="mt-2.5 text-label leading-[1.45] text-foreground/50">
        <Trans>
          The try takes no real action: the agent says what it would do, without tools. Tries run
          only by hand: each try uses two requests of your subscription.
        </Trans>
      </p>
    </div>
  );
}

function Empty({ botName }: { botName: string }) {
  return (
    <div data-testid="koala-checks-empty" className="mx-auto max-w-[300px] pt-10 text-center">
      <span className="mx-auto grid size-11 place-items-center rounded-xl bg-accent">
        <ListChecks size={20} strokeWidth={1.7} />
      </span>
      <h3 className="mt-4 text-heading3 font-semibold">
        <Trans>No checks yet</Trans>
      </h3>
      <p className="mt-1.5 text-body-sm text-muted-foreground">
        <Trans>
          When {botName} gets something wrong, open the menu of its reply and choose “Correct and
          remember”. The correction stays here and you can try it again whenever you want.
        </Trans>
      </p>
    </div>
  );
}

export function KoalaChecksTab({ botId, botName }: { botId: string; botName: string }) {
  const { t } = useLingui();
  const client = useKoalaChecksClient();
  const queryClient = useQueryClient();
  const list = useKoalaChecks(botId, true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<KoalaCheckDraft | null>(null);
  const [deleting, setDeleting] = useState<KoalaCheck | null>(null);
  const [startErrors, setStartErrors] = useState<ReadonlyMap<string, KoalaCheckStartError>>(
    new Map(),
  );
  const [pending, setPending] = useState(false);
  const frozen = useRef<string[] | null>(null);
  const [now, setNow] = useState(() => new Date());
  const data = list.data;
  const busy = koalaChecksBusy(data);
  // Times like "now" age with each reread; at rest they are read when the tab opens.
  useEffect(() => setNow(new Date()), [data]);
  // "now" and "today 9:12" age while the tab stays open, with no call to the service.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  if (!data) {
    frozen.current = null;
  } else if (busy) {
    frozen.current ??= data.checks.map((check) => check.id);
  } else {
    frozen.current = null;
  }
  const checks = data ? displayOrder(data.checks, frozen.current) : [];
  const refresh = () => refreshKoalaChecks(queryClient, botId);

  async function act(work: () => Promise<unknown>) {
    setPending(true);
    try {
      await work();
    } catch (cause) {
      toast.error(errorText(cause, t`Could not start the try. Try again.`));
    } finally {
      setPending(false);
      await refresh();
    }
  }

  async function run(check: KoalaCheck) {
    setStartErrors((current) => {
      const next = new Map(current);
      next.delete(check.id);
      return next;
    });
    try {
      await client.run({ checkId: check.id });
    } catch (cause) {
      const message = errorText(cause, t`Could not start the try. Try again.`);
      const at = new Date().toISOString();
      setStartErrors((current) => new Map(current).set(check.id, { message, at }));
      toast.error(message);
    }
    await refresh();
  }

  if (list.isPending)
    return (
      <div className="grid place-items-center py-10">
        <Spinner />
      </div>
    );
  if (list.isError && !data)
    return (
      <p role="alert" className="px-1 text-body-sm text-destructive">
        {errorText(list.error, t`Could not load the checks.`)}
      </p>
    );
  if (!checks.length) return <Empty botName={botName} />;
  return (
    <div data-testid="koala-checks" className="space-y-4 pt-1">
      <Header
        checks={checks}
        series={data?.series ?? null}
        pending={pending}
        onRunAll={() => {
          // A new series replaces every try that could not start.
          setStartErrors(new Map());
          void act(() => client.runAll({ botId }));
        }}
        onStop={() => void act(() => client.stopAll({ botId }))}
      />
      <ul className="-mx-2.5 space-y-0.5">
        {checks.map((check) => (
          <KoalaCheckRow
            key={check.id}
            check={check}
            now={now}
            open={openId === check.id}
            startError={startErrors.get(check.id)}
            onToggle={() => setOpenId((current) => (current === check.id ? null : check.id))}
            onRun={() => void run(check)}
            onEdit={() =>
              setEditing({
                mode: "edit",
                botId,
                botName,
                checkId: check.id,
                situation: check.situation,
                expectedRule: check.expectedRule,
              })
            }
            onDelete={() => setDeleting(check)}
          />
        ))}
      </ul>
      {editing ? <KoalaCheckDialog draft={editing} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <KoalaCheckDelete
          check={deleting}
          botName={botName}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            if (openId === deleting.id) setOpenId(null);
            setDeleting(null);
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function KoalaCheckDelete({
  check,
  botName,
  onClose,
  onDeleted,
}: {
  check: KoalaCheck;
  botName: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useLingui();
  const client = useKoalaChecksClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rule = check.expectedRule;
  return (
    <ConfirmDialog
      onCancel={onClose}
      busy={busy}
      error={error}
      title={<Trans>Delete this check?</Trans>}
      description={
        <Trans>
          “{rule}” can no longer be tried again. The rule stays in the instructions of {botName}.
        </Trans>
      }
      confirmLabel={<Trans>Delete</Trans>}
      onConfirm={() => {
        setBusy(true);
        setError(null);
        void client
          .remove({ checkId: check.id })
          .then(onDeleted)
          .catch((cause: unknown) => setError(errorText(cause, t`Could not delete the check.`)))
          .finally(() => setBusy(false));
      }}
    />
  );
}
