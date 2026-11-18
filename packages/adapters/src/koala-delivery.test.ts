import type { PrismaClient } from "@rakazo/db";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { expect, it, vi } from "vitest";
import { loadUserIncomingCalls } from "./calls/call-request.js";
import { notificationIdentity } from "./notifications/notification-identity.js";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";
import { notifyMemberMessage, notifyRun } from "./runs/lifecycle/run-notifications.js";

vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  countUnreadInboxChats: async () => 0,
  membersSnoozing: async () => new Set<string>(),
}));
const bot = {
  id: "delivery-koala",
  spaceId: "space",
  name: "Legale",
  color: "#2A92FE",
  avatarSet: "organic",
  koalaAppearance: { ears: "punta", nose: "rombo" } as const,
  notifyOnFinish: true,
};
// A database projection only returns requested columns, so missing selects affect the result.
function projected(select: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(bot).filter(([key]) => select[key]));
}
it.each(["run", "member"])(
  "carries the saved pair through a %s notification lookup",
  async (source) => {
    const send = vi.fn(async () => {});
    const deps = {
      prisma: {
        run: {
          findFirst: async ({
            select,
          }: {
            select: { bot: { select: Record<string, unknown> } };
          }) => ({
            bot: projected(select.bot.select),
            thread: { groupId: null },
          }),
        },
        thread: {
          findFirst: async ({
            select,
          }: {
            select: { bot: { select: Record<string, unknown> } };
          }) => ({
            bot: projected(select.bot.select),
            groupId: null,
          }),
        },
        routine: { findUnique: async () => null },
        user: { findUnique: async () => ({ name: "Ada" }) },
        spaceMember: { findMany: async () => [{ userId: "recipient" }] },
      },
      events: {},
      notifications: { send },
    } as unknown as ExecutorDeps;
    deps.prisma = withKoalaFullAccessFixture(deps.prisma);
    if (source === "run")
      await notifyRun(
        deps,
        { spaceId: "space", userId: "owner", botId: bot.id, threadId: "thread", trigger: "user" },
        { kind: "completion", title: "Fatto", body: "Pronto", botId: bot.id, threadId: "thread" },
      );
    else
      await notifyMemberMessage(deps, {
        spaceId: "space",
        threadId: "thread",
        authorUserId: "author",
        text: "Pronto",
      });
    const expected = await notificationIdentity({ ...bot, id: "delivery-reference" });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ sender: expect.objectContaining({ avatar: expected.avatar }) }),
      expect.anything(),
    );
  },
);
it("returns the saved pair with incoming calls", async () => {
  const prisma = {
    message: {
      findMany: async ({
        select,
      }: {
        select: { thread: { select: { bot: { select: Record<string, unknown> } } } };
      }) => [
        {
          role: "bot",
          blocks: [
            {
              kind: "call_request",
              callId: "call",
              reason: "Parliamo",
              opening: "Ciao",
              status: "ringing",
              expiresAt: new Date(Date.now() + 60000).toISOString(),
            },
          ],
          thread: { bot: projected(select.thread.select.bot.select) },
        },
      ],
    },
  } as unknown as PrismaClient;
  const calls = await loadUserIncomingCalls(prisma, "owner");
  expect(calls).toHaveLength(1);
  // Saved in the old format, read as today's shapes.
  expect(calls[0]!.koalaAppearance).toEqual({ ears: "piegate", nose: "classico", fur: "chiaro" });
});
