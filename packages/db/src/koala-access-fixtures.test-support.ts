import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

type Db = Pick<PrismaClient, "member" | "spaceMember" | "$executeRaw">;
type CompanyRole = "owner" | "member" | "guest";

/** Explicit company membership for original PostgreSQL fixtures written before agent access.
 * Fixtures state who belongs to the company; the barrier itself is never relaxed here.
 */
export async function seedKoalaCompanyMember(
  prisma: Db,
  input: { spaceId: string; userId: string; organizationId?: string; role: CompanyRole },
): Promise<void> {
  const organizationId = input.organizationId ?? input.spaceId;
  const { role } = input;
  const createdAt = new Date();
  await runAsSystem("test fixture: company membership", async () => {
    await prisma.member.upsert({
      where: { organizationId_userId: { organizationId, userId: input.userId } },
      create: { id: randomUUID(), organizationId, userId: input.userId, role, createdAt },
      update: {},
    });
    await prisma.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
      create: {
        id: randomUUID(),
        spaceId: input.spaceId,
        organizationId,
        userId: input.userId,
        role,
        createdAt,
      },
      update: {},
    });
  });
}

/** The grant an owner or administrator would give: full access for one person, or for everyone. */
export async function seedKoalaAgentGrant(
  prisma: Db,
  input: { spaceId: string; botId: string; userId?: string },
): Promise<void> {
  const recipient = input.userId ? "user" : "everyone";
  await runAsSystem(
    "test fixture: agent access grant",
    () =>
      prisma.$executeRaw`
      INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level)
      VALUES (${randomUUID()},${input.spaceId},${input.botId},${recipient},${input.userId ?? null},'full')`,
  );
}

/** Company administrator: may create and manage agents without owning the space. */
export async function seedKoalaCompanyAdmin(
  prisma: Db,
  input: { spaceId: string; userId: string },
): Promise<void> {
  await runAsSystem(
    "test fixture: company administrator",
    () =>
      prisma.$executeRaw`
      INSERT INTO koala_company_admins ("spaceId","userId") VALUES (${input.spaceId},${input.userId})
      ON CONFLICT DO NOTHING`,
  );
}
