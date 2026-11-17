import { createRouterClient } from "@orpc/server";
import { createThreadEvents, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala origin labels follow full chat readership", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const api = (person: string) =>
    createRouterClient(
      createRouter({
        prisma: fixture.db,
        events: createThreadEvents(fixture.db),
        env: {},
      } as unknown as RouterDeps),
      {
        context: {
          actor: {
            spaceId: fixture.id("space"),
            userId: fixture.id(person),
            email: `${person}@example.test`,
            isDeploymentOwner: false,
          },
          sessionId: "test",
        },
      },
    );
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    await runAsSystem("seed invented origin labels", async () => {
      for (const kind of ["memory", "scratchpad"])
        for (const scope of ["common", "chat"]) {
          const id = fixture.id(`${kind}-${scope}`);
          const data = {
            id,
            spaceId: fixture.id("space"),
            userId: fixture.id("M"),
            botId: fixture.id("bot"),
          };
          if (kind === "memory")
            await fixture.db.memoryDocument.create({
              data: {
                ...data,
                scope: "bot",
                path: `${scope}.md`,
                content: `${scope} invented content`,
              },
            });
          else
            await fixture.db.scratchpadItem.create({
              data: { ...data, title: `${scope} invented note` },
            });
          if (scope === "chat")
            await fixture.db
              .$executeRaw`INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped") VALUES (${kind},${id},${fixture.id("space")},${fixture.id("bot")},${fixture.id("private")},${fixture.runs.M.id},true)`;
        }
    });
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });
  it.each(["memory", "scratchpad"] as const)(
    "labels common and chat-owned %s, without leaking a hidden origin",
    async (kind) => {
      const mine = await api("M")[kind].list({ botId: fixture.id("bot") });
      expect(mine.find((row) => row.id === fixture.id(`${kind}-common`))).toHaveProperty(
        "useOrigin",
        { scope: "common" },
      );
      expect(mine.find((row) => row.id === fixture.id(`${kind}-chat`))).toHaveProperty(
        "useOrigin",
        { scope: "chat", chatTitle: "Chat private" },
      );
      for (const person of ["N", "T", "A", "H"])
        expect(
          JSON.stringify(
            await api(person)
              [kind].list({ botId: fixture.id("bot") })
              .catch(() => []),
          ),
        ).not.toContain("chat invented");
    },
  );
  it("includes the clear warning only for full readers of a chat with private contents", async () => {
    expect(await api("M").koalaChats.open({ threadId: fixture.id("private") })).toHaveProperty(
      "hasPrivateData",
      true,
    );
    expect(await api("T").koalaChats.open({ threadId: fixture.id("private") })).toHaveProperty(
      "hasPrivateData",
      false,
    );
    expect(await api("M").koalaChats.open({ threadId: fixture.id("other-m") })).toHaveProperty(
      "hasPrivateData",
      false,
    );
  });
  it("shows no new labels in a one-person company", async () => {
    await fixture.owner.query('DELETE FROM space_members WHERE "spaceId"=$1 AND "userId"<>$2', [
      fixture.id("space"),
      fixture.id("M"),
    ]);
    const rows = await api("M").memory.list({ botId: fixture.id("bot") });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => !("useOrigin" in row))).toBe(true);
  });
});
