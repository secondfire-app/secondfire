import type { AdapterContext, SecretStore } from "@rakazo/adapter-kit";
import type { PilotSignIn } from "@rakazo/contracts";
import { BotSecretAuth, PILOT_SIGN_INS_MAX, PilotCookiesSchema } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { forgetPilotSignIn, keepPilotSignIn, pilotSignIns } from "@rakazo/db";
import { openVaultValue, sealVaultValue } from "../../../secrets/vault/vault-values.js";
import { chosenHere } from "./login.js";

/*
 * A browser of a job starts empty. So that it need not sign in again each time, the cookies a site gave after
 * the saved login are kept sealed beside that login, for one bot and one person. They go from here to the
 * computer of a job and back, and nowhere else: whatever fails here fails without a word about them.
 */
type Source = {
  deps: { prisma: PrismaClient; secretStore: SecretStore };
  run: { userId: string; spaceId: string; botId: string };
  context: AdapterContext;
};
type PilotLinks = Array<{ link: string; site: string; savedAt: Date }>;

/** The logins whose sign-in is kept: only where the bot has one for a site, or nobody knows whose it would be. */
export async function pilotLinks({
  deps: { prisma, secretStore },
  run,
}: Source): Promise<PilotLinks> {
  // Another store would keep a copy that nothing takes away again.
  if (secretStore.describe().id !== "app-encrypted") return [];
  const { userId, spaceId, botId } = run;
  const rows = await prisma.vaultCredential.findMany({
    where: await chosenHere({ deps: { prisma }, run }),
    orderBy: { createdAt: "desc" },
    select: {
      origin: true,
      auth: true,
      updatedAt: true,
      bots: { where: { userId, spaceId, botId }, select: { id: true } },
    },
  });
  const links = rows.flatMap(({ origin, auth, updatedAt, bots: [chosen] }) =>
    origin && chosen && BotSecretAuth.safeParse(auth).data?.type === "login"
      ? [{ link: chosen.id, site: origin, savedAt: updatedAt }]
      : [],
  );
  return links
    .filter(({ site }) => links.filter((other) => other.site === site).length === 1)
    .slice(0, PILOT_SIGN_INS_MAX);
}

const sealed = ({ run }: Source, link: string) => ({
  id: `sign-in:${link}`,
  userId: run.userId,
  spaceId: run.spaceId,
});

/** What a new browser gets. One that cannot be read is one that is not there: Pilot signs in again. */
export async function readPilotSignIns(source: Source): Promise<PilotSignIn[]> {
  const { prisma, secretStore } = source.deps;
  const links = await pilotLinks(source);
  if (!links.length) return [];
  const rows = await pilotSignIns(
    prisma,
    links.map(({ link }) => link),
  );
  const found = await Promise.all(
    rows.map(async ({ link, ciphertext }) => {
      try {
        const row = { ...sealed(source, link), ciphertext };
        const text = await openVaultValue(prisma, secretStore, row, source.context.signal);
        const cookies = PilotCookiesSchema.parse(JSON.parse(text));
        return { site: links.find((one) => one.link === link)!.site, cookies };
      } catch {
        return undefined;
      }
    }),
  );
  return found.filter((one) => one !== undefined);
}

/** At a sure end of a job. A site that has nothing, or more than is kept, starts anew the next time. */
export async function keepPilotSignIns(source: Source, links: PilotLinks, kept: PilotSignIn[]) {
  const { prisma, secretStore } = source.deps;
  for (const { link, site, savedAt } of links) {
    const cookies = kept.find((one) => one.site === site)?.cookies ?? [];
    try {
      if (!cookies.length) await forgetPilotSignIn(prisma, link);
      else {
        const text = JSON.stringify(cookies);
        const row = sealed(source, link);
        const value = await sealVaultValue(prisma, secretStore, row, text, source.context);
        await keepPilotSignIn(prisma, link, savedAt, value);
      }
    } catch {
      // The next job signs in again. The end of this one does not change for it.
    }
  }
}
