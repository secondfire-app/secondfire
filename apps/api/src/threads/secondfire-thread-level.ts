import type { PrismaClient } from "@rakazo/db";
import { pilotThreadVoiceFields, unclassifiedThreadFields } from "@rakazo/koala-pilot/data-levels";
import { bestEffort } from "@rakazo/logging/best-effort";

/** The chat's data level for clients. A level that could not be read comes back Reserved. */
export async function threadLevelFields(prisma: PrismaClient, threadId: string) {
  const fields = await bestEffort(
    "classify thread for voice",
    pilotThreadVoiceFields(prisma, threadId),
  );
  return fields ?? unclassifiedThreadFields();
}
