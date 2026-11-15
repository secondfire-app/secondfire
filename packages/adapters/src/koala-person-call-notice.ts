import type { NotificationMessage } from "@rakazo/adapter-kit";
import { displayName } from "@rakazo/core";

/** The same completion channel keeps every existing mute, snooze and device preference. */
export function personCallTitle(name: string, chat: string) {
  return `${name} ti ha chiamato in ${chat}`;
}

export function personCallNotices(
  recipients: readonly string[],
  calledUserIds: readonly string[],
  message: NotificationMessage,
  title: string,
) {
  const called = new Set(calledUserIds);
  return [
    { recipients: recipients.filter((id) => !called.has(id)), message },
    { recipients: recipients.filter((id) => called.has(id)), message: { ...message, title } },
  ].filter((notice) => notice.recipients.length > 0);
}

export function withPersonCallNotices<
  D,
  Notice extends { recipients: string[]; message: NotificationMessage },
>(
  deliver: (deps: D, notice: Notice) => Promise<void>,
  calledUserIds: string[],
  title: string,
  ordinaryEnabled = true,
) {
  return async (deps: D, input: Notice) => {
    const recipients = ordinaryEnabled
      ? input.recipients
      : input.recipients.filter((id) => calledUserIds.includes(id));
    // Start both deliveries before observing either failure; an ordinary notice cannot suppress a call.
    await Promise.all(
      personCallNotices(recipients, calledUserIds, input.message, title).map((notice) =>
        Promise.resolve().then(() => deliver(deps, { ...input, ...notice })),
      ),
    );
  };
}

/** Keep the upstream notification call site and its existing preferences compact. */
export function memberCallDelivery<
  D,
  Notice extends { recipients: string[]; message: NotificationMessage },
>(
  deliver: (deps: D, notice: Notice) => Promise<void>,
  input: { calledUserIds?: string[] },
  thread: { groupId: string | null; bot: { notifyOnFinish: boolean } | null },
  authorName: string,
  chatName: string,
) {
  return withPersonCallNotices(
    deliver,
    input.calledUserIds ?? [],
    personCallTitle(authorName, displayName(chatName, "Chat")),
    Boolean(thread.groupId || thread.bot?.notifyOnFinish),
  );
}
