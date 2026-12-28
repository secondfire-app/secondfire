import type { AdapterContext, SecretStore } from "@secondfire/adapter-kit";
import type { PilotSignIn } from "@secondfire/contracts";
import { PilotCookiesSchema } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  claimPilotPersonSignIn,
  claimPilotSignIn,
  forgetPilotSignIn,
  handPilotPersonSignIn,
  handPilotSignIn,
  keepPilotPersonSignIn,
  keepPilotSignIn,
  pilotLoginTried,
  pilotSignInsOf,
  pilotUsedLogin,
  returnPilotSignIn,
  settlePilotSignIn,
  takePilotPersonSignIn,
  takePilotSignIn,
} from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import {
  isUnreadableVaultValue,
  openVaultValue,
  sealVaultValue,
} from "../../../secrets/vault/vault-values.js";
import type { RunContext } from "../../assembly/run-context.js";
import { siteLogin } from "./login.js";

/*
 * A browser of a job starts empty. So that nobody need sign in again each time, the cookies a site gave are kept
 * sealed, for one bot and one person: beside a saved login that has a yes for good, or for the site where the person
 * got in by themselves. They go from here to the computer of a job and back, and nowhere else: whatever fails here
 * fails without a word about them, and somebody signs in again.
 */
type Source = {
  deps: { prisma: PrismaClient; secretStore: SecretStore };
  run: Parameters<typeof takePilotSignIn>[1];
  job: string;
  context: AdapterContext;
};
type Login = Parameters<typeof takePilotSignIn>[3];
type Held = Awaited<ReturnType<typeof pilotSignInsOf>>;
type Job = { ctx: RunContext; id: string };
/** Undefined when nothing was given. */
type Hands = <T>(give: () => Promise<T>) => Promise<{ given: T } | undefined>;

/** Another store would keep a copy that nothing takes away again. */
const keeps = ({ deps }: Source) => deps.secretStore.describe().id === "app-encrypted";
/** The person's own is of one bot, so that what is kept for one never opens for another. */
const sealed = ({ run }: Source, { link, site }: { link?: string; site: string }) => ({
  id: `sign-in:${link ?? `${run.botId} ${site}`}`,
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

/** The person gave the browser back after they signed in there by themselves, if they did. */
export async function claimPersonSignIn(source: Source, site: string) {
  if (!keeps(source)) return;
  const { run, job } = source;
  await source.deps.prisma.$transaction((tx) => claimPilotPersonSignIn(tx, run, job, site));
}

/**
 * What the browser of this job gets for one site the person said yes to. `grant`: the yes for good
 * it hangs on, when it is of a saved login. `hands` looks again right before it is handed over: a no, a Stop or a change may have
 * come while it was opened, and then it gives nothing. One that comes later ends the job.
 */
export async function takeSignIn(
  source: Source,
  site: string,
  login?: Omit<Login, "site">,
): Promise<{ signIn: PilotSignIn; grant?: string; hands: Hands } | undefined> {
  if (!keeps(source)) return;
  const { run, job, context } = source;
  const { prisma, secretStore } = source.deps;
  const row = await prisma.$transaction(
    async (tx): Promise<{ ciphertext: string; link?: string; grant?: string } | undefined> =>
      (await takePilotPersonSignIn(tx, run, job, site)) ??
      (login && (await takePilotSignIn(tx, run, job, { ...login, site }))),
  );
  if (!row) return;
  const value = { ...sealed(source, { ...row, site }), ciphertext: row.ciphertext };
  let text: string | undefined;
  try {
    text = await openVaultValue(prisma, secretStore, value, context.signal);
    // What another version wrote in a way this one does not know goes too, and so does what is empty.
    const cookies = PilotCookiesSchema.safeParse(JSON.parse(text)).data;
    const allowed = () =>
      prisma.$transaction((tx) =>
        row.grant && login
          ? handPilotSignIn(tx, run, job, { ...login, site }, row.grant)
          : handPilotPersonSignIn(tx, run, job, site),
      );
    const hands: Hands = async (give) => {
      try {
        if (!(await allowed())) return;
      } catch {
        lost("read");
        return;
      }
      return { given: await give() };
    };
    if (cookies?.length)
      return { signIn: { site, cookies }, ...(row.grant && { grant: row.grant }), hands };
  } catch (error) {
    // A key that cannot be asked just now may open it the next time. One that is gone never does.
    if (text === undefined && !isUnreadableVaultValue(error)) {
      lost("read");
      await returnPilotSignIn(prisma, job, site);
      return;
    }
  }
  await forgetPilotSignIn(prisma, job, site);
}

/** How the site knows its person, or the saved login with a yes for good, from a job before. They said yes to the site. */
export async function knownThere(
  { ctx, id: job }: { ctx: RunContext; id: string },
  site: string,
  signal: AbortSignal,
) {
  try {
    const login = await siteLogin(ctx, site);
    const run = { ...ctx.run, id: ctx.runId };
    const known = await takeSignIn({ ...ctx, run, job }, site, login);
    if (!known) return;
    const { signIn, hands, grant } = known;
    if (!grant || !login) return { signIn, hands };
    const { credentialId, savedAt } = login;
    const used = { site, credentialId, savedAt, grant, back: true } as const;
    return { signIn, hands, login: used };
  } catch {
    // The job signs in again.
    signal.throwIfAborted();
  }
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
  for (const one of held) {
    const cookies = kept.find(({ site }) => site === one.site)?.cookies ?? [];
    try {
      if (!cookies.length) await forgetPilotSignIn(prisma, job, one.site);
      else {
        const text = JSON.stringify(cookies);
        const seal = sealed(source, one);
        const value = await sealVaultValue(prisma, secretStore, seal, text, context);
        await prisma.$transaction((tx) =>
          one.link
            ? keepPilotSignIn(tx, run, job, one, value)
            : keepPilotPersonSignIn(tx, run, job, one.site, value),
        );
      }
    } catch {
      lost("kept");
    }
  }
}

/** Whether a saved login went to this site already, also one that was refused there. */
export async function loginTried({ ctx, id }: Job, site: string) {
  const { prisma } = ctx.deps;
  if (await pilotLoginTried(prisma, ctx.runId, site)) return true;
  const used = await pilotUsedLogin(prisma, ctx.runId, id, site);
  return used !== undefined && !used.back;
}

/**
 * The site asks for a password: `settlePilotSignIn` says what that takes away. The login that this job had used there,
 * if any. In this job none goes by itself any more, also where the yes for good stays.
 */
export async function asksAgain({ ctx, id }: Job, site: string) {
  const { prisma } = ctx.deps;
  const used = await pilotUsedLogin(prisma, ctx.runId, id, site);
  await settlePilotSignIn(prisma, { ...ctx.run, id: ctx.runId }, id, site, used);
  return used;
}
