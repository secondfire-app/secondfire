import { randomUUID } from "node:crypto";
import { KoalaNewsPublishInputSchema } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import {
  seedKoalaCompanyAdmin,
  seedKoalaCompanyMember,
} from "./koala-access-fixtures.test-support.js";
import { koalaJohnnyMarkPerson } from "./koala-johnny.js";
import {
  koalaNewsCard,
  koalaNewsForAgentRead,
  koalaNewsForAgents,
  koalaNewsGet,
  koalaNewsList,
  koalaNewsMarkRead,
  koalaNewsPublish,
  koalaNewsRemove,
  koalaNewsUnread,
} from "./koala-news.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";

type Person = "owner" | "johnny" | "admin" | "member";
type Company = { spaceId: string; people: Record<Person, string> };

/**
 * Koala fork, bacheca «Novità» (21/11/2026), on PostgreSQL with the restricted runtime login: two
 * invented companies. Only the service and Johnny's account write the board; every person reads
 * it with their own read marks; an agent's turn reads it and marks nothing. Only invented data.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala news board on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let one: Company;
  let two: Company;
  const prefix = `prova-${randomUUID().slice(0, 8)}`;
  const key = (name: string) => `${prefix}:${name}`;
  const entry = (name: string, title = `Voce ${name}`) =>
    KoalaNewsPublishInputSchema.parse({
      key: key(name),
      title,
      summary: `Riga breve di ${name}`,
      text: `Che cosa cambia con ${name}, per le persone e per gli agenti.`,
      howTo: `Scrivi «prova ${name}».`,
    });
  const as = <T>(
    company: Company,
    person: Person,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    workPractices?: readonly string[],
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant({ ...scope, ...(workPractices ? { workPractices } : {}) }, () =>
      work(scope),
    );
  };
  const operator = (name: string, title?: string) =>
    runAsSystem("test fixture: the operator publishes", () =>
      koalaNewsPublish(db.prisma, entry(name, title), { kind: "operator" }),
    );
  const mine = <T extends { key: string }>(rows: T[]) =>
    rows.filter((row) => row.key.startsWith(prefix));

  const seed = (label: string): Promise<Company> =>
    runAsSystem("test fixture: invented news company", async () => {
      const identity = await provisionMessagingIdentity(db.prisma, {
        provider: "email",
        address: `${label}-${randomUUID()}@example.test`,
      });
      const space = await db.prisma.space.findUniqueOrThrow({ where: { id: identity.spaceId } });
      const people = { owner: identity.userId } as Record<Person, string>;
      for (const person of ["johnny", "admin", "member"] as const) {
        const userId = randomUUID();
        await db.prisma.user.create({
          data: { id: userId, name: `${label} ${person}`, email: `${userId}@example.test` },
        });
        await seedKoalaCompanyMember(db.prisma, {
          spaceId: identity.spaceId,
          organizationId: space.organizationId,
          userId,
          role: "member",
        });
        if (person !== "member")
          await seedKoalaCompanyAdmin(db.prisma, { spaceId: identity.spaceId, userId });
        people[person] = userId;
      }
      return { spaceId: identity.spaceId, people };
    });

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    one = await seed("novita-uno");
    two = await seed("novita-due");
    // Johnny's account: an administrator that follows the cases (koala_support_people).
    await as(one, "johnny", (scope) => koalaJohnnyMarkPerson(db.prisma, scope));
  });
  afterAll(async () => {
    if (db)
      await runAsSystem(
        "test cleanup: news entries",
        () => db.prisma.$executeRaw`DELETE FROM koala_news WHERE "key" LIKE ${`${prefix}:%`}`,
      );
    await db?.prisma.$disconnect();
  });

  it("is written by the operator and read by every person of every company", async () => {
    const written = await operator("chat", "Chat condivisa");
    expect(written.created).toBe(true);
    for (const [company, person] of [
      [one, "owner"],
      [one, "member"],
      [two, "member"],
    ] as const) {
      const { entries } = await as(company, person, () => koalaNewsList(db.prisma));
      const found = mine(entries).find((row) => row.id === written.id);
      expect(found, `${person}`).toMatchObject({
        title: "Chat condivisa",
        summary: "Riga breve di chat",
        howTo: "Scrivi «prova chat».",
        images: [],
        read: false,
      });
    }
    // The same key again updates the entry: one entry, never two.
    const again = await operator("chat", "Chat condivisa con le persone");
    expect(again).toEqual({ id: written.id, created: false });
    const read = await as(two, "owner", () => koalaNewsGet(db.prisma, written.id));
    expect(read.title).toBe("Chat condivisa con le persone");
  });

  it("refuses every person who is not the service or Johnny's account", async () => {
    const written = await operator("solo-operatore");
    for (const person of ["member", "admin", "owner"] as const)
      await expect(
        as(one, person, (scope) =>
          koalaNewsPublish(db.prisma, entry(`di-${person}`), {
            kind: "johnny",
            userId: scope.userId,
          }),
        ),
        person,
      ).rejects.toThrow();
    // Not as the operator either, nor by changing or deleting the operator's entry.
    await expect(
      as(one, "member", () =>
        koalaNewsPublish(db.prisma, entry("finto-operatore"), { kind: "operator" }),
      ),
    ).rejects.toThrow();
    const changed = await as(
      one,
      "admin",
      () =>
        db.prisma.$executeRaw`UPDATE koala_news SET title = 'cambiata' WHERE id = ${written.id}`,
    );
    const deleted = await as(
      one,
      "owner",
      () => db.prisma.$executeRaw`DELETE FROM koala_news WHERE id = ${written.id}`,
    );
    expect([changed, deleted]).toEqual([0, 0]);
    const still = await as(one, "member", () => koalaNewsGet(db.prisma, written.id));
    expect(still.title).toBe("Voce solo-operatore");
    // An agent's turn of Johnny's account writes nothing.
    await expect(
      as(
        one,
        "johnny",
        (scope) =>
          koalaNewsPublish(db.prisma, entry("dal-turno"), { kind: "johnny", userId: scope.userId }),
        [],
      ),
    ).rejects.toThrow();
  });

  it("lets Johnny's account write and change its own entries, not the operator's", async () => {
    const written = await as(one, "johnny", (scope) =>
      koalaNewsPublish(db.prisma, entry("johnny"), { kind: "johnny", userId: scope.userId }),
    );
    expect(written.created).toBe(true);
    const again = await as(one, "johnny", (scope) =>
      koalaNewsPublish(db.prisma, entry("johnny", "Voce di Johnny, corretta"), {
        kind: "johnny",
        userId: scope.userId,
      }),
    );
    expect(again).toEqual({ id: written.id, created: false });
    await operator("dell-operatore");
    await expect(
      as(one, "johnny", (scope) =>
        koalaNewsPublish(db.prisma, entry("dell-operatore"), {
          kind: "johnny",
          userId: scope.userId,
        }),
      ),
    ).rejects.toThrow();
    // Johnny of one company is nobody in another.
    await expect(
      runAsTenant({ spaceId: two.spaceId, userId: one.people.johnny }, () =>
        koalaNewsPublish(db.prisma, entry("altro-spazio"), {
          kind: "johnny",
          userId: one.people.johnny,
        }),
      ),
    ).rejects.toThrow();
    expect(
      mine((await as(two, "member", () => koalaNewsList(db.prisma))).entries).find(
        (row) => row.id === written.id,
      )?.title,
    ).toBe("Voce di Johnny, corretta");
  });

  it("keeps each person's read marks their own", async () => {
    const first = await operator("letta");
    const second = await operator("non-letta");
    const before = await as(one, "member", () => koalaNewsUnread(db.prisma));
    const left = await as(one, "owner", (scope) => koalaNewsMarkRead(db.prisma, scope, [first.id]));
    expect(typeof left).toBe("number");
    const ownerRows = mine((await as(one, "owner", () => koalaNewsList(db.prisma))).entries);
    expect(ownerRows.find((row) => row.id === first.id)?.read).toBe(true);
    expect(ownerRows.find((row) => row.id === second.id)?.read).toBe(false);
    // The member's marks did not change.
    expect(await as(one, "member", () => koalaNewsUnread(db.prisma))).toBe(before);
    const memberRows = mine((await as(one, "member", () => koalaNewsList(db.prisma))).entries);
    expect(memberRows.find((row) => row.id === first.id)?.read).toBe(false);
    // Nobody marks for somebody else, and nobody reads somebody else's marks.
    await expect(
      as(
        one,
        "member",
        () =>
          db.prisma.$executeRaw`INSERT INTO koala_news_reads ("userId","newsId")
          VALUES (${one.people.owner}, ${second.id})`,
      ),
    ).rejects.toThrow();
    const seen = await as(
      one,
      "member",
      () =>
        db.prisma.$queryRaw<Array<{ userId: string }>>`
        SELECT "userId" FROM koala_news_reads WHERE "newsId" = ${first.id}`,
    );
    expect(seen).toEqual([]);
    // An agent's turn of the member reads the board but marks nothing.
    await expect(
      as(one, "member", (scope) => koalaNewsMarkRead(db.prisma, scope, [second.id]), []),
    ).rejects.toThrow();
    // «Segna tutte come lette».
    expect(await as(one, "member", (scope) => koalaNewsMarkRead(db.prisma, scope))).toBe(0);
    const all = mine((await as(one, "member", () => koalaNewsList(db.prisma))).entries);
    expect(all.every((row) => row.read)).toBe(true);
  });

  it("shows the «Novità di oggi» card once, then only what is new", async () => {
    await operator("scheda-1");
    const shown = mine(await as(two, "admin", (scope) => koalaNewsCard(db.prisma, scope)));
    expect(shown.map((row) => row.key)).toContain(key("scheda-1"));
    expect(mine(await as(two, "admin", (scope) => koalaNewsCard(db.prisma, scope)))).toEqual([]);
    await operator("scheda-2");
    const next = mine(await as(two, "admin", (scope) => koalaNewsCard(db.prisma, scope)));
    expect(next.map((row) => row.key)).toEqual([key("scheda-2")]);
    // Another person still has the card to see.
    const other = mine(await as(two, "member", (scope) => koalaNewsCard(db.prisma, scope)));
    expect(other.map((row) => row.key)).toEqual(
      expect.arrayContaining([key("scheda-1"), key("scheda-2")]),
    );
  });

  it("gives every agent's turn the recent titles and the full text", async () => {
    const written = await operator("agenti", "Novità per gli agenti");
    const lines = await as(one, "member", () => koalaNewsForAgents(db.prisma), []);
    expect(lines.find((line) => line.id === written.id)).toMatchObject({
      title: "Novità per gli agenti",
      summary: "Riga breve di agenti",
    });
    const full = await as(
      one,
      "member",
      () => koalaNewsForAgentRead(db.prisma, { id: written.id }),
      [],
    );
    expect(full).toEqual([
      expect.objectContaining({
        text: "Che cosa cambia con agenti, per le persone e per gli agenti.",
      }),
    ]);
    // An entry published long ago is not in the context.
    await runAsSystem("test fixture: an old entry", () =>
      koalaNewsPublish(
        db.prisma,
        { ...entry("vecchia"), publishedAt: new Date(Date.now() - 30 * 86_400_000).toISOString() },
        { kind: "operator" },
      ),
    );
    const recent = await as(one, "member", () => koalaNewsForAgents(db.prisma), []);
    expect(recent.some((line) => line.title === "Voce vecchia")).toBe(false);
  });

  it("answers «not found» for an unknown entry, and only the service removes one", async () => {
    await expect(as(one, "member", () => koalaNewsGet(db.prisma, randomUUID()))).rejects.toThrow(
      IsolationError,
    );
    await operator("da-togliere");
    expect(await as(one, "owner", () => koalaNewsRemove(db.prisma, key("da-togliere")))).toBe(
      false,
    );
    expect(
      await runAsSystem("test: the operator removes", () =>
        koalaNewsRemove(db.prisma, key("da-togliere")),
      ),
    ).toBe(true);
  });
});
