import { randomUUID } from "node:crypto";
import { ORGANIZATION_MODEL_CONNECTION_PREFIX } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaResourcePermissions } from "./koala-resource-permissions.js";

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

/** A fictitious company connection paid by the office and granted to the named people and agent. */
export async function seedKoalaCompanyModel(
  prisma: PrismaClient,
  input: {
    spaceId: string;
    botId: string;
    people: string[];
    provider: string;
    modelId: string;
    material?: { id: string; ciphertext: string };
  },
) {
  return runAsSystem("test fixture: grant the named company model", () =>
    prisma.$transaction(async (tx) => {
      const office = await tx.space.findUniqueOrThrow({
        where: { id: input.spaceId },
        select: { organizationId: true },
      });
      const model = await tx.organizationModelConnection.create({
        data: {
          organizationId: office.organizationId,
          provider: input.provider,
          modelId: input.modelId,
          label: "Modello aziendale inventato",
          secretId: input.material?.id ?? "fittizio",
          ciphertext: input.material?.ciphertext ?? "fittizio",
        },
      });
      const [item] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT koala_model_resource(${model.id},${input.modelId}) AS id`;
      await tx.$executeRaw`INSERT INTO koala_level_resources VALUES (${input.spaceId},'model',${item!.id})`;
      await tx.$executeRaw`INSERT INTO koala_level_grants VALUES (${input.spaceId},'model',${item!.id},'agent',${input.botId})`;
      for (const person of new Set(input.people)) {
        await tx.$executeRaw`INSERT INTO koala_level_grants VALUES (${input.spaceId},'model',${item!.id},'person',${person})`;
      }
      return model.id;
    }),
  );
}

/** Grant the exact company model connected by a product test through the ordinary administrator service. */
export async function grantConnectedKoalaTestModel(
  prisma: PrismaClient,
  admin: { spaceId: string; userId: string },
  connection: { id: string; modelId?: string },
  botId: string,
  people = [admin.userId],
) {
  if (!connection.id.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX) || !connection.modelId)
    throw new Error("La prova richiede un modello aziendale nominato.");
  const cid = connection.id.slice(ORGANIZATION_MODEL_CONNECTION_PREFIX.length);
  const [named] = await prisma.$queryRaw<
    { resource: string }[]
  >`SELECT koala_model_resource(${cid},${connection.modelId}) AS resource`;
  const permissions = koalaResourcePermissions(prisma);
  const grant = { kind: "model" as const, resource: named!.resource, allow: true };
  for (const who of new Set(people))
    await permissions.change(admin, { ...grant, recipient: "person", who });
  await permissions.change(admin, { ...grant, recipient: "agent", who: botId });
}
