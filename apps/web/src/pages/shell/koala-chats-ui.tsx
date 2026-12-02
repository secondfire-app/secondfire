import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, KoalaChatSummary, KoalaGuestNotice } from "@rakazo/contracts";
import { displayName } from "@rakazo/core";
import { BotAvatar, Button, LogoAvatar } from "@rakazo/ui-web";
import { List, Lock, MoreHorizontal, Plus, Users } from "lucide-react";
import { useState } from "react";
import { KoalaAccessDialog, useKoalaAccessMutation } from "../../components/koala-access-ui";
import { koalaUseArchiveTitle } from "../../components/koala-use-archive-title";
import { useKoalaChatsContext } from "./koala-chats-data";
import { KoalaChatSharingSheet } from "./koala-chats-sharing";
import { KoalaEmptyPage } from "./koala-look";

/** True when the chat has no title of its own, so its name on screen is its day. */
export const koalaChatNamedByDay = (chat: Pick<KoalaChatSummary, "kind" | "title">) =>
  chat.kind !== "primary" && !chat.title;

/**
 * A chat's name on screen. One without a title is called by the day it was opened
 * («Chat, 17 novembre»), so it is not mistaken for the «Nuova chat» command and keeps its name
 * when it is updated. Display only: no title is saved.
 */
export function useKoalaChatTitle() {
  const { t, i18n } = useLingui();
  return (chat: Pick<KoalaChatSummary, "kind" | "title" | "updatedAt" | "createdAt">) => {
    if (chat.kind === "primary") return t`Agent activity`;
    const titled = koalaUseArchiveTitle(chat.title, i18n);
    if (titled) return titled;
    const day = new Date(chat.createdAt ?? chat.updatedAt).toLocaleDateString(i18n.locale || "en", {
      day: "numeric",
      month: "long",
    });
    return t`Chat, ${day}`;
  };
}

export function KoalaChatRow({
  chat,
  selected,
  onSelect,
  onRename,
}: {
  chat: KoalaChatSummary;
  selected: boolean;
  onSelect: () => void;
  onRename: () => void;
}) {
  const { t, i18n } = useLingui();
  const title = useKoalaChatTitle()(chat);
  return (
    <div
      data-koala-chat-row={chat.threadId}
      data-koala-touch-rows
      data-koala-chosen={selected ? "" : undefined}
      className={`group/chat flex min-h-[42px] items-center gap-1 rounded-lg ps-[60px] pe-3 md:min-h-9 ${selected ? "bg-muted font-medium text-foreground" : "text-muted-foreground"}`}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-start text-body-sm"
        onClick={onSelect}
        aria-current={selected ? "page" : undefined}
      >
        {!chat.owned && chat.kind === "personal" ? (
          <span
            data-chat-owner
            role="img"
            aria-label={chat.ownerName}
            className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border border-border text-label"
          >
            {chat.ownerName.slice(0, 1)}
          </span>
        ) : null}
        <span className="truncate">{title}</span>
        {chat.kind === "personal" && chat.owned && chat.shared ? (
          <Users data-chat-shared size={13} className="shrink-0" aria-label={t`Shared`} />
        ) : null}
        {chat.unread ? (
          <span
            data-chat-unread
            role="img"
            aria-label={t`Unread`}
            className="ms-auto size-2 shrink-0 rounded-full bg-unread"
          />
        ) : koalaChatNamedByDay(chat) ? null : (
          // A chat named by its day does not repeat the day on the right.
          <time
            className="ms-auto shrink-0 text-label text-muted-foreground"
            dateTime={chat.updatedAt}
          >
            {new Date(chat.updatedAt).toLocaleDateString(i18n.locale || "en", {
              day: "numeric",
              month: "short",
            })}
          </time>
        )}
      </button>
      {chat.kind === "personal" && chat.owned && !chat.readOnly ? (
        <button
          type="button"
          aria-label={t`Rename ${title}`}
          data-koala-touch
          onClick={onRename}
          className="inline-flex shrink-0 items-center justify-center rounded p-1 text-muted-foreground opacity-70 hover:bg-accent focus-visible:opacity-100"
        >
          <MoreHorizontal size={14} />
        </button>
      ) : null}
    </div>
  );
}

/** The window that renames a chat: from its row, and from the «…» key at the top of the chat. */
export function KoalaChatRename({
  chat,
  onClose,
}: {
  chat: KoalaChatSummary;
  onClose: () => void;
}) {
  const state = useKoalaChatsContext();
  const { t } = useLingui();
  const [title, setTitle] = useState(chat.title);
  const mutation = useKoalaAccessMutation();
  if (!state) return null;
  return (
    <KoalaAccessDialog
      touchRows
      title={t`Rename chat`}
      onClose={onClose}
      busy={mutation.busy}
      error={mutation.error}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            disabled={!title.trim() || mutation.busy}
            onClick={() =>
              void mutation.run(async () => {
                await state.rpc.koalaChats.rename({ threadId: chat.threadId, title });
                await state.refresh();
                onClose();
              })
            }
          >
            <Trans>Save</Trans>
          </Button>
        </>
      }
    >
      <input
        aria-label={t`Chat title`}
        value={title}
        maxLength={160}
        onChange={(event) => setTitle(event.target.value)}
        className="h-11 w-full rounded-xl border border-border bg-background px-3"
      />
    </KoalaAccessDialog>
  );
}

export function KoalaChatsRows({ botId }: { botId: string }) {
  const state = useKoalaChatsContext();
  const [renaming, setRenaming] = useState<KoalaChatSummary | null>(null);
  const mutation = useKoalaAccessMutation();
  if (!state || state.botId !== botId) return null;
  const chats = state.list.data?.chats.filter((chat) => chat.botId === botId) ?? [];
  const mine = chats.filter((chat) => chat.kind === "personal" && chat.owned),
    shared = chats.filter((chat) => !chat.owned && chat.kind === "personal");
  const activity = chats.filter((chat) => chat.kind === "primary");
  const row = (chat: KoalaChatSummary) => (
    <KoalaChatRow
      key={chat.threadId}
      chat={chat}
      selected={state.threadId === chat.threadId}
      onSelect={() => state.select(chat)}
      onRename={() => setRenaming(chat)}
    />
  );
  return (
    <div className="pb-2" data-koala-agent-chats={botId} data-koala-touch-rows>
      {state.list.data?.agents.find((agent) => agent.id === botId)?.canCreate ? (
        <button
          type="button"
          className="flex h-[42px] w-full items-center gap-2 ps-[60px] text-body-sm md:h-9"
          disabled={mutation.busy}
          onClick={() => void mutation.run(() => state.create(botId))}
        >
          <Plus size={14} />
          <Trans>New chat</Trans>
        </button>
      ) : null}
      {mine.map(row)}
      {activity.map(row)}
      {shared.length ? (
        <>
          <p className="py-2 ps-[60px] text-label text-muted-foreground">
            <Trans>Shared with me</Trans>
          </p>
          {shared.map(row)}
        </>
      ) : null}
      {mutation.error ? (
        <p className="px-4 text-body-sm" role="alert">
          {mutation.error}
        </p>
      ) : null}
      {renaming ? <KoalaChatRename chat={renaming} onClose={() => setRenaming(null)} /> : null}
    </div>
  );
}

export function KoalaRetainedAgents() {
  const state = useKoalaChatsContext();
  return state?.list.data?.agents
    .filter((agent) => !agent.canCreate)
    .map((agent) => (
      <div key={agent.id}>
        <button
          type="button"
          className="flex min-h-14 w-full items-center gap-3 rounded-xl px-4 text-start"
          onClick={() => {
            const chat = state.list.data?.chats.find(
              (chat) => chat.botId === agent.id && chat.owned,
            );
            if (chat) state.select(chat);
          }}
        >
          <Lock size={24} className="text-muted-foreground" />
          {agent.name}
        </button>
        <KoalaChatsRows botId={agent.id} />
      </div>
    ));
}

/**
 * The chat's name, small, at the top of its messages (it scrolls away with them). Whether the
 * chat is private or shared stays fixed under the capsule (KoalaChatSharingPill).
 */
export function KoalaChatHeading() {
  const state = useKoalaChatsContext();
  const chatTitle = useKoalaChatTitle();
  if (!state?.chat || state.removed) return null;
  // Officina (23/11/2026): a table's title is in the capsule, not here a second time.
  if (state.chat.table) return null;
  return (
    <div data-koala-chat-title>
      <span data-koala-chat-title-name>{chatTitle(state.chat)}</span>
    </div>
  );
}

/** Who greets whom in a new chat: the agent (its koala and name) and the person's name. */
export type KoalaChatGreeting = {
  bot: Pick<Bot, "id" | "name" | "color" | "avatarSet" | "koalaAppearance">;
  person?: { name?: string | null; email?: string | null } | null;
};

/**
 * The first name a new chat greets with, or nothing when the account has no real name: a name
 * that is the e-mail address, its first part or a code would read «Ciao marta.bianchi@…».
 */
export function koalaGreetingName(person: KoalaChatGreeting["person"]): string | undefined {
  const name = displayName(person?.name, "");
  const email = person?.email?.trim().toLowerCase() ?? "";
  const comparable = name.toLowerCase();
  if (!name || name.includes("@")) return undefined;
  if (email && (comparable === email || comparable === email.split("@")[0])) return undefined;
  return name.split(/\s+/)[0];
}

export function KoalaChatTranscriptNotice(props: {
  empty?: boolean;
  greeting?: KoalaChatGreeting;
}) {
  return (
    <>
      <KoalaChatHeading />
      <KoalaChatNoticeBody {...props} />
    </>
  );
}

function KoalaChatNoticeBody({
  empty = false,
  greeting,
}: {
  empty?: boolean;
  greeting?: KoalaChatGreeting;
}) {
  const state = useKoalaChatsContext();
  if (!state?.chat || state.removed) return null;
  const privacy = state.list.data?.privacy;
  if (state.chat.kind === "primary") {
    const readers = (
      <Trans>
        People with full access, the owner and administrators can read agent activity. People with
        limited access can read it only when their access includes activity.
      </Trans>
    );
    // With nothing in it yet, the page says what it is, in the middle.
    return empty ? (
      <KoalaEmptyPage icon={<List />} title={<Trans>Agent activity</Trans>}>
        {readers}
      </KoalaEmptyPage>
    ) : (
      <p className="mx-auto max-w-xl pb-3 text-center text-body-sm text-muted-foreground">
        {readers}
      </p>
    );
  }
  if (empty && state.chat.owned && !state.chat.shared) {
    const privacyLine = (
      <>
        <Trans>It is private: you open it and you read it.</Trans>{" "}
        {privacy?.policy === "owner" ? (
          <Trans>The owner can also read it.</Trans>
        ) : privacy?.policy === "owner_and_admins" ? (
          <Trans>The owner and administrators can also read it.</Trans>
        ) : null}{" "}
        {state.list.data?.multiPerson ? (
          <Trans>You can then share it with teams and people.</Trans>
        ) : null}
      </>
    );
    // A new chat greets: the agent's koala, the person's name, one question. Who can read the
    // chat stays written under it.
    if (greeting) {
      const firstName = koalaGreetingName(greeting.person);
      const agentName = greeting.bot.name;
      return (
        <div className="koala-greeting" data-koala-empty-chat>
          <BotAvatar
            avatarSet={greeting.bot.avatarSet}
            koalaAppearance={greeting.bot.koalaAppearance}
            color={greeting.bot.color}
            identity={greeting.bot.id}
            size={148}
            // The definitive koala greets: body, right ear and smiling eyes, once.
            state="saluta"
            className="koala-greeting-koala"
          />
          {firstName ? (
            <>
              <p className="koala-greeting-title">
                <Trans>Hi {firstName}</Trans>
              </p>
              <p className="koala-greeting-question">
                <Trans>What do you ask {agentName}?</Trans>
              </p>
            </>
          ) : (
            <p className="koala-greeting-title">
              <Trans>What do you ask {agentName}?</Trans>
            </p>
          )}
          <p className="koala-greeting-note">
            <Lock aria-hidden="true" />
            <span>{privacyLine}</span>
          </p>
        </div>
      );
    }
    return (
      <div
        className="my-auto flex flex-col items-center gap-5 py-12 text-center"
        data-koala-empty-chat
      >
        <LogoAvatar size={56} motion={false} />
        <p className="max-w-sm text-body text-muted-foreground">{privacyLine}</p>
      </div>
    );
  }
  return (
    <div className="space-y-3 pb-3 text-center text-body-sm text-muted-foreground">
      {!state.chat.shared && state.list.data?.multiPerson && privacy ? (
        <p className="mx-auto max-w-xl">
          {privacy.policy === "nobody" ? (
            <Trans>Only you read this private chat. You can share it with teams and people.</Trans>
          ) : privacy.policy === "owner" ? (
            <Trans>
              This chat is private. The company owner can also read it. Each opening leaves a trace.
            </Trans>
          ) : (
            <Trans>
              This chat is private. The owner and administrators can also read it. Each opening
              leaves a trace.
            </Trans>
          )}
        </p>
      ) : null}
    </div>
  );
}

export function KoalaChatWritingNotice() {
  const state = useKoalaChatsContext();
  const { t, i18n } = useLingui();
  if (!state?.chat || state.removed) return null;
  const name = state.list.data?.agents.find((agent) => agent.id === state.chat?.botId)?.name ?? "";
  const managers = new Intl.ListFormat(i18n.locale || "en", {
    style: "long",
    type: "conjunction",
  }).format(state.list.data?.company.managers ?? []);
  if (state.chat.readOnly)
    return (
      <div
        className="pointer-events-auto m-5 rounded-xl bg-muted p-4 text-center text-body-sm text-muted-foreground"
        role="status"
      >
        {state.chat.owned ? (
          <Trans>
            You no longer use {name}. This chat remains yours to read. Ask {managers} if you need
            access again.
          </Trans>
        ) : (
          <Trans>
            You can read this private chat under your company's rule. You cannot write here.
          </Trans>
        )}
      </div>
    );
  const access = state.sharing.data?.access;
  if (!state.chat.shared || access?.level !== "limited") return null;
  const label =
    access.boundaries.mode === "respond" ? t`Drafts without sending` : t`Limited access`;
  return (
    <p className="pointer-events-auto bg-background px-4 pb-2 text-center text-body-sm text-muted-foreground">
      <Trans>
        You write to {name} with your own access: {label}.
      </Trans>
    </p>
  );
}

export function KoalaChatRemoved() {
  const state = useKoalaChatsContext();
  if (!state?.removed) return null;
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div className="max-w-sm space-y-4">
        <Lock className="mx-auto size-8 text-muted-foreground" />
        <h2 className="text-body-lg font-medium">
          <Trans>You can no longer see this chat</Trans>
        </h2>
        <p className="text-body text-muted-foreground">
          <Trans>
            Sharing or your access has changed. Ask the person who opened it if you still need it.
          </Trans>
        </p>
        <Button variant="outline" onClick={state.onExit}>
          <Trans>Back to chats</Trans>
        </Button>
      </div>
    </div>
  );
}

function GuestInvitation({ notice }: { notice: KoalaGuestNotice }) {
  const state = useKoalaChatsContext();
  const action = useKoalaAccessMutation();
  const [warning, setWarning] = useState<{ token: string; message: string } | null>(null);
  if (!state) return null;
  const title =
    notice.title || `Chat del ${new Date(notice.createdAt).toLocaleDateString("it-IT")}`;
  return (
    <section className="space-y-2 border-b border-border p-3" aria-label="Invito ospite sospeso">
      <p>
        L’accesso di {notice.name} a «{title}» è sospeso. Puoi reinvitare l’ospite per nome. Potrà
        leggere anche la cronologia della chat.
      </p>
      {warning && <p role="status">{warning.message}</p>}
      {action.error && <p role="alert">{action.error}</p>}
      <Button
        size="sm"
        variant="outline"
        disabled={action.busy}
        onClick={() =>
          void action.run(async () => {
            const result = await state.rpc.koalaChats.reinviteGuest({
              threadId: notice.threadId,
              userId: notice.userId,
              warningToken: warning?.token,
            });
            if (result.saved) await state.refresh();
            else if (result.warningToken)
              setWarning({
                token: result.warningToken,
                message:
                  result.provenance === "unrecorded"
                    ? "Per i messaggi più vecchi manca il registro degli strumenti usati. Conferma se vuoi condividere tutta la cronologia."
                    : "La cronologia contiene risposte create con strumenti a cui l’ospite non ha accesso. Conferma per condividerle.",
              });
          })
        }
      >
        {warning ? "Conferma l’invito" : "Reinvita per nome"}
      </Button>
    </section>
  );
}
export function KoalaChatsDialogs() {
  const state = useKoalaChatsContext();
  if (!state) return null;
  const agentName =
    state.list.data?.agents.find((agent) => agent.id === state.chat?.botId)?.name ?? "";
  const notice = state.notification;
  const noticeAgent =
    state.list.data?.agents.find((agent) => agent.id === notice?.botId)?.name ?? "";
  return (
    <>
      {state.guestNotices?.data?.length ? (
        <aside
          aria-label="Accessi ospiti sospesi"
          className="fixed inset-x-4 bottom-16 z-40 max-h-[50vh] overflow-auto rounded-lg border border-border bg-popover shadow-lg sm:inset-x-auto sm:right-5 sm:w-96"
        >
          {state.guestNotices.data.map((row) => (
            <GuestInvitation key={JSON.stringify([row.threadId, row.userId])} notice={row} />
          ))}
        </aside>
      ) : null}
      {state.sheet && state.sharing.data ? (
        <KoalaChatSharingSheet
          key={state.sharing.data.chat.threadId}
          view={state.sharing.data}
          agentName={agentName}
          api={state.rpc.koalaChats}
          onClose={() => state.setSheet(false)}
          onSaved={state.refresh}
          onLeft={() => {
            state.setSheet(false);
            state.onExit();
          }}
        />
      ) : null}
      {notice ? (
        <div
          role="status"
          className="fixed inset-x-4 bottom-[66px] z-50 flex items-center gap-3 rounded-2xl border border-border bg-popover p-4 shadow-lg sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[380px]"
        >
          <Users size={24} />
          <p className="min-w-0 flex-1 text-body-sm">
            <Trans>
              {notice.ownerName} shared a chat with {noticeAgent} with you
            </Trans>
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              state.select(notice);
              state.setNotification(null);
            }}
          >
            <Trans>Open</Trans>
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function KoalaChatsEmptyAgents({ companyName }: { companyName: string }) {
  const state = useKoalaChatsContext();
  const { i18n } = useLingui();
  const managers = new Intl.ListFormat(i18n.locale || "en", {
    style: "long",
    type: "conjunction",
  }).format(state?.list.data?.company.managers ?? []);
  return (
    <div className="max-w-sm space-y-3 p-6 text-center text-muted-foreground">
      <h2 className="font-medium text-body-lg">
        <Trans>No agents yet</Trans>
      </h2>
      <p className="text-body">
        <Trans>
          The administrators of {companyName} give you access to agents. Ask {managers}.
        </Trans>
      </p>
    </div>
  );
}

/** Sharing and private-reading traces occupy their real place among message timestamps. */
export function KoalaChatTimelineLines({ after, before }: { after?: string; before?: string }) {
  const state = useKoalaChatsContext();
  const { t, i18n } = useLingui();
  if (!state?.chat || state.removed) return null;
  const lines = [
    ...(state.traces.data?.changes
      .filter((row) => row.kind === "shared")
      .map((row) => ({
        id: row.id,
        time: row.createdAt,
        private: false,
        text: t`${row.actorName} shared this chat`,
      })) ?? []),
    ...(state.chat.owned
      ? (state.traces.data?.reads.map((row) => ({
          id: `${row.readerUserId}:${row.firstOpenedAt}`,
          time: row.firstOpenedAt,
          private: true,
          text: t`${row.readerName}, ${row.readerRole === "owner" ? t`owner` : t`administrator`}, opened this chat`,
        })) ?? [])
      : []),
  ];
  return lines
    .filter((row) => (!after || row.time > after) && (!before || row.time <= before))
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((row) => (
      <p key={row.id} className="py-3 text-center text-body-sm text-muted-foreground">
        {row.private ? <Lock size={12} className="me-1 inline" /> : null}
        {row.text}
        <time className="ms-2 text-label">
          {new Date(row.time).toLocaleString(i18n.locale || "en", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
      </p>
    ));
}
