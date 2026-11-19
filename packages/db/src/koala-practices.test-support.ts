import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import {
  seedKoalaAgentGrant,
  seedKoalaCompanyMember,
} from "./koala-access-fixtures.test-support.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";

/** Invented people of one invented company, by the part they play in a practice test. */
export const KOALA_PRACTICE_PEOPLE = [
  "memberA",
  "memberB",
  "guest",
  "otherGuest",
  "consultant",
  "otherConsultant",
] as const;
export type KoalaPracticePerson = (typeof KOALA_PRACTICE_PEOPLE)[number] | "owner";

export type KoalaPracticeCompany = {
  spaceId: string;
  organizationId: string;
  botId: string;
  threadId: string;
  people: Record<KoalaPracticePerson, string>;
};

/**
 * One invented company: its owner (with an agent and its chat), two company people, two
 * guests and two consultants. Every agent is visible to every company person.
 */
export async function seedKoalaPracticeCompany(
  prisma: PrismaClient,
  label: string,
): Promise<KoalaPracticeCompany> {
  return runAsSystem("test fixture: invented practice company", async () => {
    const identity = await provisionMessagingIdentity(prisma, {
      provider: "email",
      address: `${label}-${randomUUID()}@example.test`,
    });
    const space = await prisma.space.findUniqueOrThrow({ where: { id: identity.spaceId } });
    const people = { owner: identity.userId } as Record<KoalaPracticePerson, string>;
    for (const person of KOALA_PRACTICE_PEOPLE) {
      const userId = randomUUID();
      await prisma.user.create({
        data: { id: userId, name: `${label} ${person}`, email: `${userId}@example.test` },
      });
      people[person] = userId;
      if (person.toLowerCase().includes("consultant")) {
        await prisma.$executeRaw`INSERT INTO koala_consultant_accounts ("userId") VALUES (${userId})`;
        await prisma.$executeRaw`INSERT INTO koala_consultant_assignments (id,"spaceId","consultantId","invitedByUserId")
          VALUES (${randomUUID()},${identity.spaceId},${userId},${identity.userId})`;
      } else {
        await seedKoalaCompanyMember(prisma, {
          spaceId: identity.spaceId,
          organizationId: space.organizationId,
          userId,
          role: person.toLowerCase().includes("guest") ? "guest" : "member",
        });
      }
    }
    await seedKoalaAgentGrant(prisma, { spaceId: identity.spaceId, botId: identity.botId });
    return {
      spaceId: identity.spaceId,
      organizationId: space.organizationId,
      botId: identity.botId,
      threadId: identity.threadId,
      people,
    };
  });
}

/** The actor shape API routes take, for an invented person of an invented company. */
export function koalaPracticeActor(company: KoalaPracticeCompany, person: KoalaPracticePerson) {
  const userId = company.people[person];
  return {
    userId,
    spaceId: company.spaceId,
    email: `${userId}@example.test`,
    isDeploymentOwner: false,
  };
}
