import {
  BOT_COLORS,
  KOALA_EARS,
  KOALA_FURS,
  KOALA_NOSES,
  koalaFurAllowsColor,
  koalaLookKey,
  readKoalaAppearance,
} from "@rakazo/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitBotUpdate } from "./bot-update.js";
import { createDb } from "./client.js";
import { provisionMessagingIdentity } from "./messaging.js";
import { createRepos } from "./repos.js";
import { asSystem, runAsSystem, runAsTenant } from "./row-security.js";
import { createSpaceForMember } from "./spaces.js";

const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
describePostgres("persisted Koala creation", () => {
  let db: ReturnType<typeof createDb>;
  let owner: { userId: string; spaceId: string };
  const address = `+1553${Math.floor(Math.random() * 9000000 + 1000000)}`;
  const actor = () => ({ ...owner, email: "koala@example.test", isDeploymentOwner: false });
  beforeEach(async () => {
    db = createDb(process.env.DATABASE_URL!);
    owner = await runAsSystem("Koala invented fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "sendblue", address }),
    );
  });
  afterEach(async () => {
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
  const input = (n: number) => ({
    name: `Agente ${n}`,
    description: "",
    instructions: "",
    notifyOnFinish: true,
  });
  it("gives forty agents forty different koalas even concurrently, in the new format", async () => {
    await runAsTenant(owner, async () => {
      const repos = createRepos(db.prisma);
      const first = (await repos.listBots(actor()))[0]!;
      expect(first.avatarSet).toBe("rakazo");
      const bots = [first];
      // Small concurrent batches verify the space lock serializes the roster each one reads.
      for (let n = 1; n < 40; n += 3)
        bots.push(
          ...(await Promise.all(
            [n, n + 1, n + 2]
              .filter((i) => i < 40)
              .map((i) => repos.createBot(actor(), { ...input(i), avatarSet: "organic" })),
          )),
        );
      expect(bots.every((bot) => bot.avatarSet === "rakazo")).toBe(true);
      for (const bot of bots) {
        expect(KOALA_EARS).toContain(bot.koalaAppearance!.ears);
        expect(KOALA_NOSES).toContain(bot.koalaAppearance!.nose);
        expect(KOALA_FURS).toContain(bot.koalaAppearance!.fur);
        expect(koalaFurAllowsColor(bot.koalaAppearance!.fur, bot.color)).toBe(true);
      }
      expect(new Set(bots.map((bot) => koalaLookKey(bot.koalaAppearance!, bot.color))).size).toBe(
        40,
      );
      // The twenty ear and nose pairs are all used before any is used twice.
      const pairs = bots
        .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((bot) => `${bot.koalaAppearance!.ears}/${bot.koalaAppearance!.nose}`);
      expect(new Set(pairs.slice(0, 20)).size).toBe(20);
      expect(new Set(pairs).size).toBe(20);
      const saved = await db.prisma.bot.findMany({
        where: { spaceId: owner.spaceId },
        select: { koalaAppearance: true },
      });
      for (const row of saved)
        expect(row.koalaAppearance).toEqual(readKoalaAppearance(row.koalaAppearance));
    });
  });
  it("reads a look saved in the old format as the new shapes, without rewriting the row", async () => {
    await runAsTenant(owner, async () => {
      const repos = createRepos(db.prisma);
      const first = (await repos.listBots(actor()))[0]!;
      const old = { ears: "basse", nose: "scudo" };
      await db.prisma.bot.update({ where: { id: first.id }, data: { koalaAppearance: old } });
      const expected = { ears: "piegate", nose: "triangolo", fur: "chiaro" };
      const loaded = (await repos.listBots(actor())).find((bot) => bot.id === first.id)!;
      expect(loaded.koalaAppearance).toEqual(expected);
      const compact = (await repos.listSpaceBotsForSpaces([owner.spaceId], owner.userId)).find(
        (bot) => bot.id === first.id,
      )!;
      expect(compact.koalaAppearance).toEqual(expected);
      expect(
        (await db.prisma.bot.findUniqueOrThrow({ where: { id: first.id } })).koalaAppearance,
      ).toEqual(old);
      // The next agent does not take the pair the old one is read as.
      const colour = first.color;
      const next = await repos.createBot(actor(), { ...input(1), color: colour });
      expect(next.koalaAppearance).not.toMatchObject({ ears: "piegate", nose: "triangolo" });
    });
  });
  it("saves a chosen look in the new format, and a look that was saved wins after reload", async () => {
    await runAsTenant(owner, async () => {
      const repos = createRepos(db.prisma);
      const first = (await repos.listBots(actor()))[0]!;
      const look = { ears: "ciuffo", nose: "lungo", fur: "medio" } as const;
      await commitBotUpdate({
        prisma: db.prisma,
        notify: async () => {},
        spaceId: owner.spaceId,
        threadId: first.threadId,
        botId: first.id,
        data: { koalaAppearance: look },
        emitBotUpdated: true,
      });
      const loaded = (await repos.listBots(actor())).find((bot) => bot.id === first.id)!;
      expect(loaded.koalaAppearance).toEqual(look);
      const chosen = await repos.createBot(actor(), {
        ...input(1),
        color: "#2A92FE",
        koalaAppearance: look,
      });
      expect(chosen.koalaAppearance).toEqual(look);
      // Medium fur is not allowed with green: the fur is light, the color stays.
      const green = await repos.createBot(actor(), {
        ...input(2),
        color: "#00C972",
        koalaAppearance: look,
      });
      expect(green.color).toBe("#00C972");
      expect(green.koalaAppearance).toEqual({ ...look, fur: "chiaro" });
    });
  });
  it("counts archived agents, and frees the look of a permanently deleted one", async () => {
    await runAsTenant(owner, async () => {
      const repos = createRepos(db.prisma);
      const bots = await repos.listBots(actor());
      for (let n = 1; n < 20; n++)
        bots.push(await repos.createBot(actor(), { ...input(n), color: "#2A92FE" }));
      const pair = (bot: (typeof bots)[number]) =>
        `${bot.koalaAppearance!.ears}/${bot.koalaAppearance!.nose}`;
      const created = bots.slice(1);
      expect(new Set(created.map(pair)).size).toBe(19);
      const archived = created[0]!;
      await db.prisma.bot.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
      const deleted = created[1]!;
      await db.prisma.$transaction(async (tx) => {
        await tx.botDeletion.create({
          data: {
            id: deleted.id,
            spaceId: owner.spaceId,
            name: deleted.name,
            deletedByUserId: owner.userId,
            memoriesPreserved: false,
          },
        });
        await tx.bot.delete({ where: { id: deleted.id } });
      });
      const others = new Set(created.filter((bot) => bot.id !== deleted.id).map(pair));
      const next = await repos.createBot(actor(), { ...input(20), color: "#2A92FE" });
      expect(others.has(pair(next))).toBe(false);
      expect(next.koalaAppearance!.fur).toBe("chiaro");
    });
  });
  /** A second space of the same company, seeded as system as the product does. */
  const secondSpace = () =>
    runAsSystem("Koala fixture: a second space", async () =>
      createSpaceForMember(db.prisma, {
        currentSpaceId: owner.spaceId,
        userId: owner.userId,
        name: "Magazzino",
      }),
    ).then((space) => ({ userId: owner.userId, spaceId: space.id }));
  /** Every ear and nose pair, light, in one color: the company has no light look left in it. */
  const fillLight = async (where: { userId: string; spaceId: string }, color: string) => {
    const repos = createRepos(db.prisma);
    await runAsTenant(where, async () => {
      for (const ears of KOALA_EARS)
        for (const nose of KOALA_NOSES)
          await repos.createBot(
            { ...where, email: "koala@example.test", isDeploymentOwner: false },
            { ...input(0), color, koalaAppearance: { ears, nose, fur: "chiaro" } },
          );
    });
  };
  it("counts the agents in every space of the company", async () => {
    const warehouse = await secondSpace();
    await fillLight(warehouse, "#2A92FE");
    const next = await runAsTenant(owner, () =>
      createRepos(db.prisma).createBot(actor(), { ...input(1), color: "#2A92FE" }),
    );
    // Every light blue look is worn in the other space: the new agent has medium fur.
    expect(next.koalaAppearance!.fur).toBe("medio");
  });
  it("does not count another company's agents", async () => {
    const other = await runAsSystem("Koala invented fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "sendblue", address: `${address}9` }),
    );
    try {
      await fillLight(other, "#2A92FE");
      const next = await runAsTenant(owner, () =>
        createRepos(db.prisma).createBot(actor(), { ...input(1), color: "#2A92FE" }),
      );
      expect(next.koalaAppearance!.fur).toBe("chiaro");
    } finally {
      const system = asSystem(db.prisma, "Koala fixture cleanup");
      await system.messagingIdentity.deleteMany({
        where: { provider: "sendblue", address: `${address}9` },
      });
      await system.organization.deleteMany({ where: { id: other.spaceId } });
      await system.user.deleteMany({ where: { id: other.userId } });
    }
  });
  it("keeps automatic colors balanced across existing agents", async () => {
    await runAsTenant(owner, async () => {
      const repos = createRepos(db.prisma);
      await db.prisma.bot.updateMany({
        where: { spaceId: owner.spaceId },
        data: { color: BOT_COLORS[0] },
      });
      const colors = [BOT_COLORS[0]];
      for (let n = 1; n < BOT_COLORS.length; n++) {
        const bot = await repos.createBot(actor(), {
          name: `Colore ${n}`,
          description: "",
          instructions: "",
          notifyOnFinish: true,
        });
        colors.push(bot.color);
      }
      expect(new Set(colors).size).toBe(BOT_COLORS.length);
    });
  });
});
