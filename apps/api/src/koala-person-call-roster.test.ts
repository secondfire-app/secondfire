import type { PrismaClient } from "@rakazo/db";
import { personCallChatIndex } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { personCallRosterFrames } from "./koala-person-call-roster.js";

vi.mock("@rakazo/db", () => ({ personCallChatIndex: vi.fn() }));
it("preserves ordinary frames and sends only changed spaces, including membership removal", async () => {
  const query = vi.mocked(personCallChatIndex);
  const frame = personCallRosterFrames({} as PrismaClient, "person");
  query.mockResolvedValue([]);
  for (let n = 0; n < 10; n++) expect(await frame()).toEqual({ type: "roster" });
  const chat = { threadId: "chat", groupId: "group", botId: null, revision: "1:1", unread: true };
  query.mockResolvedValue([{ spaceId: "space", ...chat }]);
  expect(await frame()).toEqual({
    type: "roster",
    personCalls: [{ spaceId: "space", chats: [chat] }],
  });
  expect(await frame()).toEqual({ type: "roster" });
  query.mockResolvedValue([]);
  expect(await frame()).toEqual({ type: "roster", personCalls: [{ spaceId: "space", chats: [] }] });
  expect(await frame()).toEqual({ type: "roster" });
});

it("keeps alerts and ordinary roster signals working when the call index fails", async () => {
  vi.mocked(personCallChatIndex)
    .mockRejectedValueOnce(new Error("index unavailable"))
    .mockResolvedValueOnce([]);
  const frame = personCallRosterFrames({} as PrismaClient, "person");
  expect(await frame()).toEqual({ type: "roster" });
  expect(await frame()).toEqual({ type: "roster" });
});
