import type { Actor } from "@rakazo/contracts";
import { expect, it, vi } from "vitest";
import type { Prisma } from "./database/client.js";
import { savePersonCalls } from "./koala-person-calls.js";

vi.mock("./database/row-security.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./database/row-security.js")>()),
  runAsSystemInTransaction: async (_tx: unknown, _why: string, work: () => Promise<unknown>) =>
    work(),
}));
it("does not save or return a recipient whose ranges were all discarded", async () => {
  const execute = vi.fn(async () => 1);
  const recipients = await savePersonCalls(
    { $executeRaw: execute } as unknown as Prisma.TransactionClient,
    { userId: "author", spaceId: "space" } as Actor,
    { id: "message", threadId: "thread" },
    "@Ada",
    [
      { kind: "user", id: "first", ranges: [{ start: 0, end: 4 }] },
      { kind: "user", id: "second", ranges: [{ start: 0, end: 4 }] },
      { kind: "user", id: "invalid", ranges: [{ start: 9, end: 15 }] },
    ],
  );
  expect(execute).toHaveBeenCalledTimes(1);
  expect(recipients).toEqual(["first"]);
});
