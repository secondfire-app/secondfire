import { Trans, useLingui } from "@lingui/react/macro";
import { Button, toast } from "@secondfire/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Notice } from "../../components/Notice";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { downloadArtifactBlob } from "../../lib/pages/artifact-open";
import { useQueryUserId } from "../../lib/query/query";
import {
  recheckSessionOnUnauthorized,
  selectedSpaceId,
  withSpaceHeaders,
} from "../../lib/query/rpc";
import { useBoundSpaceId } from "../../lib/query/space-rpc";

const memoryPath = "/api/secondfire/organization-memory";
type Grant = {
  id: string;
  room: "private" | "shared";
  state: "requested" | "granted" | "withdrawn";
};
type Consent = { enabled: boolean; grants: Grant[] };

async function request(spaceId: string | null, path: string, init?: RequestInit) {
  const response = await fetch(memoryPath + path, {
    ...init,
    headers: withSpaceHeaders(init?.headers, spaceId),
  });
  if (!response.ok) {
    recheckSessionOnUnauthorized(response.status);
    throw new Error("Memory request failed");
  }
  return response;
}

function useConsent(spaceId: string | null) {
  const userId = useQueryUserId();
  const queryKey = ["koala-memory-consent", userId, spaceId];
  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    queryFn: async ({ signal }): Promise<Consent> =>
      (await request(spaceId, "/consent", { signal })).json(),
    retry: false,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  return { query, queryKey, spaceId };
}

export function SecondfireMemoryConsentRequest({ onOpen }: { onOpen: () => void }) {
  const boundSpace = useBoundSpaceId();
  const { query } = useConsent(boundSpace === undefined ? selectedSpaceId() : boundSpace);
  if (!query.data?.grants.some(({ state }) => state === "requested")) return null;
  return (
    <Notice tone="warning" className="mx-3 my-2">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Trans>Can agents using external models read your memory in this space?</Trans>
        <Button size="sm" variant="secondary" onClick={onOpen}>
          <Trans>Review consent</Trans>
        </Button>
      </span>
    </Notice>
  );
}

export function SecondfireMemoryArchiveRow({
  spaceId,
  scope,
}: {
  spaceId: string | null;
  scope: "organization" | "person";
}) {
  const { t } = useLingui();
  const download = useMutation({
    mutationFn: async () => {
      const file = await (await request(spaceId, `/archive/${scope}`)).blob();
      downloadArtifactBlob(`koala-memory-${scope}.zip`, file);
    },
    onError: () => toast.error(t`The memory archive is temporarily unavailable.`),
  });
  return (
    <SettingsRow
      label={
        scope === "organization" ? (
          <Trans>Organization memory archive</Trans>
        ) : (
          <Trans>Your memory archive</Trans>
        )
      }
      control={
        <Button
          size="sm"
          variant="secondary"
          disabled={download.isPending}
          aria-busy={download.isPending}
          onClick={() => download.mutate()}
        >
          <Trans>Download ZIP</Trans>
        </Button>
      }
    />
  );
}

export function SecondfireMemoryPrivacySettings({ spaceId }: { spaceId?: string | null } = {}) {
  const { t } = useLingui();
  const boundSpace = useBoundSpaceId();
  const resolvedSpace = spaceId !== undefined ? spaceId : (boundSpace ?? selectedSpaceId());
  const { query, queryKey, spaceId: activeSpace } = useConsent(resolvedSpace);
  const cache = useQueryClient();
  const consent = useMutation({
    mutationFn: async ({ id, grant }: { id: string; grant: boolean }): Promise<Consent> =>
      (
        await request(activeSpace, "/consent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, grant }),
        })
      ).json(),
    onSuccess: (value) => cache.setQueryData(queryKey, value),
    onError: () => toast.error(t`Could not update memory consent. Try again.`),
  });
  if (!query.data?.enabled && !query.data?.grants.length) return null;
  return (
    <SettingsGroup title={<Trans>Memory privacy</Trans>}>
      {query.data.grants.map(({ id, room, state }) => (
        <SettingsRow
          key={id}
          label={
            room === "private" ? (
              <Trans>External models in private chats</Trans>
            ) : (
              <Trans>External models in shared chats</Trans>
            )
          }
          description={state === "requested" ? <Trans>Consent requested</Trans> : undefined}
          control={
            <Button
              size="sm"
              variant="secondary"
              disabled={consent.isPending}
              onClick={() => consent.mutate({ id, grant: state !== "granted" })}
            >
              {state === "granted" ? (
                <Trans>Withdraw consent</Trans>
              ) : (
                <Trans>Allow memory access</Trans>
              )}
            </Button>
          }
        />
      ))}
      {query.data.enabled && <SecondfireMemoryArchiveRow spaceId={activeSpace} scope="person" />}
    </SettingsGroup>
  );
}
