import type { AdapterContext, SecretStore } from "@rakazo/adapter-kit";
import type { PilotSignIn } from "@rakazo/contracts";
import { BotSecretAuth, PILOT_SIGN_INS_MAX, PilotCookiesSchema } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  forgetPilotPersonSignIn,
  forgetPilotSignIn,
  keepPilotPersonSignIn,
  keepPilotSignIn,
  pilotPersonSignIns,
  pilotSignIns,
  pilotTurnGiven,
} from "@rakazo/db";
import { openVaultValue, sealVaultValue } from "../../../secrets/vault/vault-values.js";
import { chosenHere } from "./login.js";

/*
 * A browser of a job starts empty. So that nobody need sign in again each time, the cookies a site gave are kept sealed,
 * for one bot and one person: beside the saved login that got in, or for the site where the person got in by
 * themselves. They go from here to the computer of a job and back, and nowhere else: whatever fails here fails without a
 * word about them.
 */
type Source = {
  deps: { prisma: PrismaClient; secretStore: SecretStore };
  run: { id?: string; userId: string; spaceId: string; botId: string };
  context: AdapterContext;
};
type PilotLink = { link: string; site: string; savedAt: Date };
/** Where the sign-in of a site goes at the end of a job. */
type PilotKeep = PilotLink | { person: true; site: string; link?: string };

// Another store would keep a copy that nothing takes away again.
const sealsHere = ({ deps }: Source) => deps.secretStore.describe().id === "app-encrypted";

/** The logins whose sign-in is kept: only where the bot has one for a site, or nobody knows whose it would be. */
async function pilotLinks({ deps: { prisma }, run }: Source): Promise<PilotLink[]> {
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
  return links.filter(({ site }) => links.filter((other) => other.site === site).length === 1);
}

/** What the end of this job keeps, and where. A site where the person got in by themselves stays theirs. */
export async function pilotKeeps(source: Source & { run: { id: string } }, job: string) {
  if (!sealsHere(source)) return [];
  const { prisma } = source.deps;
  const [links, theirs, given] = await Promise.all([
    pilotLinks(source),
    pilotPersonSignIns(prisma, source.run),
    pilotTurnGiven(prisma, source.run.id, job),
  ]);
  const sites = new Set([...(given ? [given] : []), ...theirs.map(({ site }) => site)]);
  return [
    ...[...sites].map((site): PilotKeep => {
      const link = links.find((one) => one.site === site)?.link;
      return { person: true, site, ...(link && { link }) };
    }),
    ...links.filter(({ site }) => !sites.has(site)),
  ].slice(0, PILOT_SIGN_INS_MAX);
}

const sealed = ({ run }: Source, name: string) => ({
  id: `sign-in:${name}`,
  userId: run.userId,
  spaceId: run.spaceId,
});
/** Of one bot, so that what is kept for one never opens for another. */
const personal = (source: Source, site: string) => sealed(source, `${source.run.botId} ${site}`);

/**
 * What a new browser gets. One that cannot be read is one that is not there: somebody signs in again. `only`: nothing
 * of any other site.
 */
export async function readPilotSignIns(source: Source, only?: string): Promise<PilotSignIn[]> {
  if (!sealsHere(source)) return [];
  const { prisma, secretStore } = source.deps;
  const wanted = ({ site }: { site: string }) => !only || site === only;
  const theirs = (await pilotPersonSignIns(prisma, source.run)).filter(wanted);
  const links = (await pilotLinks(source)).filter(
    (link) => wanted(link) && !theirs.some(({ site }) => site === link.site),
  );
  const rows = links.length
    ? await pilotSignIns(
        prisma,
        links.map(({ link }) => link),
      )
    : [];
  const open = async (
    site: string,
    row: ReturnType<typeof sealed>,
    ciphertext: string,
  ): Promise<PilotSignIn | undefined> => {
    try {
      const { signal } = source.context;
      const text = await openVaultValue(prisma, secretStore, { ...row, ciphertext }, signal);
      return { site, cookies: PilotCookiesSchema.parse(JSON.parse(text)) };
    } catch {
      return undefined;
    }
  };
  const found = await Promise.all([
    ...theirs.map(({ site, ciphertext }) => open(site, personal(source, site), ciphertext)),
    ...rows.map(({ link, ciphertext }) =>
      open(links.find((one) => one.link === link)!.site, sealed(source, link), ciphertext),
    ),
  ]);
  return found.filter((one) => one !== undefined).slice(0, PILOT_SIGN_INS_MAX);
}

/** At a sure end of a job. A site that has nothing, or more than is kept, starts anew the next time. */
export async function keepPilotSignIns(
  source: Source,
  job: string,
  keeps: PilotKeep[],
  kept: PilotSignIn[],
) {
  const { prisma, secretStore } = source.deps;
  const seal = (row: ReturnType<typeof sealed>, cookies: PilotSignIn["cookies"]) =>
    sealVaultValue(prisma, secretStore, row, JSON.stringify(cookies), source.context);
  for (const keep of keeps) {
    const { site } = keep;
    const cookies = kept.find((one) => one.site === site)?.cookies ?? [];
    const place = { ...source.run, site };
    try {
      if ("person" in keep) {
        // One site has one sign-in, and this is the newer one.
        if (keep.link) await forgetPilotSignIn(prisma, keep.link);
        if (!cookies.length) await forgetPilotPersonSignIn(prisma, place);
        else
          await keepPilotPersonSignIn(
            prisma,
            job,
            place,
            await seal(personal(source, site), cookies),
          );
      } else if (!cookies.length) await forgetPilotSignIn(prisma, keep.link);
      else await keepPilotSignIn(prisma, job, keep, await seal(sealed(source, keep.link), cookies));
    } catch {
      // Somebody signs in again at the next job. The end of this one does not change for it.
    }
  }
}
