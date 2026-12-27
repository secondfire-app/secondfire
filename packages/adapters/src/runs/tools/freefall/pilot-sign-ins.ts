import type { AdapterContext, SecretStore } from "@rakazo/adapter-kit";
import type { PilotSignIn } from "@rakazo/contracts";
import { PilotCookiesSchema } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  claimPilotSignIn,
  forgetPilotSignIn,
  handPilotSignIn,
  keepPilotSignIn,
  pilotSignInsOf,
  takePilotSignIn,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import {
  isUnreadableVaultValue,
  openVaultValue,
  sealVaultValue,
} from "../../../secrets/vault/vault-values.js";

/*
 * A browser of a job starts empty. So that it need not sign in again each time, the cookies a site gave after a
 * saved login that has a yes for good are kept sealed beside that login, for one bot and one person. They go from
 * here to the computer of a job and back, and nowhere else: whatever fails here fails without a word about them,
 * and the next job signs in again.
 */
type Source = {
  deps: { prisma: PrismaClient; secretStore: SecretStore };
  run: Parameters<typeof takePilotSignIn>[1];
  job: string;
  context: AdapterContext;
};
type Login = Parameters<typeof takePilotSignIn>[3];
type Held = Awaited<ReturnType<typeof pilotSignInsOf>>;

/** Another store would keep a copy that nothing takes away again. */
const keeps = ({ deps }: Source) => deps.secretStore.describe().id === "app-encrypted";
const sealed = ({ run }: Source, link: string) => ({
  id: `sign-in:${link}`,
  userId: run.userId,
  spaceId: run.spaceId,
});
/** Only what failed, never with what: an error of a store may quote what it was given. */
const lost = (what: string) => getLogger().warn(`pilot.sign_in_not_${what}`);

/** The job signed in with this login: what the site knows of it may be kept, if the person said yes for good. */
export async function claimSignIn(source: Source, login: Login) {
  if (!keeps(source)) return;
  const { run, job } = source;
  await source.deps.prisma.$transaction((tx) => claimPilotSignIn(tx, run, job, login));
}

/**
 * What the browser of this job gets for one site the person said yes to, and since when they allow it for good.
 * `hands` is asked right before it is handed over: a no, a Stop or a change may have come while it was opened. One that
 * comes after it ends the job, so it is asked for nothing else.
 */
export async function takeSignIn(
  source: Source,
  login: Login,
): Promise<{ signIn: PilotSignIn; given: Date; hands: () => Promise<boolean> } | undefined> {
  if (!keeps(source)) return;
  const { run, job, context } = source;
  const { prisma, secretStore } = source.deps;
  const { site } = login;
  const row = await prisma.$transaction((tx) => takePilotSignIn(tx, run, job, login));
  if (!row) return;
  const { link, ciphertext, since: given, grant } = row;
  const value = { ...sealed(source, link), ciphertext };
  let text = "";
  try {
    text = await openVaultValue(prisma, secretStore, value, context.signal);
    // What another version wrote in a way this one does not know goes too.
    const cookies = PilotCookiesSchema.safeParse(JSON.parse(text)).data;
    const hands = async () => {
      try {
        return await prisma.$transaction((tx) => handPilotSignIn(tx, run, job, login, grant));
      } catch {
        lost("read");
        return false;
      }
    };
    if (cookies) return { signIn: { site, cookies }, given, hands };
  } catch (error) {
    // A key that cannot be asked just now may open it the next time. One that is gone never does.
    if (!text && !isUnreadableVaultValue(error)) {
      lost("read");
      return;
    }
  }
  await forgetPilotSignIn(prisma, job, site);
}

/** The sign-ins this job may keep at its end. */
export async function heldSignIns(source: Source): Promise<Held> {
  return keeps(source) ? pilotSignInsOf(source.deps.prisma, source.job) : [];
}

/** At a sure end of a job. A site that has nothing, or more than is kept, starts anew the next time. */
export async function keepSignIns(source: Source, held: Held, kept: PilotSignIn[]) {
  if (!keeps(source)) return;
  const { run, job, context } = source;
  const { prisma, secretStore } = source.deps;
  for (const { link, ...login } of held) {
    const cookies = kept.find(({ site }) => site === login.site)?.cookies ?? [];
    try {
      if (!cookies.length) await forgetPilotSignIn(prisma, job, login.site);
      else {
        const text = JSON.stringify(cookies);
        const value = await sealVaultValue(
          prisma,
          secretStore,
          sealed(source, link),
          text,
          context,
        );
        await prisma.$transaction((tx) => keepPilotSignIn(tx, run, job, login, value));
      }
    } catch {
      lost("kept");
    }
  }
}
