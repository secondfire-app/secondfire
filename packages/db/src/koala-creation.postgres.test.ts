import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commitBotUpdate } from "./bot-update.js";
import { createDb } from "./client.js";
import { provisionMessagingIdentity } from "./messaging.js";
import { createRepos } from "./repos.js";
import { asSystem, runAsSystem, runAsTenant } from "./row-security.js";

const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
describePostgres("persisted Koala creation", () => {
  let db: ReturnType<typeof createDb>;
  let owner: { userId: string; spaceId: string };
  const address = `+1553${Math.floor(Math.random() * 9000000 + 1000000)}`;
  const actor = () => ({ ...owner, email: "koala@example.test", isDeploymentOwner: false });
  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    owner = await runAsSystem("Koala invented fixture", () =>
      provisionMessagingIdentity(
        db.prisma,
        { provider: "sendblue", address },
        { signupsEnabled: undefined, signupAllowlist: undefined },
      ),
    );
  });
  afterAll(async () => {
    if (!db) return;
    if (owner) {
      const system = asSystem(db.prisma, "Koala fixture cleanup");
      await system.messagingIdentity.deleteMany({ where: { provider: "sendblue", address } });
      await system.organization.deleteMany({ where: { id: owner.spaceId } });
      await system.user.deleteMany({ where: { id: owner.userId } });
    }
    await db.prisma.$disconnect();
    await db.pool.end();
  });
  it("creates forty distinct pairs even concurrently, and a saved pair wins after reload", async () => {
    await runAsTenant(owner, async () => {
      const repos = createRepos(db.prisma);
      const input = (n: number) => ({
        name: `Agente ${n}`,
        description: "",
        instructions: "",
        notifyOnFinish: true,
        avatarSet: "organic" as const,
      });
      const first = (await repos.listBots(actor()))[0]!;
      expect(first.avatarSet).toBe("rakazo");
      expect(first.koalaAppearance).toEqual({ ears: "classiche", nose: "classico" });
      const bots = [first];
      // Small concurrent batches verify the existing space lock serializes the count.
      for (let n = 1; n < 40; n += 3)
        bots.push(
          ...(await Promise.all(
            [n, n + 1, n + 2].filter((i) => i < 40).map((i) => repos.createBot(actor(), input(i))),
          )),
        );
      expect(new Set(bots.map((bot) => JSON.stringify(bot.koalaAppearance))).size).toBe(40);
      expect(bots.every((bot) => bot.avatarSet === "rakazo")).toBe(true);
      const pair = { ears: "basse", nose: "scudo" };
      await commitBotUpdate({
        prisma: db.prisma,
        notify: async () => {},
        spaceId: owner.spaceId,
        threadId: first.threadId,
        botId: first.id,
        data: { koalaAppearance: pair },
        emitBotUpdated: true,
      });
      const loaded = (await repos.listBots(actor())).find((bot) => bot.id === first.id)!;
      expect(loaded.koalaAppearance).toEqual(pair);
      const compact = (await repos.listSpaceBotsForSpaces([owner.spaceId], owner.userId)).find(
        (bot) => bot.id === first.id,
      )!;
      expect(compact.koalaAppearance).toEqual(pair);
    });
  });
});
