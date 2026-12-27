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

/** One person's sign-in on one site, for one bot. */
type Place = { spaceId: string; userId: string; botId: string; site: string };
type Bot = Omit<Place, "site">;

/**
 * Nothing is kept once the bot lost the login, the login changed, or Pilot was turned off meanwhile, nor when the
 * person took this site away after they had allowed the job.
 */
export async function keepPilotSignIn(
  db: Pick<Tx, "$executeRaw">,
  job: string,
  { link, savedAt, site }: { link: string; savedAt: Date; site: string },
  ciphertext: string,
) {
  await db.$executeRaw`
    INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, ciphertext)
    SELECT b.id, b."spaceId", b."botId", b."userId", v."updatedAt" AT TIME ZONE 'UTC', ${ciphertext}
    FROM vault_credential_bots b
    JOIN vault_credentials v ON v.id = b."credentialId" AND v."updatedAt" AT TIME ZONE 'UTC' = ${savedAt}
    JOIN secondfire_pilot_bots p ON p.space_id = b."spaceId" AND p.bot_id = b."botId"
    WHERE b.id = ${link}
      AND NOT EXISTS (SELECT 1 FROM pilot_person_sign_ins s JOIN pilot_history h ON h.id = ${job}
        WHERE s.space_id = b."spaceId" AND s.user_id = b."userId" AND s.bot_id = b."botId" AND s.site = ${site}
          AND s.left_at >= h.confirmed_at)
    ON CONFLICT (link_id) DO UPDATE SET
      saved_at = EXCLUDED.saved_at, ciphertext = EXCLUDED.ciphertext,
      updated_at = clock_timestamp()`;
}

export async function forgetPilotSignIn(db: Pick<Tx, "$executeRaw">, link: string) {
  await db.$executeRaw`DELETE FROM pilot_sign_ins WHERE link_id = ${link}`;
}

/** Where this person signed in by themselves in the browser of this bot's Pilot, and it was kept. */
export function pilotPersonSignIns(
  db: Pick<Tx, "$queryRaw">,
  { spaceId, userId, botId }: Bot,
): Promise<Array<{ site: string; ciphertext: string }>> {
  return db.$queryRaw`
    SELECT site, ciphertext FROM pilot_person_sign_ins
    WHERE space_id = ${spaceId} AND user_id = ${userId} AND bot_id = ${botId} AND ciphertext IS NOT NULL
    ORDER BY site`;
}

/** Only while Pilot is on as it was when the job was allowed, and the person did not take the site away since. */
export async function keepPilotPersonSignIn(
  db: Pick<Tx, "$executeRaw">,
  job: string,
  { spaceId, userId, botId, site }: Place,
  ciphertext: string,
) {
  await db.$executeRaw`
    INSERT INTO pilot_person_sign_ins AS s (space_id, user_id, bot_id, site, ciphertext)
    SELECT h.space_id, h.user_id, h.bot_id, ${site}, ${ciphertext}
    FROM pilot_history h
    JOIN secondfire_pilot_confirmations c ON c.effect_id = h.id
    JOIN secondfire_pilot_bots p ON p.space_id = h.space_id AND p.bot_id = h.bot_id
      AND p.activation = c.activation
    WHERE h.id = ${job} AND h.space_id = ${spaceId} AND h.user_id = ${userId} AND h.bot_id = ${botId}
    ON CONFLICT (space_id, user_id, bot_id, site) DO UPDATE SET
      ciphertext = EXCLUDED.ciphertext, updated_at = clock_timestamp()
    WHERE s.left_at IS NULL
      OR s.left_at < (SELECT confirmed_at FROM pilot_history WHERE id = ${job})`;
}

/** The site had nothing to keep, or more than is kept. */
export async function forgetPilotPersonSignIn(
  db: Pick<Tx, "$executeRaw">,
  { spaceId, userId, botId, site }: Place,
) {
  await db.$executeRaw`
    UPDATE pilot_person_sign_ins SET ciphertext = NULL, updated_at = clock_timestamp()
    WHERE space_id = ${spaceId} AND user_id = ${userId} AND bot_id = ${botId} AND site = ${site}`;
}

/** The sites whose sign-in is kept for this person and bot, however it got there. Never what is kept. */
export async function pilotSignedInSites(
  db: Pick<Tx, "$queryRaw">,
  { spaceId, userId, botId }: Bot,
): Promise<Array<{ site: string }>> {
  return db.$queryRaw`
    SELECT site FROM pilot_person_sign_ins
    WHERE space_id = ${spaceId} AND user_id = ${userId} AND bot_id = ${botId} AND ciphertext IS NOT NULL
    UNION
    SELECT v.origin FROM pilot_sign_ins s
    JOIN vault_credential_bots b ON b.id = s.link_id
    JOIN vault_credentials v ON v.id = b."credentialId" AND v."updatedAt" AT TIME ZONE 'UTC' = s.saved_at
    WHERE s.space_id = ${spaceId} AND s.user_id = ${userId} AND s.bot_id = ${botId} AND v.origin IS NOT NULL
    ORDER BY site`;
}

/** Takes away what is kept of one site. A job that is still going on does not bring it back. */
export async function leavePilotSite(
  tx: Pick<Tx, "$executeRaw">,
  { spaceId, userId, botId, site }: Place,
) {
  await tx.$executeRaw`
    INSERT INTO pilot_person_sign_ins (space_id, user_id, bot_id, site, left_at)
    SELECT space_id, ${userId}, bot_id, ${site}, clock_timestamp() FROM secondfire_pilot_bots
    WHERE space_id = ${spaceId} AND bot_id = ${botId}
    ON CONFLICT (space_id, user_id, bot_id, site) DO UPDATE SET
      ciphertext = NULL, left_at = EXCLUDED.left_at, updated_at = clock_timestamp()`;
  await tx.$executeRaw`
    DELETE FROM pilot_sign_ins s USING vault_credential_bots b
    JOIN vault_credentials v ON v.id = b."credentialId"
    WHERE b.id = s.link_id AND s.space_id = ${spaceId} AND s.user_id = ${userId} AND s.bot_id = ${botId}
      AND v.origin = ${site}`;
}
