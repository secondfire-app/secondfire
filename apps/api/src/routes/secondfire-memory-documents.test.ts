import { RoutingMemoryStore } from "@secondfire/adapters";
import { IsolationError } from "@secondfire/db";
import { expect, it } from "vitest";
import { listOrganizationNotes, organizationNote } from "./secondfire-memory-documents.js";

const context = { spaceId: "space-1", userId: "user-1" };

class ListedNotes extends RoutingMemoryStore {
  constructor(
    private readonly notes: {
      list: () => Promise<
        { id: string; scope: "user" | "bot" | "member"; botId: string | null; path: string }[]
      >;
      findPrivateNote?: () => Promise<null>;
    },
  ) {
    super({} as never, {} as never, {} as never);
  }

  override async arkbrain() {
    return this.notes as never;
  }
}

it("drops a restricted bot note the member cannot see and keeps a note with no bot", async () => {
  const memory = new ListedNotes({
    list: async () => [
      { id: "open", scope: "user", botId: null, path: "MEMORY.md" },
      { id: "hidden", scope: "bot", botId: "secret-bot", path: "SECRET.md" },
      { id: "shown", scope: "member", botId: "visible-bot", path: "VISIBLE.md" },
    ],
  });
  const prisma = {
    bot: {
      findFirst: async ({ where }: { where: { id: string } }) =>
        where.id === "visible-bot" ? { id: where.id } : null,
    },
  };
  await expect(
    listOrganizationNotes(memory, {}, context as never, prisma as never),
  ).resolves.toEqual([
    { id: "open", scope: "user", botId: null, path: "MEMORY.md" },
    { id: "shown", scope: "member", botId: "visible-bot", path: "VISIBLE.md" },
  ]);
});

it("refuses a selected bot note when the member cannot change that bot", async () => {
  const memory = new ListedNotes({
    list: async () => [{ id: "note-1", scope: "bot", botId: "secret-bot", path: "SECRET.md" }],
  });
  const prisma = {
    bot: {
      findFirst: async () => ({
        id: "secret-bot",
        userId: "other-user",
        conversationMode: "shared",
        access: "selected",
        spaceRole: "editor",
      }),
    },
  };
  await expect(
    organizationNote(memory, context as never, "note-1", context as never, prisma as never),
  ).rejects.toBeInstanceOf(IsolationError);
});
