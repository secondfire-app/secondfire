import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";
import { createRepos } from "./bots/bot-repository.js";
import { asSystem, runAsSystem, runAsTenant } from "./database/row-security.js";
import { createSpaceForMember } from "./spaces/spaces.js";

// The migration switches a trigger off, which only the owner of the tables may do.
const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL && process.env.DATABASE_MIGRATION_URL
    ? describe
    : describe.skip;
const MIGRATION = new URL(
  "../prisma/migrations/29990119100000_koala_look_twins/migration.sql",
  import.meta.url,
);
const PHOTO = "data:image/png;base64,iVBORw0KGgo=";
type Company = { userId: string; spaceId: string; address: string };
type Saved = {
  id: string;
  name: string;
  spaceId: string;
  color: string;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  koalaAppearance: unknown;
};

/**
 * The migration on the real `bots` table, with its triggers and row security, run the way
 * `prisma migrate deploy` runs it: the whole file, as one script, by the owner of the tables.
 */
describePostgres("Koala twins after the conversion (migration on the real tables)", () => {
  let db: ReturnType<typeof createDb>;
  let rossi: Company;
  let bianchi: Company;
  let warehouse: string;
  const names = new Map<string, string>();
  const company = async (): Promise<Company> => {
    const address = `+1556${Math.floor(Math.random() * 9000000 + 1000000)}`;
    const owner = await runAsSystem("Koala invented fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "sendblue", address }),
    );
    return { ...owner, address };
  };
  const actor = (who: Company, spaceId = who.spaceId) => ({
    userId: who.userId,
    spaceId,
    email: "koala@example.test",
    isDeploymentOwner: false,
  });
  /** An agent created as the product creates it, then saved the way an older version saved it. */
  const agent = async (
    who: Company,
    name: string,
    day: number,
    color: string,
    koalaAppearance: unknown,
    spaceId = who.spaceId,
  ) => {
    const bot = await runAsTenant({ userId: who.userId, spaceId }, () =>
      createRepos(db.prisma).createBot(actor(who, spaceId), {
        name,
        description: "",
        instructions: "",
        notifyOnFinish: true,
      }),
    );
    await asSystem(db.prisma, "Koala fixture in the old format").bot.update({
      where: { id: bot.id },
      data: {
        color,
        koalaAppearance: koalaAppearance === null ? undefined : (koalaAppearance as never),
        createdAt: new Date(Date.UTC(2026, 10, day)),
      },
    });
    if (koalaAppearance === null)
      await asSystem(db.prisma, "Koala fixture without a look").$executeRaw`
        UPDATE bots SET "koalaAppearance" = NULL WHERE id = ${bot.id}`;
    names.set(bot.id, name);
    return bot.id;
  };
  const rows = async (): Promise<Map<string, Saved>> => {
    const found = await asSystem(db.prisma, "Koala fixture check").bot.findMany({
      where: { id: { in: [...names.keys()] } },
      select: {
        id: true,
        name: true,
        spaceId: true,
        color: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
        koalaAppearance: true,
      },
    });
    return new Map(found.map((row) => [row.name, row as Saved]));
  };
  const migrate = async () => {
    const client = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL });
    await client.connect();
    try {
      await client.query(await readFile(MIGRATION, "utf8"));
      const guard = await client.query(
        "SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'bots'::regclass AND tgname = 'koala_access_guard_bot_update'",
      );
      return guard.rows[0]?.tgenabled as string | undefined;
    } finally {
      await client.end();
    }
  };
  /** The names of the agents whose saved look changed, and how. */
  const changes = (before: Map<string, Saved>, after: Map<string, Saved>) =>
    Object.fromEntries(
      [...after.values()]
        .filter(
          (row) =>
            JSON.stringify(row.koalaAppearance) !==
            JSON.stringify(before.get(row.name)!.koalaAppearance),
        )
        .map((row) => [row.name, row.koalaAppearance]),
    );

  beforeEach(async () => {
    db = createDb(process.env.DATABASE_URL!);
    names.clear();
    rossi = await company();
    bianchi = await company();
    // As the product does: a new space is seeded as system (apps/api/src/routes/spaces.ts).
    warehouse = await runAsSystem("Koala fixture: a second space", async () => {
      const space = await createSpaceForMember(db.prisma, {
        currentSpaceId: rossi.spaceId,
        userId: rossi.userId,
        name: "Magazzino",
      });
      return space.id;
    });
    // The agents each space starts with wear a color no case below uses.
    await asSystem(db.prisma, "Koala fixture").bot.updateMany({
      where: { spaceId: { in: [rossi.spaceId, warehouse, bianchi.spaceId] } },
      data: { color: "#FFFFFF" },
    });
  });
  afterEach(async () => {
    if (!db) return;
    const system = asSystem(db.prisma, "Koala fixture cleanup");
    for (const who of [rossi, bianchi].filter(Boolean)) {
      await system.messagingIdentity.deleteMany({
        where: { provider: "sendblue", address: who.address },
      });
      await system.organization.deleteMany({ where: { id: who.spaceId } });
      await system.user.deleteMany({ where: { id: who.userId } });
    }
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it("adds only medium fur, to the later twin of each company, and changes nothing else", async () => {
    const old = (ears: string, nose: string) => ({ ears, nose });
    // Converted twins: Vendite is read as Piegate and classic like Acquisti.
    await agent(rossi, "Vendite", 1, "#FF781C", old("punta", "esagono"));
    await agent(rossi, "Acquisti", 2, "#FF781C", old("basse", "rombo"));
    // Twins in a color medium fur does not take (the second in gray's earlier value).
    await agent(rossi, "Grigio 1", 1, "#94A3B8", old("punta", "rombo"));
    await agent(rossi, "Grigio 2", 2, "#64748B", old("basse", "esagono"));
    // Three twins: one stays light, one goes medium, the third stays as it is.
    await agent(rossi, "Blu 1", 1, "#2A92FE", old("punta", "rombo"));
    await agent(rossi, "Blu 2", 2, "#2A92FE", old("basse", "esagono"));
    await agent(rossi, "Blu 3", 3, "#2A92FE", old("punta", "esagono"));
    // The medium look is already worn, by a later agent: nobody moves.
    await agent(rossi, "Viola 1", 1, "#A97EFE", {
      ears: "piegate",
      nose: "classico",
      fur: "chiaro",
    });
    await agent(rossi, "Viola 2", 2, "#A97EFE", old("punta", "rombo"));
    await agent(rossi, "Viola 3", 3, "#A97EFE", {
      ears: "piegate",
      nose: "classico",
      fur: "medio",
    });
    // Twins in two spaces of the same company.
    await agent(rossi, "Rosso qui", 1, "#FF3E51", old("grandi", "scudo"));
    await agent(rossi, "Rosso in magazzino", 2, "#FF3E51", old("grandi", "triangolo"), warehouse);
    // Brown in its earlier value, and brown saved with a figure of the original's set.
    await agent(rossi, "Marrone", 1, "#8D6E63", old("piccole", "largo"));
    await agent(rossi, "Marrone figura", 2, "#a27952::shape_2", old("piccole", "largo"));
    // Already saved with a fur: never changed.
    await agent(rossi, "Giallo 1", 1, "#FFAF38", {
      ears: "piegate",
      nose: "classico",
      fur: "chiaro",
    });
    await agent(rossi, "Giallo 2", 2, "#FFAF38", {
      ears: "piegate",
      nose: "classico",
      fur: "chiaro",
    });
    // Photos are left out.
    await agent(rossi, "Foto 1", 1, PHOTO, old("punta", "rombo"));
    await agent(rossi, "Foto 2", 2, PHOTO, old("punta", "rombo"));
    // Values that cannot be read are left alone.
    await agent(rossi, "Rosa 1", 1, "#FF5EB1", { ears: "round" });
    await agent(rossi, "Rosa 2", 2, "#FF5EB1", { ears: "round" });
    await agent(rossi, "Rosa 3", 3, "#FF5EB1", "punta/rombo");
    await agent(rossi, "Rosa 4", 4, "#FF5EB1", null);
    // Another company: the same look as Acquisti, but its only one.
    await agent(bianchi, "Acquisti altrove", 5, "#FF781C", old("punta", "esagono"));

    const before = await rows();
    expect(await migrate()).toBe("O");
    const after = await rows();
    expect(changes(before, after)).toEqual({
      Acquisti: { ears: "basse", nose: "rombo", fur: "medio" },
      "Blu 2": { ears: "basse", nose: "esagono", fur: "medio" },
      "Rosso in magazzino": { ears: "grandi", nose: "triangolo", fur: "medio" },
      "Marrone figura": { ears: "piccole", nose: "largo", fur: "medio" },
    });
    // Color, space, dates and every other column stay as they were.
    for (const [name, row] of after) {
      const { koalaAppearance: _now, ...rest } = row;
      const { koalaAppearance: _then, ...was } = before.get(name)!;
      expect(rest).toEqual(was);
    }

    // A second run changes nothing, and the guard is on again after each run.
    expect(await migrate()).toBe("O");
    expect(changes(after, await rows())).toEqual({});
  });

  it("holds when no agent needs it", async () => {
    const before = await rows();
    expect(await migrate()).toBe("O");
    expect(changes(before, await rows())).toEqual({});
  });
});
