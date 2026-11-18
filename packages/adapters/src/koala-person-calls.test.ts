import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { expect, it, vi } from "vitest";
import { notifyMemberMessage } from "./runs/lifecycle/run-notifications.js";

vi.mock("./notifications/notification-identity.js", () => ({
  notificationIdentity: async () => undefined,
}));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  countUnreadInboxChats: async () => 1,
  membersSnoozing: async () => new Set(["snoozed"]),
}));
it("replaces the called person's notice, keeps normal notices, and respects snooze", async () => {
  const send = vi.fn(async () => undefined);
  const publishChatAlert = vi.fn();
  await notifyMemberMessage(
    {
      prisma: withKoalaFullAccessFixture({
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
      }),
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

it("delivers a call independently when ordinary notification preparation fails", async () => {
  const send = vi.fn((_message: unknown, context: { userId: string }) => {
    if (context.userId === "other") throw new Error("ordinary notification failed");
    return Promise.resolve();
  });
  const publishChatAlert = vi.fn();
  await expect(
    notifyMemberMessage(
      {
        prisma: withKoalaFullAccessFixture({
          spaceMember: {
            findMany: async () => ["author", "other", "called"].map((userId) => ({ userId })),
          },
          thread: {
            findFirst: async () => ({
              bot: null,
              group: { name: "Chat", members: [{ botId: "a" }] },
              groupId: "g",
            }),
          },
          user: { findUnique: async () => ({ name: "Anna" }) },
        }),
        events: { publishChatAlert },
        notifications: { send },
      } as never,
      {
        spaceId: "s",
        threadId: "t",
        authorUserId: "author",
        text: "@Ada",
        calledUserIds: ["called"],
      },
    ),
  ).rejects.toThrow("ordinary notification failed");
  expect(send.mock.calls.filter(([, context]) => context.userId === "called")).toEqual([
    [
      expect.objectContaining({ title: "Anna ti ha chiamato in Chat" }),
      expect.objectContaining({ userId: "called" }),
    ],
  ]);
  expect(publishChatAlert.mock.calls.filter(([id]) => id === "called")).toHaveLength(1);
});
it("delivers calls in a direct chat even when agent finish notifications are disabled", async () => {
  const send = vi.fn(async () => undefined);
  const publishChatAlert = vi.fn();
  await notifyMemberMessage(
    {
      prisma: withKoalaFullAccessFixture({
        spaceMember: {
          findMany: async () => ["author", "called", "other"].map((userId) => ({ userId })),
        },
        thread: {
          findFirst: async () => ({
            bot: { id: "a", name: "Agent", notifyOnFinish: false },
            group: null,
            groupId: null,
          }),
        },
        user: { findUnique: async () => ({ name: "Anna" }) },
      }),
      events: { publishChatAlert },
      notifications: { send },
    } as never,
    {
      spaceId: "s",
      threadId: "t",
      authorUserId: "author",
      text: "@Ada",
      calledUserIds: ["called"],
    },
  );
  expect(publishChatAlert.mock.calls).toEqual([
    ["called", expect.objectContaining({ title: "Anna ti ha chiamato in Agent" })],
  ]);
  expect(send).toHaveBeenCalledTimes(1);
});
