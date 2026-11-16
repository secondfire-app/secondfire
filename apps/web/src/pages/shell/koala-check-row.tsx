import { i18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaCheck } from "@rakazo/contracts";
import { Button, cn } from "@rakazo/ui-web";
import { RotateCw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useKoalaCheckResult } from "./koala-check-data";
import type { KoalaCheckRowStatus, WhenParts } from "./koala-check-format";
import { rowStatus, shownOutcome, whenParts } from "./koala-check-format";
import { KoalaCheckMark } from "./koala-check-marks";

/** A try the screen could not start: what the service said and when. */
export type KoalaCheckStartError = { message: string; at: string };

/** Koala fork: one check in the Checks tab, and its details when open. */

function When({ parts }: { parts: WhenParts }) {
  if (parts.kind === "now") return <Trans>now</Trans>;
  if (parts.kind === "date") return <>{parts.date}</>;
  const time = parts.time;
  return parts.kind === "today" ? <Trans>today {time}</Trans> : <Trans>yesterday {time}</Trans>;
}

function StatusWord({ status }: { status: KoalaCheckRowStatus }) {
  switch (status) {
    case "failed":
      return <Trans>Not respected</Trans>;
    case "passed":
      return <Trans>Respected</Trans>;
    case "running":
      return <Trans>Trying</Trans>;
    case "queued":
      return <Trans>Waiting</Trans>;
    case "try-failed":
      return <Trans>Try failed</Trans>;
    default:
      return <Trans>Never tried</Trans>;
  }
}

function Author({ check, now }: { check: KoalaCheck; now: Date }) {
  const name = check.createdBy.name;
  const parts = whenParts(check.createdAt, now, i18n.locale || "it", false);
  return parts.kind === "today" ? (
    <Trans>by {name}, today</Trans>
  ) : (
    <Trans>
      by {name}, <When parts={parts} />
    </Trans>
  );
}

export function KoalaCheckRow({
  check,
  open,
  startError,
  now,
  onToggle,
  onRun,
  onEdit,
  onDelete,
}: {
  check: KoalaCheck;
  open: boolean;
  startError?: KoalaCheckStartError;
  now: Date;
  onToggle: () => void;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useLingui();
  const status = rowStatus(check, startError?.at);
  const outcome = shownOutcome(check);
  const busy = status === "running" || status === "queued";
  const strong = status === "failed" || status === "running";
  return (
    <li
      data-testid="koala-check-row"
      data-status={status}
      className={cn(
        "@container rounded-xl",
        open && "bg-accent",
        status === "queued" && "opacity-55",
      )}
    >
      <div className={cn("flex items-start gap-1 rounded-xl p-2.5", !open && "hover:bg-accent")}>
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-start gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <KoalaCheckMark status={status} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium text-foreground max-sm:text-body-lg">
              {check.expectedRule}
            </span>
            <span className="block truncate text-body-sm text-muted-foreground max-sm:text-body">
              {check.situation}
            </span>
            <span className="mt-0.5 flex items-baseline justify-between gap-3 text-label @max-[380px]:flex-col @max-[380px]:gap-0.5">
              <span
                className={cn(
                  "min-w-0 truncate @max-[380px]:overflow-visible @max-[380px]:whitespace-normal @max-[380px]:break-words",
                  strong ? "text-foreground" : "text-muted-foreground",
                  status === "failed" && "font-medium",
                )}
              >
                <StatusWord status={status} />
                {outcome?.finishedAt && !busy && status !== "never" && status !== "try-failed" ? (
                  <span className="font-normal text-muted-foreground">
                    , <When parts={whenParts(outcome.finishedAt, now, i18n.locale || "it")} />
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-right text-foreground/50 @max-[380px]:text-left @max-[380px]:break-words">
                <Author check={check} now={now} />
              </span>
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-label={t`Try again`}
          data-testid="koala-check-row-run"
          disabled={busy}
          onClick={onRun}
          className="grid size-7 shrink-0 place-items-center rounded-lg text-foreground/50 hover:bg-accent hover:text-foreground disabled:pointer-events-none max-sm:size-9"
        >
          <RotateCw size={16} strokeWidth={1.7} />
        </button>
      </div>
      {open ? (
        <KoalaCheckDetails
          check={check}
          status={status}
          startError={startError}
          onRun={onRun}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ) : null}
    </li>
  );
}

function Labelled({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-label text-foreground/50">{label}</div>
      <div className="text-body-sm leading-[1.5] break-words whitespace-pre-wrap text-foreground">
        {children}
      </div>
    </div>
  );
}

function Answer({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (node && !all) setLong(node.scrollHeight > node.clientHeight + 1);
  }, [all]);
  return (
    <div className="rounded-[10px] border border-border bg-background px-[11px] py-[9px]">
      <div
        ref={ref}
        data-testid="koala-check-answer"
        className={cn(
          "text-body-sm leading-[1.5] break-words whitespace-pre-wrap text-foreground",
          !all && "line-clamp-8",
        )}
      >
        {text}
      </div>
      {long && !all ? (
        <button
          type="button"
          className="mt-1 text-body-sm font-medium text-foreground underline-offset-4 hover:underline"
          onClick={() => setAll(true)}
        >
          <Trans>Show all</Trans>
        </button>
      ) : null}
    </div>
  );
}

function KoalaCheckDetails({
  check,
  status,
  startError,
  onRun,
  onEdit,
  onDelete,
}: {
  check: KoalaCheck;
  status: KoalaCheckRowStatus;
  startError?: KoalaCheckStartError;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const now = new Date();
  const locale = i18n.locale || "it";
  const result = useKoalaCheckResult(
    check.id,
    `${check.latest?.id ?? ""}:${check.lastVerdict?.id ?? ""}:${check.updatedAt}`,
  );
  const verdict = result.data?.lastVerdict ?? null;
  const latest = result.data?.latest ?? check.latest;
  const failure =
    status !== "try-failed"
      ? null
      : startError && (!latest || latest.createdAt < startError.at)
        ? { reason: startError.message, at: startError.at }
        : latest?.verdict === "error"
          ? { reason: latest.reason ?? "", at: latest.finishedAt ?? latest.createdAt }
          : null;
  const past = Boolean(failure);
  const busy = status === "running" || status === "queued";
  return (
    <div className="space-y-3 pr-3 pb-3 pl-10 max-sm:pr-2.5">
      <Labelled label={<Trans>The situation</Trans>}>{check.situation}</Labelled>
      <Labelled label={<Trans>What it should do</Trans>}>{check.expectedRule}</Labelled>
      {failure ? (
        <div data-testid="koala-check-failure" className="space-y-1">
          <div className="text-body-sm font-medium text-foreground">
            <Trans>
              Try failed, <When parts={whenParts(failure.at, now, locale)} />
            </Trans>
          </div>
          {failure.reason ? (
            <div className="text-body-sm leading-[1.5] text-foreground">{failure.reason}</div>
          ) : null}
          {verdict?.finishedAt ? (
            <div data-testid="koala-check-last-done" className="pt-1 text-label text-foreground/50">
              <Trans>
                Last successful try: <When parts={whenParts(verdict.finishedAt, now, locale)} />
              </Trans>
            </div>
          ) : null}
        </div>
      ) : null}
      {verdict ? (
        <>
          {verdict.response ? (
            <div className="space-y-1">
              <div className="text-label text-foreground/50">
                {past ? (
                  <Trans>What it would have done</Trans>
                ) : (
                  <Trans>What it would do now</Trans>
                )}
              </div>
              <Answer text={verdict.response} />
            </div>
          ) : null}
          <div className="space-y-1">
            <div className="text-label text-foreground/50">
              {verdict.verdict === "failed" ? (
                past ? (
                  <Trans>Why it was not respected</Trans>
                ) : (
                  <Trans>Why it is not respected</Trans>
                )
              ) : past ? (
                <Trans>Why it was respected</Trans>
              ) : (
                <Trans>Why it is respected</Trans>
              )}
            </div>
            <div className="text-body-sm leading-[1.5] text-foreground">{verdict.reason}</div>
            <div className="pt-1 text-label text-foreground/50">
              <Trans>Judgment given by Koala, it can be wrong.</Trans>
            </div>
          </div>
        </>
      ) : result.isPending || failure ? null : (
        <p className="text-body-sm text-muted-foreground">
          <Trans>Not tried yet.</Trans>
        </p>
      )}
      <div className="flex items-center gap-2 pt-1">
        <Button className="h-8 rounded-[9px] px-3 max-sm:h-[38px]" disabled={busy} onClick={onRun}>
          <RotateCw size={14} strokeWidth={1.8} />
          <Trans>Try again</Trans>
        </Button>
        <Button
          variant="outline"
          className="h-8 rounded-[9px] px-3 max-sm:h-[38px]"
          disabled={busy}
          onClick={onEdit}
        >
          <Trans>Edit</Trans>
        </Button>
        <Button
          variant="outline"
          className="ml-auto h-8 rounded-[9px] px-3 max-sm:h-[38px]"
          onClick={onDelete}
        >
          <Trans>Delete</Trans>
        </Button>
      </div>
    </div>
  );
}
