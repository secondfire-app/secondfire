import type { ComputerRef } from "@rakazo/adapter-kit";
import { pilotRef, wakeableComputerRef } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { isFreefallEnabled } from "@rakazo/core";
import type { PilotScreenScope, ScreenCapabilityScope } from "@rakazo/core/node/screen-capability";
import { addScreenProxyCapability } from "@rakazo/core/node/screen-capability";
import type { PrismaClient } from "@rakazo/db";
import {
  IsolationError,
  PrivateChatComputerOffError,
  pilotBrowserOn,
  runAsSystem,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";
import { computerScreenContext, getComputerBot, withViewOnly } from "./computer-control.js";

type Watched = Parameters<typeof wakeableComputerRef>[1] & {
  id: string;
  screenGeneration: number;
  controlLeaseId: string | null;
};
/** Who asks, and the sign-in they ask with. */
type Viewer = { actor: Actor; sessionId?: string; browserSessionCookie?: string };
type Place = Pick<ScreenCapabilityScope, "botId" | "computerId">;

type Found = Awaited<ReturnType<typeof pilotBrowserOn>>;
/** What `computerScreenContext` needs, when it was read here. */
type Read = { lease?: Found["lease"] };

const browserOn = async (
  prisma: PrismaClient,
  { botId, computerId }: Place,
  userId: string,
): Promise<Omit<Found, "lease"> & Read> =>
  isFreefallEnabled() ? pilotBrowserOn(prisma, { botId, computerId, userId }) : { on: false };

/**
 * A sign-in as it is now. It is another one once its person signed out, or left it for another account
 * of the same browser: the sign-in stays then, but is written as just changed.
 */
async function signInNow(prisma: PrismaClient, id: string | undefined, userId: string) {
  const session =
    id &&
    (await prisma.session.findFirst({
      where: { id, userId, expiresAt: { gt: new Date() } },
      select: { updatedAt: true },
    }));
  return session ? `${id} ${session.updatedAt.getTime()}` : undefined;
}

/**
 * While a job of Pilot is on, the person whose job it is watches Pilot's browser where they always watch the
 * bot's screen. Without `link` there is none: then it is the bot's screen, as ever, and `scope` goes with
 * its link. Nobody else sees Pilot's. This takes the place of the read before a look at the bot's screen.
 */
export async function pilotScreenLink(
  { prisma, sandbox, env }: Pick<RouterDeps, "prisma" | "sandbox" | "env">,
  { actor, sessionId, browserSessionCookie }: Viewer,
  bot: { id: string; screenGeneration: number },
  computer: Watched,
): Promise<{ link?: { url: string | null }; scope?: PilotScreenScope } & Read> {
  const place = { botId: bot.id, computerId: computer.id };
  const { on, browser, lease } = await browserOn(prisma, place, actor.userId);
  const scope = on ? { viewer: actor.userId } : undefined;
  if (!browser) return { scope, lease };
  const signIn = await signInNow(prisma, sessionId, actor.userId);
  const session = signIn
    ? await sandbox
        .connectScreen(
          pilotRef(await wakeableComputerRef(prisma, computer), browser),
          { view: "stream", interactive: false },
          await computerScreenContext(prisma, actor, computer.id, bot.id, "screen", lease),
        )
        .catch((error: unknown) => {
          getLogger().warn("computer.pilot_screen_failed", { error });
        })
    : undefined;
  if (session?.url)
    return {
      link: {
        url: addScreenProxyCapability(
          withViewOnly(session.url, true),
          env.screenProxySecret,
          env.webOrigin,
          {
            ...place,
            botGeneration: bot.screenGeneration,
            computerGeneration: computer.screenGeneration,
            controlLeaseId: computer.controlLeaseId,
            pilot: {
              viewer: actor.userId,
              browser: browser.id,
              session: signIn,
              ...(browserSessionCookie && { cookie: true }),
            },
          },
          undefined,
          session.headers,
          session.tunnel,
        ),
      },
    };
  // That it does not answer says nothing of the bot's computer. Unless the job is over, nobody is shown another screen.
  const now = await browserOn(prisma, place, actor.userId);
  return now.browser ? { link: { url: null } } : { scope, lease: now.lease };
}

/**
 * The computer to take a still picture of, for this person. `holds`: whether the picture may still be
 * handed over once it is there, since taking it can last.
 */
export async function pilotPictured(
  prisma: PrismaClient,
  { actor, sessionId }: Viewer,
  { id: botId }: { id: string },
  { id: computerId }: { id: string },
  ref: ComputerRef,
) {
  const place = { botId, computerId };
  const { browser, lease } = await browserOn(prisma, place, actor.userId);
  if (!browser) return { ref, lease, holds: async () => true };
  const session = await signInNow(prisma, sessionId, actor.userId);
  const pilot = { viewer: actor.userId, browser: browser.id, session };
  return {
    ref: pilotRef(ref, browser),
    lease,
    holds: () => pilotLinkHolds(prisma, { ...place, pilot }),
  };
}

/** The same right to the bot that the link was given on, with the same computer. */
const stillTheirs = (
  prisma: PrismaClient,
  { botId, computerId }: Place,
  spaceId: string,
  userId: string,
) =>
  getComputerBot({ prisma }, { spaceId, userId } as Actor, botId).then(
    ({ computer }) => computer?.id === computerId,
    (error: unknown) => {
      if (error instanceof IsolationError || error instanceof PrivateChatComputerOffError)
        return false;
      throw error;
    },
  );

/**
 * Whether a link to watch still leads where its person should look now, and is still theirs. Asked again every
 * second. `visitor`: the sign-in of the browser that opens the page of the screen.
 */
export async function pilotLinkHolds(
  prisma: PrismaClient,
  { pilot, ...place }: Place & Pick<ScreenCapabilityScope, "pilot">,
  visitor?: () => Promise<string | undefined>,
) {
  if (!pilot) return true;
  return runAsSystem("check whose screen link this is", async () => {
    const { viewer, session } = pilot;
    const { spaceId, browser } = await browserOn(prisma, place, viewer);
    if (browser?.id !== pilot.browser) return false;
    if (!browser) return true;
    if (!session || !spaceId) return false;
    const [id] = session.split(" ");
    return (
      (await signInNow(prisma, id, viewer)) === session &&
      (await stillTheirs(prisma, place, spaceId, viewer)) &&
      (!visitor || (await visitor()) === id)
    );
  });
}
