import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaPracticeChatDto } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import { PracticeChatManage } from "./practice-chat-manage";
import { PracticeChatMessages } from "./practice-chat-messages";
import { PracticeActivity, PracticeDocuments, PracticeRequests } from "./practice-chat-panels";

/**
 * Koala fork, chat di pratica (20/11/2026), blocco E: the dedicated chat of a practice between
 * the company and its consultant, the same screen for both sides. A consultant names the company
 * (`spaceId`); a company person works in their own space. Everything is read again every few
 * seconds: a removed consultant loses the chat at the next read, with no link left behind.
 */
export type PracticeChatTarget = { spaceId?: string; practiceId: string };
export const PRACTICE_CHAT_REFRESH_MS = 5_000;
type Tab = "chat" | "requests" | "documents" | "activity";

export function practiceChatKey(target: PracticeChatTarget, part: string) {
  return ["practice-chat", target.spaceId ?? "own", target.practiceId, part];
}

export function PracticeChat({
  rpc,
  target,
  onBack,
}: {
  rpc: RpcClient;
  target: PracticeChatTarget;
  onBack: () => void;
}) {
  const { t } = useLingui();
  const [tab, setTab] = useState<Tab>("chat");
  const messages = useQuery({
    queryKey: practiceChatKey(target, "messages"),
    queryFn: () => rpc.practiceChat.messages(target),
    refetchInterval: PRACTICE_CHAT_REFRESH_MS,
    retry: false,
  });
  const chat = messages.data?.chat;
  const tabs: Array<[Tab, string]> = [
    ["chat", t`Chat`],
    ["requests", t`Requests`],
    ["documents", t`Documents`],
    ["activity", t`Activity`],
  ];
  return (
    <section
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
      aria-label={t`Chat with the accountant`}
    >
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <button
          type="button"
          className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-muted"
          aria-label={t`Back`}
          onClick={onBack}
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-medium text-heading4">
            {chat?.title ?? <Trans>Chat with the accountant</Trans>}
          </h1>
          {chat ? (
            <p className="truncate text-body-sm text-muted-foreground">
              {chat.clientName} · <PeopleLine chat={chat} />
            </p>
          ) : null}
        </div>
        {chat?.agent ? (
          <span className="flex items-center gap-2 text-body-sm" title={t`Agent of the practice`}>
            <BotAvatar
              identity={chat.agent.name}
              color={chat.agent.color ?? "ink"}
              koalaAppearance={(chat.agent.koalaAppearance as never) ?? undefined}
              size={28}
            />
            <span className="hidden sm:inline">{chat.agent.name}</span>
          </span>
        ) : null}
      </header>
      {messages.isError ? (
        <div className="m-4 flex flex-col gap-3 rounded-xl border p-4" role="alert">
          <p>
            <Trans>This chat is not available. Your access may have been removed.</Trans>
          </p>
          <div>
            <button type="button" className="underline" onClick={onBack}>
              <Trans>Back to the practices</Trans>
            </button>
          </div>
        </div>
      ) : !chat ? (
        <p className="p-4 text-muted-foreground">
          <Trans>Loading…</Trans>
        </p>
      ) : (
        <>
          <nav
            className="flex gap-1 border-b px-2 py-1.5 lg:hidden"
            aria-label={t`Sections of the chat`}
          >
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? "page" : undefined}
                className={`flex-1 rounded-lg px-2 py-1.5 text-body-sm ${tab === id ? "bg-muted font-medium" : "text-muted-foreground"}`}
                onClick={() => setTab(id)}
              >
                {label}
                {id === "requests" && chat.openRequests ? ` · ${chat.openRequests}` : ""}
              </button>
            ))}
          </nav>
          <div className="flex min-h-0 flex-1">
            <div
              className={`min-h-0 flex-1 flex-col ${tab === "chat" ? "flex" : "hidden lg:flex"}`}
            >
              <PracticeChatMessages
                rpc={rpc}
                target={target}
                chat={chat}
                messages={messages.data?.messages ?? []}
                onChanged={() => void messages.refetch()}
              />
            </div>
            <aside
              className={`min-h-0 w-full flex-col gap-6 overflow-auto p-4 lg:flex lg:w-[380px] lg:border-l ${tab === "chat" ? "hidden" : "flex"}`}
            >
              <div className={tab === "requests" ? "" : "hidden lg:block"}>
                <PracticeRequests rpc={rpc} target={target} />
              </div>
              <div className={tab === "documents" ? "" : "hidden lg:block"}>
                <PracticeDocuments rpc={rpc} target={target} />
              </div>
              <div className={tab === "activity" ? "" : "hidden lg:block"}>
                <PracticeActivity rpc={rpc} target={target} />
              </div>
              {chat.canManage && chat.side === "company" ? (
                <div className={tab === "activity" ? "" : "hidden lg:block"}>
                  <PracticeChatManage
                    rpc={rpc}
                    chat={chat}
                    onChanged={() => void messages.refetch()}
                  />
                </div>
              ) : null}
            </aside>
          </div>
        </>
      )}
    </section>
  );
}

function PeopleLine({ chat }: { chat: KoalaPracticeChatDto }) {
  const { t } = useLingui();
  const accountants = chat.people.filter((p) => p.side === "consultant").map((p) => p.name);
  return accountants.length ? (
    <span>{t`Accountant: ${accountants.join(", ")}`}</span>
  ) : (
    <span>{t`No accountant invited yet`}</span>
  );
}
