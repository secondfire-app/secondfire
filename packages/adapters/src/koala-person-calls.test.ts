import { expect, it, vi } from "vitest";
import { notifyMemberMessage } from "./run-notifications.js";

vi.mock("./notification-identity.js", () => ({ notificationIdentity: async () => undefined }));
vi.mock("@rakazo/db", () => ({
  countUnreadInboxChats: async () => 1,
  membersSnoozing: async () => new Set(["snoozed"]),
}));
it("replaces the called person's notice, keeps normal notices, and respects snooze", async () => {
  const send = vi.fn(async () => undefined);
  const publishChatAlert = vi.fn();
  await notifyMemberMessage(
    {
      prisma: {
        spaceMember: {
          findMany: async () =>
            ["author", "called", "other", "snoozed"].map((userId) => ({ userId })),
        },
        thread: {
          findFirst: async () => ({
            bot: { id: "a", name: "Agent", notifyOnFinish: true },
            group: { name: "Progetto", members: [{ botId: "a" }] },
            groupId: "g",
          }),
        },
        user: { findUnique: async () => ({ name: "Anna" }) },
      },
      events: { publishChatAlert },
      notifications: { send },
    } as never,
    {
      spaceId: "s",
      threadId: "t",
      authorUserId: "author",
      text: "@Ada ciao",
      calledUserIds: ["called", "snoozed"],
    },
  );
  expect(publishChatAlert.mock.calls).toEqual(
    expect.arrayContaining([
      ["called", expect.objectContaining({ title: "Anna ti ha chiamato in Progetto" })],
      ["other", expect.objectContaining({ title: "Progetto", body: "Anna: @Ada ciao" })],
    ]),
  );
  expect(publishChatAlert).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledTimes(2);
});
