import { createRouterClient } from "@orpc/server";
import { createDb, getKoalaWebReading, runAsSystem, runAsTenant } from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/**
 * Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026) on PostgreSQL with the
 * restricted login: off for a new space, changed only by the owner or an administrator, read by
 * the company's people (their agents' runs read it as them), never across companies.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala web reading switch on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let a: KoalaPracticeCompany;
    let b: KoalaPracticeCompany;
    const rpc = (company: KoalaPracticeCompany, person: KoalaPracticePerson) =>
      createRouterClient(createRouter({ prisma: db.prisma } as unknown as RouterDeps), {
        context: { actor: koalaPracticeActor(company, person), sessionId: "lettura-web" },
      });
    const asPerson = <T>(
      company: KoalaPracticeCompany,
      person: KoalaPracticePerson,
      fn: () => Promise<T>,
    ) => runAsTenant({ spaceId: company.spaceId, userId: company.people[person] }, fn);

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      a = await seedKoalaPracticeCompany(db.prisma, "lettura-a");
      b = await seedKoalaPracticeCompany(db.prisma, "lettura-b");
    });
    afterAll(async () => {
      await db?.pool.end();
    });

    it("is off for a new space", async () => {
      expect(await rpc(a, "owner").koalaWebReading.get()).toEqual({
        readAllSites: false,
        canManage: true,
      });
      expect(await rpc(a, "memberA").koalaWebReading.get()).toEqual({
        readAllSites: false,
        canManage: false,
      });
    });

    it("is changed only by the owner or an administrator, in Italian", async () => {
      for (const person of ["memberA", "guest"] as const) {
        await expect(
          rpc(a, person).koalaWebReading.set({ readAllSites: true }),
          person,
        ).rejects.toThrow(/Solo il proprietario e gli amministratori/);
      }
      // A consultant is stopped earlier, by the consultant's own gate.
      await expect(
        rpc(a, "consultant").koalaWebReading.set({ readAllSites: true }),
      ).rejects.toThrow(/Non permesso/);
      expect(await rpc(a, "owner").koalaWebReading.set({ readAllSites: true })).toEqual({
        readAllSites: true,
        canManage: true,
      });
      expect(await rpc(a, "memberA").koalaWebReading.get()).toEqual({
        readAllSites: true,
        canManage: false,
      });
    });

    // Seen on the test server (21/11/2026): a guest of the company also listed among its
    // administrators. The database never lets a guest change the switch, so the screen and the API
    // must say so in Italian instead of failing with an internal error.
    it("refuses a guest appointment and reserves the web-reading switch for internal administrators", async () => {
      const current = await rpc(a, "owner").koalaWebReading.get();
      try {
        await expect(
          runAsSystem(
            "test: un ospite non può ricevere la nomina",
            () => db.prisma.$executeRaw`INSERT INTO koala_company_admins ("spaceId", "userId")
            VALUES (${a.spaceId}, ${a.people.guest}) ON CONFLICT DO NOTHING`,
          ),
        ).rejects.toThrow("koala_appointment_internal_required");
        expect(await rpc(a, "guest").koalaWebReading.get()).toMatchObject({ canManage: false });
        await expect(
          rpc(a, "guest").koalaWebReading.set({ readAllSites: !current.readAllSites }),
        ).rejects.toThrow(/Solo il proprietario e gli amministratori/);
        expect(await rpc(a, "owner").koalaWebReading.get()).toEqual(current);
      } finally {
        await runAsSystem(
          "test: tolgo l'ospite dagli amministratori",
          () =>
            db.prisma.$executeRaw`DELETE FROM koala_company_admins
            WHERE "spaceId" = ${a.spaceId} AND "userId" = ${a.people.guest}`,
        );
      }
    });

    it("refuses a direct write by a company person, even past the API check", async () => {
      await expect(
        asPerson(
          a,
          "memberA",
          () => db.prisma.$executeRaw`UPDATE koala_web_reading_settings
            SET "readAllSites" = false, "updatedByUserId" = ${a.people.memberA}
            WHERE "spaceId" = ${a.spaceId}`,
        ),
      ).resolves.toBe(0);
      await expect(
        asPerson(
          b,
          "memberA",
          () => db.prisma.$executeRaw`INSERT INTO koala_web_reading_settings
            ("spaceId", "readAllSites", "updatedByUserId")
            VALUES (${b.spaceId}, true, ${b.people.memberA})`,
        ),
      ).rejects.toThrow(/row-level security/);
      expect(
        await asPerson(a, "memberA", () =>
          getKoalaWebReading(db.prisma, {
            spaceId: a.spaceId,
            userId: a.people.memberA,
          }),
        ),
      ).toMatchObject({ readAllSites: true });
    });

    it("stays within its company and its full people", async () => {
      // The other company's switch is its own and still off.
      expect(await rpc(b, "owner").koalaWebReading.get()).toMatchObject({ readAllSites: false });
      // Someone of the other company reads nothing of this one.
      expect(
        await runAsTenant({ spaceId: a.spaceId, userId: b.people.owner }, () =>
          getKoalaWebReading(db.prisma, { spaceId: a.spaceId, userId: b.people.owner }),
        ),
      ).toMatchObject({ readAllSites: false });
      // A guest or a consultant reads it as off: their agents' reads keep asking.
      for (const person of ["guest", "consultant"] as const) {
        expect(
          await asPerson(a, person, () =>
            getKoalaWebReading(db.prisma, { spaceId: a.spaceId, userId: a.people[person] }),
          ),
          person,
        ).toMatchObject({ readAllSites: false });
      }
      const [row] = await runAsSystem(
        "test: chi ha acceso la lettura dei siti",
        () => db.prisma.$queryRaw<Array<{ updatedByUserId: string }>>`
          SELECT "updatedByUserId" FROM koala_web_reading_settings WHERE "spaceId" = ${a.spaceId}`,
      );
      expect(row?.updatedByUserId).toBe(a.people.owner);
    });
  },
);
