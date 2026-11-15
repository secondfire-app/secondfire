import type { NotificationMessage } from "@rakazo/adapter-kit";

/** The same completion channel keeps every existing mute, snooze and device preference. */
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
>(deliver: (deps: D, notice: Notice) => Promise<void>, calledUserIds: string[], title: string) {
  return async (deps: D, input: Notice) => {
    for (const notice of personCallNotices(input.recipients, calledUserIds, input.message, title)) {
      await deliver(deps, { ...input, ...notice });
    }
  };
}
