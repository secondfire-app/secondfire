import type { Prisma } from "../database/client.js";

type Tx = Prisma.TransactionClient;

/** What was kept for these choices of a login for a bot. Whatever an older version of the login had is gone. */
export async function pilotSignIns(db: Pick<Tx, "$queryRaw" | "$executeRaw">, links: string[]) {
  await db.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b
    JOIN vault_credentials v ON v.id = b."credentialId"
    WHERE b.id = s.link_id AND s.link_id = ANY(${links}::text[]) AND v."updatedAt" AT TIME ZONE 'UTC' <> s.saved_at`;
  return db.$queryRaw<Array<{ link: string; ciphertext: string }>>`
    SELECT link_id AS link, ciphertext FROM pilot_sign_ins
    WHERE link_id = ANY(${links}::text[])`;
}

/** Nothing is kept once the bot lost the login, the login changed, or Pilot was turned off meanwhile. */
export async function keepPilotSignIn(
  db: Pick<Tx, "$executeRaw">,
  link: string,
  savedAt: Date,
  ciphertext: string,
) {
  await db.$executeRaw`
    INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, ciphertext)
    SELECT b.id, b."spaceId", b."botId", b."userId", v."updatedAt" AT TIME ZONE 'UTC', ${ciphertext}
    FROM vault_credential_bots b
    JOIN vault_credentials v ON v.id = b."credentialId" AND v."updatedAt" AT TIME ZONE 'UTC' = ${savedAt}
    JOIN secondfire_pilot_bots p ON p.space_id = b."spaceId" AND p.bot_id = b."botId"
    WHERE b.id = ${link}
    ON CONFLICT (link_id) DO UPDATE SET
      saved_at = EXCLUDED.saved_at, ciphertext = EXCLUDED.ciphertext,
      updated_at = clock_timestamp()`;
}

export async function forgetPilotSignIn(db: Pick<Tx, "$executeRaw">, link: string) {
  await db.$executeRaw`DELETE FROM pilot_sign_ins WHERE link_id = ${link}`;
}
