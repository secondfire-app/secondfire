import type { ComputerRef } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { planComputerStart } from "@secondfire/db";
import { toComputerRef } from "./screens/computer-support.js";

/**
 * A reference to a running computer that, if a call through it has to wake the machine, starts
 * it at its planned size. Kept out of the screen helpers, which the desktop app bundles without
 * the database.
 */
export async function wakeableComputerRef(
  prisma: Pick<PrismaClient, "computer" | "user">,
  computer: { id: string; homeKey: string; kind: string; providerRef: string | null },
): Promise<ComputerRef> {
  const { size, trial } = await planComputerStart(prisma, computer.id);
  return { ...toComputerRef(computer), startSize: size, ...(trial ? { trial: true } : {}) };
}
