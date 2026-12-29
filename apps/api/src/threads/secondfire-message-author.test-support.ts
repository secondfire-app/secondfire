import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@secondfire/db";
import { onTestFinished } from "vitest";

export async function addMessageReader(system: PrismaClient, spaceId: string) {
  const { organizationId } = await system.space.findUniqueOrThrow({ where: { id: spaceId } });
  const userId = randomUUID();
  await system.user.create({
    data: {
      id: userId,
      name: "Reader",
      email: `${userId}@example.test`,
      members: {
        create: { id: randomUUID(), organizationId, role: "member", createdAt: new Date() },
      },
    },
  });
  onTestFinished(async () => {
    await system.user.delete({ where: { id: userId } });
  });
  return userId;
}
