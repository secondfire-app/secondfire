import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@secondfire/chat-ui/hooks";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import { useReducer, useSyncExternalStore } from "react";
import { appVisible } from "../../lib/platform/app-visible";
import { useOnline } from "../online";

export type RowProgress = {
  done: number;
  total: number;
  text: string;
  amount: string;
};

/** A single expiry for the tile, day and lists. A lost signal must never leave a stale count. */
export function useRowProgress(working: readonly HomeJob[], fresh: boolean) {
  const { t } = useLingui();
  const online = useOnline();
  const visible = useSyncExternalStore(appVisible.watch, appVisible.now);
  const [, check] = useReducer((n: number) => n + 1, 0);
  const progress = new Map<string, RowProgress>();
  const now = Date.now();
  let first = Infinity;
  if (fresh && online && visible) {
    for (const { run } of working) {
      const step = run.home?.progress;
      if (run.status !== "running" || step?.unit !== "rows") continue;
      const { done, total } = step;
      const expiresAt = Date.parse(step.expiresAt);
      if (!(expiresAt > now && expiresAt <= now + 30_000 && done > 0 && done < total)) continue;
      first = Math.min(first, expiresAt);
      progress.set(run.runId, {
        done,
        total,
        text: t`Updating rows, ${ph({ done })} of ${ph({ total })}`,
        amount: t({ context: "rows updated", message: `${done} of ${total}` }),
      });
    }
  }
  useTimeout(check, Number.isFinite(first) ? first - now : null, first);
  return progress;
}

export function RowBar({ step }: { step: RowProgress }) {
  return (
    <span className="look-step-count" aria-hidden="true">
      <i style={{ width: `${(100 * step.done) / step.total}%` }} />
    </span>
  );
}

export function JobProgress({ step }: { step: RowProgress }) {
  const { done, total } = step;
  return (
    <div className="look-row-parts">
      <p>
        <Trans context="rows updated">
          <b>{done}</b> of {total}
        </Trans>
      </p>
      <RowBar step={step} />
    </div>
  );
}
