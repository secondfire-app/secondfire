import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useKoalaChatsContext } from "../pages/shell/koala-chats-data";

/** Refresh on opening: saving a private item need not have refreshed the chat list yet. */
export function useKoalaUseClear(botId?: string) {
  const state = useKoalaChatsContext();
  const { t } = useLingui();
  const threadId =
    state?.botId === botId && state?.list.data?.multiPerson ? state?.threadId : undefined;
  const api = state?.rpc.koalaChats;
  const [result, setResult] = useState<{
    threadId?: string;
    hasPrivateData?: boolean;
    failed?: boolean;
  }>({});
  useEffect(() => {
    if (!threadId || !api) return;
    let live = true;
    void api
      .open({ threadId })
      .then((chat) => {
        if (live) setResult({ threadId, hasPrivateData: chat.hasPrivateData });
      })
      .catch(() => {
        if (live) setResult({ threadId, failed: true });
      });
    return () => {
      live = false;
    };
  }, [threadId, api]);
  return {
    disabled: Boolean(threadId && (result.threadId !== threadId || result.failed)),
    error:
      threadId && result.threadId === threadId && result.failed
        ? t`Could not check this chat's saved items. Close this window and try again.`
        : null,
    warning:
      threadId && result.threadId === threadId && result.hasPrivateData ? (
        <>
          <br />
          <Trans>
            Memories, notes, tickets and files belonging to this chat will be deleted. Items made
            common will remain.
          </Trans>
        </>
      ) : null,
  };
}
