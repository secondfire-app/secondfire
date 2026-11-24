import { randomUUID } from "node:crypto";
import {
  createDb,
  koalaMemoryAnswerEnabled,
  koalaMemoryAnswerMayManage,
  runAsSystem,
  runAsTenant,
  setKoalaMemoryAnswer,
} from "@rakazo/db";
import { seedKoalaCompanyAdmin } from "@rakazo/db/koala-access-fixtures-test-support";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Koala fork, memoria: the space switch «Risposta scritta in Chiedi alla memoria» (23/11/2026),
 * experimental. Off by default; only the owner and the company administrators change it, and
 * the database itself refuses everyone else. Invented companies and people; restricted login.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala memory: the switch of the written answer",
  () => {
    let db: ReturnType<typeof createDb>;
    let company: KoalaPracticeCompany;
    let other: KoalaPracticeCompany;
    const actor = (person: KoalaPracticePerson, from = company) => ({
      spaceId: from.spaceId,
      userId: from.people[person],
    });
    const mayManage = (person: KoalaPracticePerson, from = company) =>
      runAsTenant(actor(person, from), () =>
        koalaMemoryAnswerMayManage(db.prisma, actor(person, from)),
      );
    const set = (person: KoalaPracticePerson, enabled: boolean, from = company) =>
      runAsTenant(actor(person, from), () =>
        setKoalaMemoryAnswer(db.prisma, actor(person, from), enabled),
      );
    const row = () =>
      runAsSystem(
        "test: the switch's row",
        () =>
          db.prisma.$queryRaw<Array<{ enabled: boolean; updatedByUserId: string | null }>>`
          SELECT enabled, "updatedByUserId" FROM koala_memory_answer_settings
          WHERE "spaceId" = ${company.spaceId}`,
      );

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      const label = `risposta-${randomUUID().slice(0, 8)}`;
      company = await seedKoalaPracticeCompany(db.prisma, label);
      other = await seedKoalaPracticeCompany(db.prisma, `${label}-altra`);
      // memberA is a company administrator; memberB a plain member.
      await seedKoalaCompanyAdmin(db.prisma, {
        spaceId: company.spaceId,
        userId: company.people.memberA,
      });
    });

    afterAll(async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    });

    it("is off in a space nobody touched", async () => {
      expect(await koalaMemoryAnswerEnabled(db.prisma, company.spaceId)).toBe(false);
      expect(await row()).toEqual([]);
    });

    it("lets the owner and a company administrator change it, and keeps who did", async () => {
      expect(await mayManage("owner")).toBe(true);
      expect(await mayManage("memberA")).toBe(true);
      await set("owner", true);
      expect(await koalaMemoryAnswerEnabled(db.prisma, company.spaceId)).toBe(true);
      expect(await row()).toEqual([{ enabled: true, updatedByUserId: company.people.owner }]);
      await set("memberA", false);
      expect(await koalaMemoryAnswerEnabled(db.prisma, company.spaceId)).toBe(false);
      expect(await row()).toEqual([{ enabled: false, updatedByUserId: company.people.memberA }]);
      // The other space is its own.
      expect(await koalaMemoryAnswerEnabled(db.prisma, other.spaceId)).toBe(false);
    });

    it("refuses a member, a guest and a consultant", async () => {
      await set("owner", false);
      for (const person of ["memberB", "guest", "consultant"] as const) {
        expect(await mayManage(person), person).toBe(false);
        await expect(set(person, true), person).rejects.toThrow(/proprietario/);
      }
      expect(await koalaMemoryAnswerEnabled(db.prisma, company.spaceId)).toBe(false);
    });

    it("is refused by the database itself, whatever the app asks", async () => {
      await set("owner", false);
      for (const person of ["memberB", "guest", "consultant"] as const) {
        const scope = actor(person);
        // An update the policies hide changes no row; an insert they refuse is an error.
        const changed = await runAsTenant(
          scope,
          () =>
            db.prisma.$executeRaw`UPDATE koala_memory_answer_settings
              SET enabled = true, "updatedByUserId" = ${scope.userId}
              WHERE "spaceId" = ${company.spaceId}`,
        ).catch(() => 0);
        expect(changed, person).toBe(0);
      }
      // A person of another company, as owner of their own space, cannot write this one's row.
      const stranger = actor("owner", other);
      await expect(
        runAsTenant(
          stranger,
          () =>
            db.prisma.$executeRaw`INSERT INTO koala_memory_answer_settings
              ("spaceId", enabled, "updatedByUserId")
              VALUES (${company.spaceId}, true, ${stranger.userId})
              ON CONFLICT ("spaceId") DO UPDATE SET enabled = true`,
        ),
      ).rejects.toThrow();
      // Nobody can sign a change with another person's name.
      await expect(
        runAsTenant(
          actor("owner"),
          () =>
            db.prisma.$executeRaw`UPDATE koala_memory_answer_settings
              SET enabled = true, "updatedByUserId" = ${company.people.memberB}
              WHERE "spaceId" = ${company.spaceId}`,
        ),
      ).rejects.toThrow();
      expect(await koalaMemoryAnswerEnabled(db.prisma, company.spaceId)).toBe(false);
    });

    it("is read by the company's people, not by a guest or another company", async () => {
      await set("owner", true);
      const seen = (person: KoalaPracticePerson, from = company) =>
        runAsTenant(actor(person, from), async () => {
          const rows = await db.prisma.$queryRaw<Array<{ enabled: boolean }>>`
            SELECT enabled FROM koala_memory_answer_settings WHERE "spaceId" = ${company.spaceId}`;
          return rows.length;
        });
      expect(await seen("memberB")).toBe(1);
      expect(await seen("guest")).toBe(0);
      expect(await seen("owner", other)).toBe(0);
      await set("owner", false);
    });
  },
);
