import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Field, FieldLabel, Input, Switch } from "@rakazo/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";

type Connection = { enabled: boolean; baseUrl: string | null };
type Action =
  | { action: "connect"; baseUrl: string; key: string }
  | { action: "enable" | "disable" | "rotate" };

async function request<T>(spaceId: string, action?: Action, signal?: AbortSignal, visible = false) {
  const response = await fetch(`/api/koala-pilot/organization-memory${visible ? "/visible" : ""}`, {
    method: action ? "POST" : "GET",
    signal,
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-rakazo-space-id": spaceId },
    body: action ? JSON.stringify(action) : undefined,
  });
  if (!response.ok) throw new Error("Arkbrain request failed.");
  return (await response.json()) as T;
}

export function KoalaOrganizationMemorySettings({ spaceId }: { spaceId: string }) {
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
  const mutation = useMutation({
    mutationFn: (action: Action) => request<Connection>(spaceId, action),
    onSuccess: (value) => {
      client.setQueryData(queryKey, value);
      setConnecting(false);
      setKey("");
    },
  });
  if (!connection.data) return null;
  const { enabled, baseUrl: savedUrl } = connection.data;
  return (
    <SettingsGroup>
      <SettingsRow
        label={<Trans>Arkbrain</Trans>}
        control={
          <Switch
            checked={enabled || connecting}
            disabled={mutation.isPending}
            aria-label={t`Arkbrain`}
            onCheckedChange={(checked) => {
              if (savedUrl) mutation.mutate({ action: checked ? "enable" : "disable" });
              else setConnecting(checked);
            }}
          />
        }
      />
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
              <Trans>Arkbrain HTTPS address</Trans>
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
          <Button type="submit" disabled={mutation.isPending}>
            <Trans>Connect Arkbrain</Trans>
          </Button>
        </form>
      )}
      {enabled && (
        <SettingsRow
          label={<Trans>Administrator key</Trans>}
          control={
            <Button
              variant="secondary"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ action: "rotate" })}
            >
              <Trans>Rotate key</Trans>
            </Button>
          }
        />
      )}
      {mutation.isError && (
        <p role="alert" className="px-3 py-2 text-sm">
          <Trans>Arkbrain could not complete the request. Try again.</Trans>
        </p>
      )}
    </SettingsGroup>
  );
}

export function KoalaConnectedMemory({ spaceId }: { spaceId: string }) {
  const visible = useQuery({
    queryKey: ["koala-organization-memory-visible", spaceId],
    queryFn: ({ signal }) => request<{ enabled: boolean }>(spaceId, undefined, signal, true),
    retry: false,
  });
  if (!visible.data?.enabled) return null;
  return (
    <p className="p-4 text-muted-foreground">
      <Trans>Arkbrain is connected. Memory is read-only.</Trans>
    </p>
  );
}
