import { Trans, useLingui } from "@lingui/react/macro";
import { LogoAvatar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";
import { useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import { rpc } from "../../lib/query/rpc";
import type { PracticeChatTarget } from "./PracticeChat";
import { PRACTICE_CHAT_REFRESH_MS, PracticeChat } from "./PracticeChat";
import { usePracticeTime } from "./practice-chat-util";

/**
 * Koala fork, chat di pratica, blocco E, the accountant's side: the companies and practices they
 * are invited to; opening one opens its chat. Nothing else of the company is listed.
 */
export function useConsultantPracticeChats(userId: string, client: RpcClient = rpc) {
  return useQuery({
    queryKey: ["consultant", userId, "practice-chats"],
    queryFn: () => client.practiceChat.list(),
    refetchInterval: PRACTICE_CHAT_REFRESH_MS * 3,
  });
}

export function ConsultantPractices({
  userId,
  client = rpc,
}: {
  userId: string;
  /** The fixtures of the captures pass their own; the app uses the session's. */
  client?: RpcClient;
}) {
  const { t } = useLingui();
  const time = usePracticeTime();
  const list = useConsultantPracticeChats(userId, client);
  const [open, setOpen] = useState<PracticeChatTarget | null>(null);
  if (open)
    return (
      <div className="flex min-h-[calc(100dvh-64px)] flex-col">
        <PracticeChat
          rpc={client}
          target={open}
          onBack={() => {
            setOpen(null);
            void list.refetch();
          }}
        />
      </div>
    );
  const companies = list.data?.companies ?? [];
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-medium text-heading3">
          <Trans>Your practices</Trans>
        </h1>
        <p className="text-body-sm text-muted-foreground">
          <Trans>
            The companies that invited you to a practice. Each practice has its own chat with the
            company: messages, documents, requests and recent activity.
          </Trans>
        </p>
      </header>
      {list.isError ? (
        <p role="alert">
          <Trans>The practices are not available right now.</Trans>
        </p>
      ) : !list.data ? (
        <p className="text-muted-foreground">
          <Trans>Loading…</Trans>
        </p>
      ) : companies.length ? (
        companies.map((company) => (
          <section key={company.spaceId} className="flex flex-col gap-2" aria-label={company.name}>
            <h2 className="font-medium text-muted-foreground text-body-sm">{company.name}</h2>
            <ul className="flex flex-col gap-2">
              {company.chats.map((chat) => (
                <li key={chat.practiceId}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-xl border p-3 text-left hover:bg-muted"
                    onClick={() =>
                      setOpen({ spaceId: company.spaceId, practiceId: chat.practiceId })
                    }
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted">
                      <MessagesSquare size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{chat.title}</span>
                      <span className="block truncate text-body-sm text-muted-foreground">
                        {chat.clientName}
                        {chat.openRequests
                          ? ` · ${chat.openRequests === 1 ? t`1 open request` : t`${chat.openRequests} open requests`}`
                          : ""}
                      </span>
                    </span>
                    {chat.lastMessageAt ? (
                      <time
                        className="text-label text-muted-foreground"
                        dateTime={chat.lastMessageAt}
                      >
                        {time(chat.lastMessageAt)}
                      </time>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <LogoAvatar size={56} motion={false} />
          <p className="font-medium">
            <Trans>No practice yet</Trans>
          </p>
          <p className="text-body-sm text-muted-foreground">
            <Trans>When a company invites you to a practice, you will find its chat here.</Trans>
          </p>
        </div>
      )}
    </main>
  );
}
