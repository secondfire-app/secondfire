import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@secondfire/db";
import { recordAuditEvent, tryRecordAuditEvent } from "@secondfire/db";
import type { PilotActor } from "./data-levels.js";
import { PilotPermissionError } from "./data-levels.js";

type ProgramAccess = "read" | "work";
const keyPattern = /^koala_[0-9a-f]{64}$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export async function createProgramKey(
  prisma: PrismaClient,
  actor: PilotActor,
  input: { botId: string; access: ProgramAccess; expiresAt: Date | null },
) {
  const [permission] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT (secondfire_pilot_role() = 'owner' OR (secondfire_pilot_role() IN ('admin', 'member')
      AND EXISTS (SELECT 1 FROM secondfire_key_settings
        WHERE space_id = ${actor.spaceId} AND members_can_create)))
      AND EXISTS (SELECT 1 FROM bots WHERE id = ${input.botId} AND "archivedAt" IS NULL) AS allowed
  `;
  if (!permission?.allowed)
    throw new PilotPermissionError("FORBIDDEN", "La creazione della chiave non è autorizzata.");
  if (input.expiresAt && input.expiresAt <= new Date())
    throw new PilotPermissionError("CONFLICT", "Scegli una scadenza futura.");

  const id = randomUUID();
  const key = `koala_${randomBytes(32).toString("hex")}`;
  await prisma.$executeRaw`
    INSERT INTO secondfire_program_keys (id, space_id, user_id, bot_id, digest, access, expires_at)
    VALUES (${id}::uuid, ${actor.spaceId}, ${actor.userId}, ${input.botId},
      ${digest(key)}, ${input.access}, ${input.expiresAt})
  `;
  await recordAuditEvent({
    action: "secondfire.program_access.created",
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: { type: "bot", id: input.botId },
    metadata: { keyId: id, access: input.access, expires: input.expiresAt !== null },
  });
  return { id, key };
}

export async function useProgramKey(prisma: PrismaClient, token: string, operation: ProgramAccess) {
  if (!keyPattern.test(token)) return null;
  const [grant] = await prisma.$queryRaw<
    {
      id: string;
      space_id: string;
      user_id: string;
      bot_id: string;
      email: string;
      access: ProgramAccess;
    }[]
  >`SELECT * FROM secondfire_consult_program_key(${digest(token)})`;
  if (!grant) return null;
  const allowed = operation === "read" || grant.access === "work";
  const recorded = await tryRecordAuditEvent({
    action: "secondfire.program_access.used",
    actor: { type: "user", id: grant.user_id },
    spaceId: grant.space_id,
    target: { type: "bot", id: grant.bot_id },
    metadata: { operation },
    outcome: allowed ? "success" : "denied",
  });
  if (!recorded) throw new PilotPermissionError("CONFLICT", "Il Registro non è disponibile.");
  if (!allowed) throw new PilotPermissionError("FORBIDDEN", "La chiave permette solo la lettura.");
  return {
    actor: {
      userId: grant.user_id,
      spaceId: grant.space_id,
      email: grant.email,
      isDeploymentOwner: false,
    },
    botId: grant.bot_id,
  };
}
export const programWorkNoncePrefix = "koala-program:";
export const programWorkNonce = () => `${programWorkNoncePrefix}${randomUUID()}`;
