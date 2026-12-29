import { useLingui } from "@lingui/react/macro";
import { BotAvatar, ContextMenuTrigger, GroupAvatar } from "@secondfire/ui-web";
import type { ChatMenuState } from "../../pages/shell/chat/chat-context-menu";
import { ChatMenu } from "../../pages/shell/chat/chat-context-menu";
import { formatRosterTime } from "../../pages/shell/sidebar/sidebar-roster";
import { Icon } from "../icons";
import type { ChatRow } from "./chat-rows";

export function ChatListRow({
  row,
  menu,
  current,
  onOpen,
}: {
  row: ChatRow;
  menu: ChatMenuState;
  current: boolean;
  onOpen: () => void;
}) {
  const { t } = useLingui();
  const { chat } = row;
  return (
    <ChatMenu target={{ kind: row.kind, id: chat.id }} state={menu}>
      <ContextMenuTrigger
        render={<button type="button" />}
        className="look-chat"
        data-chat-row={row.key}
        data-unread={chat.unread || undefined}
        aria-current={current ? "page" : undefined}
        onClick={onOpen}
      >
        <span className="look-chat-face">
          {row.kind === "bot" ? (
            <BotAvatar
              identity={row.chat.id}
              color={row.chat.color}
              avatarSet={row.chat.avatarSet}
              isPrimary={row.chat.isPrimary}
              status={row.chat.status}
              size={32}
            />
          ) : (
            <GroupAvatar members={row.chat.members} size={32} />
          )}
        </span>
        <span className="look-chat-words">
          <b>{chat.name}</b>
          <span>
            {row.space ? <em className="look-chat-space">{row.space}</em> : null}
            {chat.preview}
          </span>
        </span>
        <span className="look-chat-marks">
          <time dateTime={chat.updatedAt}>{formatRosterTime(chat.updatedAt)}</time>
          {row.waiting ? (
            <i
              className="look-dot"
              role="img"
              aria-label={t({ message: "Needs you", context: "cards waiting for the person" })}
            />
          ) : chat.unread ? (
            <i className="look-chat-unread" role="img" aria-label={t`Unread`} />
          ) : chat.muted ? (
            <span role="img" aria-label={t`Muted`}>
              <Icon name="silent" size={14} />
            </span>
          ) : null}
        </span>
      </ContextMenuTrigger>
    </ChatMenu>
  );
}
