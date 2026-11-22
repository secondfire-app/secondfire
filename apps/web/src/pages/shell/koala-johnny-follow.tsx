import { Trans, useLingui } from "@lingui/react/macro";
import { Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/** The option can change while the chat is open: the line follows it within a minute. */
const REFRESH_MS = 60 * 1000;

function useJohnnyFollow(threadId: string | undefined) {
  const queries = useSpaceQueries();
  return useQuery(
    queries.koalaJohnnyFollow.get.queryOptions({
      input: { threadId: threadId ?? "" },
      enabled: Boolean(threadId),
      retry: false,
      refetchInterval: REFRESH_MS,
      refetchOnWindowFocus: true,
    }),
  );
}

/**
 * Koala fork, «Johnny segue questa chat» (22/11/2026): while the option is on, the chat says so
 * with a fixed line, so nobody writes there without knowing Johnny reads every message.
 */
export function KoalaJohnnyFollowNotice({ threadId }: { threadId: string | undefined }) {
  const follow = useJohnnyFollow(threadId);
  if (!follow.data?.follows) return null;
  return (
    <p
      role="note"
      data-testid="koala-johnny-follow-notice"
      className="pointer-events-auto bg-background px-6 pt-1 pb-2 text-center text-body-sm text-muted-foreground"
    >
      <Trans>Johnny follows this chat: he answers even without being named</Trans>
    </p>
  );
}

/**
 * The switch in the «Condivisa» sheet. Shown only where Johnny is among the people of the chat;
 * whoever opened the chat or an administrator changes it, everyone else sees it.
 */
export function KoalaJohnnyFollowSwitch({ threadId }: { threadId: string }) {
  const { t } = useLingui();
  const id = useId();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const follow = useJohnnyFollow(threadId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!follow.data?.available) return null;
  const { follows, canChange } = follow.data;
  return (
    <div data-testid="koala-johnny-follow" className="rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-body">
          <Trans>Johnny follows this chat</Trans>
        </label>
        <Switch
          id={id}
          data-testid="koala-johnny-follow-toggle"
          checked={follows}
          disabled={pending || !canChange}
          onCheckedChange={(next) => {
            setPending(true);
            setError(null);
            void rpc.koalaJohnnyFollow
              .set({ threadId, enabled: next })
              .then((saved) =>
                client.setQueryData(
                  queries.koalaJohnnyFollow.get.queryKey({ input: { threadId } }),
                  saved,
                ),
              )
              .catch(() => setError(t`Could not change this setting. Try again.`))
              .finally(() => setPending(false));
          }}
        />
      </div>
      <p className="pt-1 text-body-sm text-muted-foreground">
        <Trans>
          Every message a person writes here reaches Johnny, even without @Johnny. The agent of the
          chat answers only when you name it with @.
        </Trans>
      </p>
      {canChange ? null : (
        <p className="pt-1 text-body-sm text-muted-foreground">
          <Trans>Only the person who opened the chat or an administrator can change it.</Trans>
        </p>
      )}
      {error ? (
        <p role="alert" className="pt-2 text-body-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
