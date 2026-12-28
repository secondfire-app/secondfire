import { Trans, useLingui } from "@lingui/react/macro";
import {
  secondfireMemoryErrorText,
  secondfireMemoryMoveStopped,
  secondfireMemoryReviewKind,
  secondfireMemoryReviewProblem,
} from "@secondfire/i18n/secondfire-memory-errors"; // SECONDFIRE: memory
import { Button, Field, FieldLabel, Input, Switch } from "@secondfire/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Unplug } from "lucide-react";
import { lazy, Suspense, useId, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Notice } from "../../components/Notice";
import { PageLoading } from "../../components/PageLoading";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";

import { SecondfireMemoryArchiveRow } from "./secondfire-memory-privacy";

const MemoryHost = lazy(() => import("@secondfire/secondfire-guide/memory"));

type ReviewItem = {
  kind: string;
  title: string;
  space: string | null;
  code: string;
};
type Migration = {
  direction: "to_arkbrain" | "to_base";
  phase: "running" | "stopped" | "done";
  reason: string | null;
  total: number;
  done: number;
  review: ReviewItem[];
};
type Connection = {
  enabled: boolean;
  status: "off" | "active" | "migrating" | "migrating_back";
  baseUrl: string | null;
  migration: Migration | null;
  restore: boolean;
  syncDelayed?: boolean;
  skipped?: number;
};
type Action =
  | { action: "connect"; baseUrl: string; key: string }
  | { action: "disconnect"; confirm: "disconnect" }
  | { action: "enable" | "return" | "cancel" | "restore" | "rotate" };

async function request<T>(spaceId: string, action?: Action, signal?: AbortSignal) {
  const response = await fetch("/api/secondfire/organization-memory", {
    method: action ? "POST" : "GET",
    signal,
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-rakazo-space-id": spaceId },
    body: action ? JSON.stringify(action) : undefined,
  });
  if (!response.ok) throw new Error("Arkbrain request failed.");
  return (await response.json()) as T;
}

function MigrationState({
  migration,
  busy,
  onCancel,
  onRetry,
}: {
  migration: Migration;
  busy: boolean;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const toArkbrain = migration.direction === "to_arkbrain";
  if (migration.phase === "running")
    return (
      <SettingsRow
        label={
          toArkbrain ? (
            <Trans>Moving memory to Arkbrain</Trans>
          ) : (
            <Trans>Bringing notes back to Secondfire</Trans>
          )
        }
        description={
          migration.total ? (
            <Trans>
              {migration.done} of {migration.total} documents. Memory changes wait until it ends.
            </Trans>
          ) : (
            <Trans>Memory changes wait until it ends.</Trans>
          )
        }
        control={
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            <Trans>Cancel</Trans>
          </Button>
        }
      />
    );
  if (migration.phase !== "stopped") return null;
  return (
    <div className="space-y-2 px-3 py-2">
      <Notice tone={migration.review.length ? "warning" : "error"}>
        {migration.review.length ? (
          toArkbrain ? (
            <Trans>
              Review these documents in Secondfire, then try again. Memory stays in Secondfire.
            </Trans>
          ) : (
            <Trans>Review these documents, then try again. Memory stays in Arkbrain.</Trans>
          )
        ) : (
          secondfireMemoryMoveStopped(migration.reason)
        )}
      </Notice>
      {migration.review.length > 0 && (
        <ul className="space-y-1 text-body-sm">
          {migration.review.map((item, index) => (
            <li key={index} className="flex justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate">{item.title}</div>
                <div className="flex flex-wrap gap-x-2 text-muted-foreground">
                  <span>{secondfireMemoryReviewKind(item.kind)}</span>
                  {item.space && <span>{item.space}</span>}
                </div>
              </div>
              <span className="text-right text-muted-foreground">
                {secondfireMemoryReviewProblem(item.code)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Button variant="secondary" disabled={busy} onClick={onRetry}>
        <Trans>Try again</Trans>
      </Button>
    </div>
  );
}

export function SecondfireOrganizationMemorySettings({ spaceId }: { spaceId: string }) {
  const { t } = useLingui();
  const client = useQueryClient();
  const queryKey = ["koala-organization-memory", spaceId];
  const connection = useQuery({
    queryKey,
    queryFn: ({ signal }) => request<Connection>(spaceId, undefined, signal),
    retry: false,
  });
  const id = useId();
  const [baseUrl, setBaseUrl] = useState("");
  const [key, setKey] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState<"return" | "cold" | "cold-again" | null>(null);
  const mutation = useMutation({
    mutationFn: (action: Action) => request<Connection>(spaceId, action),
    onSuccess: (value) => {
      client.setQueryData(queryKey, value);
      setConnecting(false);
      setConfirming(null);
      setKey("");
    },
  });
  if (!connection.data) return null;
  const { status, baseUrl: savedUrl, migration, restore, skipped, syncDelayed } = connection.data;
  const moving = status === "migrating" || status === "migrating_back";
  const busy = mutation.isPending;
  return (
    <SettingsGroup>
      {status === "active" && <SecondfireMemoryArchiveRow spaceId={spaceId} scope="organization" />}
      <SettingsRow
        label={<Trans>Arkbrain</Trans>}
        description={syncDelayed ? <Trans>Arkbrain synchronization is delayed.</Trans> : undefined}
        control={
          <Switch
            checked={status !== "off" || connecting}
            disabled={busy || moving}
            aria-label={t`Arkbrain`}
            onCheckedChange={(checked) => {
              if (!checked) setConfirming("return");
              else if (savedUrl) mutation.mutate({ action: "enable" });
              else setConnecting(true);
            }}
          />
        }
      />
      {migration && (
        <MigrationState
          migration={migration}
          busy={busy}
          onCancel={() => mutation.mutate({ action: "cancel" })}
          onRetry={() =>
            mutation.mutate({ action: migration.direction === "to_arkbrain" ? "enable" : "return" })
          }
        />
      )}
      {connecting && (
        <form
          className="space-y-3 px-3 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate({ action: "connect", baseUrl, key });
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-address`}>
              <Trans>Arkbrain address</Trans>
            </FieldLabel>
            <Input
              required
              id={`${id}-address`}
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-key`}>
              <Trans>Arkbrain administrator key</Trans>
            </FieldLabel>
            <Input
              required
              id={`${id}-key`}
              type="password"
              autoComplete="off"
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy}>
            <Trans>Connect Arkbrain</Trans>
          </Button>
        </form>
      )}
      {status === "active" && (
        <SettingsRow
          label={<Trans>Administrator key</Trans>}
          control={
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => mutation.mutate({ action: "rotate" })}
            >
              <Trans>Rotate key</Trans>
            </Button>
          }
        />
      )}
      {restore && (
        <SettingsRow
          label={<Trans>Encrypted archive</Trans>}
          control={
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => mutation.mutate({ action: "restore" })}
            >
              <Trans>Restore memory</Trans>
            </Button>
          }
        />
      )}
      {skipped !== undefined && skipped > 0 && (
        <Notice tone="warning" className="mx-3 my-2">
          <Trans>{skipped} items belonged to deleted spaces or bots and were left out.</Trans>
        </Notice>
      )}
      {(status === "active" || status === "migrating_back") && (
        <SettingsRow
          label={<Trans>Arkbrain server lost</Trans>}
          control={
            <Button
              variant="destructive-secondary"
              disabled={busy}
              onClick={() => setConfirming("cold")}
            >
              <Unplug />
              <Trans>Disconnect cold</Trans>
            </Button>
          }
        />
      )}
      {mutation.isError && (
        <Notice tone="error" className="mx-3 my-2">
          {secondfireMemoryErrorText(mutation.error) ?? (
            <Trans>Arkbrain could not complete the request. Try again.</Trans>
          )}
        </Notice>
      )}
      <ConfirmDialog
        open={confirming === "return"}
        onCancel={() => setConfirming(null)}
        busy={busy}
        variant="default"
        title={<Trans>Bring notes back to Secondfire and disconnect?</Trans>}
        description={<Trans>Memory changes wait until every note is back in Secondfire.</Trans>}
        confirmLabel={<Trans>Bring notes back</Trans>}
        onConfirm={() => mutation.mutate({ action: "return" })}
      />
      <ConfirmDialog
        open={confirming === "cold"}
        onCancel={() => setConfirming(null)}
        title={<Trans>Disconnect without copying notes back?</Trans>}
        description={
          <Trans>
            Use this only if the Arkbrain server is gone. Secondfire starts with empty memory, and
            you can restore it from the encrypted archive.
          </Trans>
        }
        confirmLabel={<Trans>Continue</Trans>}
        onConfirm={() => setConfirming("cold-again")}
      />
      <ConfirmDialog
        open={confirming === "cold-again"}
        onCancel={() => setConfirming(null)}
        busy={busy}
        title={<Trans>Disconnect Arkbrain now?</Trans>}
        description={
          <Trans>Notes written since the move to Arkbrain are not in the archive.</Trans>
        }
        confirmLabel={<Trans>Disconnect cold</Trans>}
        onConfirm={() => mutation.mutate({ action: "disconnect", confirm: "disconnect" })}
      />
    </SettingsGroup>
  );
}

export function SecondfireConnectedMemory({
  spaceId,
  watch,
}: {
  spaceId: string;
  watch: (spaceId: string, refresh: () => void) => () => void;
}) {
  const { t } = useLingui();
  return (
    <Suspense fallback={<PageLoading />}>
      <MemoryHost
        spaceId={spaceId}
        watch={watch}
        copy={{
          approve: t`Approve`,
          reject: t`Reject`,
          errorText: secondfireMemoryErrorText,
          masked: t`Some information was masked before saving.`,
          unreadable: t`Saved, but unavailable to read.`,
        }}
      />
    </Suspense>
  );
}
