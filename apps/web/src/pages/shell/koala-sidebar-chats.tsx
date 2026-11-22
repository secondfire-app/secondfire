/**
 * Koala fork, chat che si aprono nella barra (21/11/2026), draft 2 of Leonardo approved by the
 * owner (grafica/nome-ruolo-menu, sheets menu-chat 6-11). The «N chat» badge of an agent's or a
 * team's row is a real key, with a touch area of 44 px: it opens the row on the list of the
 * person's chats with that agent (title, time, unread). At the end, «Nuova chat con <nome>».
 * Past 5 chats, 5 show and then «Mostra altre N». With one chat there is no key. A tap on the row
 * still opens the latest chat. This replaces the tap fix of koala-chat-team.
 */
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { ChevronDown, Pin, Plus } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import "./koala-agent-role.css";
import { KoalaChatItem } from "./koala-chat-actions";
import { useKoalaChatsContext } from "./koala-chats-data";

/** At most this many chats show before «Mostra altre N». */
export const KOALA_ROW_CHATS_SHOWN = 5;

export type KoalaRowTarget =
  | { botId: string; teamId?: undefined }
  | { teamId: string; botId?: undefined };

/** A chat another person opened and shared with this person; not one read under supervision. */
export const koalaSharedWithMe = (
  chat: Pick<KoalaChatSummary, "kind" | "owned" | "oversight">,
): boolean => chat.kind === "personal" && !chat.owned && !chat.oversight;

/**
 * The chats a row opens on: the person's own and those other people shared with them (barra
 * dell'owner, 22/11/2026: they were in no list of the sidebar), not archived and not moved into a
 * section; pinned first, then the latest. Supervised chats stay in the agent's menu.
 */
export function koalaRowChats(
  chats: readonly KoalaChatSummary[] | undefined,
  target: KoalaRowTarget,
): KoalaChatSummary[] {
  return (chats ?? [])
    .filter(
      (chat) =>
        chat.kind === "personal" &&
        (chat.owned || koalaSharedWithMe(chat)) &&
        !chat.archived &&
        !chat.sectionId &&
        (target.teamId
          ? chat.team?.id === target.teamId
          : chat.botId === target.botId && !chat.team),
    )
    .sort(
      (a, b) =>
        (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "") ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
}

/** Which rows are open, shared by a row's key and its list (they sit in different boxes). */
const openRows = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function koalaToggleRow(key: string, open = !openRows.has(key)) {
  if (open) openRows.add(key);
  else openRows.delete(key);
  version += 1;
  for (const listener of listeners) listener();
}
export function useKoalaRowOpen(key: string): boolean {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
  return openRows.has(key);
}
export const koalaRowKey = (target: KoalaRowTarget) =>
  target.teamId ? `team:${target.teamId}` : `bot:${target.botId}`;

/**
 * The key «3 chat ⌄» of a row, placed over the row's second line; the row's unread dot moves to
 * its left. Nothing with fewer than two chats.
 */
export function KoalaRowChatsKey({
  target,
  name,
  unread,
}: {
  target: KoalaRowTarget;
  name: string;
  unread?: boolean;
}) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const key = koalaRowKey(target);
  const open = useKoalaRowOpen(key);
  const chats = koalaRowChats(state?.list.data?.chats, target);
  const count = chats.length;
  if (count < 2) return null;
  const label = plural(count, { one: "# chat", other: "# chats" });
  // The row's own mark covers the person's latest chat; a shared chat not opened yet marks it too.
  const marked = unread || chats.some((chat) => chat.unread);
  return (
    <span data-koala-chats-key-slot="">
      {marked ? <i data-koala-chats-dot="" aria-hidden="true" /> : null}
      <button
        type="button"
        data-koala-chats-key=""
        aria-expanded={open}
        aria-controls={`koala-row-chats-${key}`}
        aria-label={open ? t`Close the chats with ${name}` : t`Open the ${label} with ${name}`}
        onClick={(event) => {
          event.stopPropagation();
          koalaToggleRow(key);
        }}
      >
        {label}
        <ChevronDown aria-hidden="true" />
      </button>
    </span>
  );
}

/** The chats under an open row; «Nuova chat con <nome>» at the end. */
export function KoalaRowChatsList({
  target,
  name,
  onNew,
}: {
  target: KoalaRowTarget;
  name: string;
  /** Opens a new chat with the agent or the team; absent when the person may not. */
  onNew?: () => void;
}) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const key = koalaRowKey(target);
  const open = useKoalaRowOpen(key);
  const [all, setAll] = useState(false);
  const chats = koalaRowChats(state?.list.data?.chats, target);
  if (!open || chats.length < 2) return null;
  const shown = all ? chats : chats.slice(0, KOALA_ROW_CHATS_SHOWN);
  const more = chats.length - shown.length;
  return (
    <ul id={`koala-row-chats-${key}`} data-koala-chat-list="" aria-label={t`Chats with ${name}`}>
      {shown.map((chat) => {
        const opener = chat.ownerName;
        return (
          <li key={chat.threadId}>
            {/* A chat someone else opened says whose it is. */}
            <KoalaChatItem chat={chat} who={chat.owned ? undefined : t`from ${opener}`} />
          </li>
        );
      })}
      {more > 0 ? (
        <li>
          <button type="button" data-koala-chat-more="" onClick={() => setAll(true)}>
            <ChevronDown aria-hidden="true" />
            {plural(more, { one: "Show # more chat", other: "Show # more chats" })}
          </button>
        </li>
      ) : null}
      {onNew ? (
        <li>
          <button type="button" data-koala-chat-new="" onClick={onNew}>
            <Plus aria-hidden="true" />
            {t`New chat with ${name}`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** The pin beside a pinned chat's title. */
export function KoalaPinMark() {
  const { t } = useLingui();
  return <Pin data-koala-chat-item-pin="" role="img" aria-label={t`Pinned chat`} />;
}
