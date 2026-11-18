import {
  BOT_COLORS,
  chooseKoalaAppearance,
  KOALA_EARS,
  KOALA_FURS,
  KOALA_NOSES,
  koalaCreationLook,
  koalaLookKey,
  readKoalaAppearance,
} from "@rakazo/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitBotUpdate } from "./bots/bot-update.js";
import { createDb } from "./database/client.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";
import { createRepos } from "./bots/bot-repository.js";
import { asSystem, runAsSystem, runAsTenant } from "./database/row-security.js";
import { createSpaceForMember } from "./spaces/spaces.js";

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
  it("gives forty agents forty different koalas when real clients create them together", async () => {
    const BLUE = "#2A92FE";
    const warehouse = await secondSpace();
    const repos = createRepos(db.prisma);
    const first = await runAsTenant(owner, async () => (await repos.listBots(actor()))[0]!);
    await asSystem(db.prisma, "Koala fixture").bot.updateMany({
      where: { spaceId: { in: [owner.spaceId, warehouse.spaceId] } },
      data: { color: BLUE },
    });
    // What every creation sheet saw when it opened: the list of its space, before any of them.
    const seen = [{ koalaAppearance: first.koalaAppearance, color: BLUE }];
    const request = (n: number) => ({
      ...input(n),
      color: BLUE,
      // Exactly what the web and phone creation sheets send when the person chose nothing.
      ...koalaCreationLook(chooseKoalaAppearance(seen, BLUE, Math.random), false),
    });
    const created = [];
    for (let n = 1; n < 40; n += 3)
      created.push(
        ...(await Promise.all(
          [n, n + 1, n + 2]
            .filter((i) => i < 40)
            .map((i) =>
              i % 2
                ? runAsTenant(owner, () => repos.createBot(actor(), request(i)))
                : runAsTenant(warehouse, () =>
                    repos.createBot(
                      { ...warehouse, email: "koala@example.test", isDeploymentOwner: false },
                      request(i),
                    ),
                  ),
            ),
        )),
      );
    const bots = await asSystem(db.prisma, "Koala fixture check").bot.findMany({
      where: { spaceId: { in: [owner.spaceId, warehouse.spaceId] } },
      select: { koalaAppearance: true, color: true, createdAt: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    expect(bots).toHaveLength(40);
    const looks = bots
      .filter((bot) => bot.color === BLUE)
      .map((bot) => readKoalaAppearance(bot.koalaAppearance)!);
    for (const look of looks) {
      expect(KOALA_EARS).toContain(look.ears);
      expect(KOALA_NOSES).toContain(look.nose);
      expect(KOALA_FURS).toContain(look.fur);
    }
    // Twenty pairs, two furs: forty blue koalas, all different.
    const blue = looks;
    expect(new Set(blue.map((look) => koalaLookKey(look, BLUE))).size).toBe(40);
    // The twenty ear and nose pairs are all used before any is used twice.
    const pairs = blue.map((look) => `${look.ears}/${look.nose}`);
    expect(new Set(pairs.slice(0, 20)).size).toBe(20);
    for (const row of await asSystem(db.prisma, "Koala fixture check").bot.findMany({
      where: { spaceId: owner.spaceId },
      select: { koalaAppearance: true },
    }))
      expect(row.koalaAppearance).toEqual(readKoalaAppearance(row.koalaAppearance));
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
  it("keeps the koala the sheet showed while it is free, and replaces it once it is not", async () => {
    const BLUE = "#2A92FE";
    const repos = createRepos(db.prisma);
    await runAsTenant(owner, async () => {
      // The first agent got its koala at random, and the server keeps the koala a sheet showed only
      // while its ears and nose are among the pairs the company wears least: show a pair nobody
      // wears yet.
      const worn = new Set(
        (await repos.listBots(actor())).map(
          (bot) => `${bot.koalaAppearance!.ears}/${bot.koalaAppearance!.nose}`,
        ),
      );
      const [ears, nose] = KOALA_EARS.flatMap((e) => KOALA_NOSES.map((n) => [e, n] as const)).find(
        ([e, n]) => !worn.has(`${e}/${n}`),
      )!;
      const shown = { ears, nose, fur: "chiaro" } as const;
      const kept = await repos.createBot(actor(), {
        ...input(1),
        color: BLUE,
        ...koalaCreationLook(shown, false),
      });
      expect(kept.koalaAppearance).toEqual(shown);
      // The same proposal again: that koala is taken now, so the server gives another.
      const again = await repos.createBot(actor(), {
        ...input(2),
        color: BLUE,
        ...koalaCreationLook(shown, false),
      });
      expect(again.koalaAppearance).not.toEqual(shown);
      expect(`${again.koalaAppearance!.ears}/${again.koalaAppearance!.nose}`).not.toBe(
        `${ears}/${nose}`,
      );
      // Archived agents count: an archived one's look is not handed out again.
      await db.prisma.bot.update({ where: { id: again.id }, data: { archivedAt: new Date() } });
      const third = await repos.createBot(actor(), {
        ...input(3),
        color: BLUE,
        ...koalaCreationLook(again.koalaAppearance, false),
      });
      expect(third.koalaAppearance).not.toEqual(again.koalaAppearance);
      // A look the person chose is kept, even one another agent wears.
      const twin = await repos.createBot(actor(), {
        ...input(4),
        color: BLUE,
        ...koalaCreationLook(shown, true),
      });
      expect(twin.koalaAppearance).toEqual(shown);
    });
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
