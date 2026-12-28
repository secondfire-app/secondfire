import { createHash, randomBytes } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { ComputerRef } from "@secondfire/adapter-kit";
import { pilotRef, wakeableComputerRef } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { isFreefallEnabled } from "@secondfire/core";
import type { ScreenCapabilityScope } from "@secondfire/core/node/screen-capability";
import {
  addScreenProxyCapability,
  SCREEN_PROXY_TTL_MS,
} from "@secondfire/core/node/screen-capability";
import type {
  PilotScreenAnswer,
  PilotScreenScope,
  PilotScreenUse,
} from "@secondfire/core/node/secondfire-pilot-screen";
import {
  isScreenPage,
  SCREEN_DEVICE_COOKIE,
  SCREEN_TICKET_PARAM,
} from "@secondfire/core/node/secondfire-pilot-screen";
import type { PrismaClient } from "@secondfire/db";
import {
  IsolationError,
  notePilotPerson,
  PrivateChatComputerOffError,
  pilotBrowserOn,
  runAsSystem,
} from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import type { RouterDeps } from "../router.js";
import { computerScreenContext, getComputerBot, withViewOnly } from "./computer-control.js";

/** How long a link waits for the phone it was given to. Then the app asks for another. */
const LINK_WAITS_MS = 2 * 60_000;
/** A page connects as soon as it is there. */
const TICKET_WAITS_MS = 60_000;

type Watched = Parameters<typeof wakeableComputerRef>[1] & {
  id: string;
  screenGeneration: number;
  controlLeaseId: string | null;
};
/** Who asks, and the sign-in they ask with. */
type Viewer = { actor: Actor; sessionId?: string; browserSessionCookie?: string };
type Place = Pick<ScreenCapabilityScope, "botId" | "computerId">;

type Found = Awaited<ReturnType<typeof pilotBrowserOn>>;

/** How somebody looks at a screen: only watching, with a picture or a recording as well, or with their hands on it. */
type Look = "watch" | "hands";
/**
 * The one rule of which screen a person may have. It is asked again for every way to see one: a link, a link that is
 * open already, a picture, once more when it is there, and a recording. Pilot's browser is watched while Pilot works in it.
 * One that a person signs in with is only in their own hands, and nobody watches it, themselves included, until it is
 * surely gone. Without a job of this very person there is only the bot's.
 */
const screenFor = (
  { browser, turn, theirs }: Pick<Found, "browser" | "turn" | "theirs">,
  look: Look,
): "bot" | "pilot" | "none" => {
  if (!browser) return "bot";
  if (look === "hands") return turn ? "pilot" : "bot";
  return theirs ? "none" : "pilot";
};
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
 * `interactive`: they hold the screen, which gives them Pilot's browser only while it is theirs to sign in with.
 */
export async function pilotScreenLink(
  { prisma, sandbox, env }: Pick<RouterDeps, "prisma" | "sandbox" | "env">,
  { actor, sessionId, browserSessionCookie }: Viewer,
  bot: { id: string; screenGeneration: number },
  computer: Watched,
  interactive = false,
): Promise<{ link?: { url: string | null }; scope?: PilotScreenScope } & Read> {
  const place = { botId: bot.id, computerId: computer.id };
  const found = await browserOn(prisma, place, actor.userId);
  const { on, browser, turn, lease } = found;
  const screen = screenFor(found, interactive ? "hands" : "watch");
  if (screen === "none") return { link: { url: null } };
  const scope = on && !interactive ? { viewer: actor.userId } : undefined;
  if (screen === "bot" || !browser) return { scope, lease };
  const signIn = await signInNow(prisma, sessionId, actor.userId);
  const ref = pilotRef(await wakeableComputerRef(prisma, computer), browser);
  const context = await computerScreenContext(prisma, actor, computer.id, bot.id, "screen", lease);
  const session = signIn
    ? await sandbox
        .connectScreen(
          ref,
          {
            view: "stream",
            interactive,
            ...(interactive && { controlToken: computer.controlLeaseId ?? undefined }),
          },
          context,
        )
        .catch((error: unknown) => {
          getLogger().warn("computer.pilot_screen_failed", { error });
        })
    : undefined;
  if (interactive && session?.url) {
    const now = await browserOn(prisma, place, actor.userId);
    if (now.turn?.id !== turn!.id) {
      // They gave it back meanwhile, and by now it is Pilot's again.
      await sandbox.setScreenControl!(ref, false, context);
      return { link: { url: null } };
    }
    await notePilotPerson(prisma, { ...now.turn, id: `person:${turn!.id}` });
  }
  if (session?.url)
    return {
      link: {
        url: addScreenProxyCapability(
          withViewOnly(session.url, !interactive),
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
              ...(browserSessionCookie ? { cookie: true } : { link: await newLink(prisma) }),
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
 * The computer to take a still picture of, for this person. None of one they signed in on, from the first moment until
 * it is gone. `holds`: whether the picture may still be handed over once it is there, since taking it can last.
 */
export async function pilotPictured(
  prisma: PrismaClient,
  { actor, sessionId }: Viewer,
  { id: botId }: { id: string },
  { id: computerId }: { id: string },
  ref: ComputerRef,
) {
  const place = { botId, computerId };
  const found = await browserOn(prisma, place, actor.userId);
  const { browser, lease } = found;
  if (screenFor(found, "watch") === "none") return {};
  if (!browser) return { ref, lease, holds: async () => true };
  const session = await signInNow(prisma, sessionId, actor.userId);
  const pilot = { viewer: actor.userId, browser: browser.id, session };
  return {
    ref: pilotRef(ref, browser),
    lease,
    holds: () => pilotLinkHolds(prisma, { ...place, pilot }),
  };
}

/** What a person does to sign in is never recorded to be taught, nor what it left on the screen. */
export async function assertNoPilotTurn(
  prisma: PrismaClient,
  { userId }: Actor,
  botId: string,
  computerId: string,
) {
  if (screenFor(await browserOn(prisma, { botId, computerId }, userId), "watch") === "none")
    throw new ORPCError("CONFLICT", { message: "Computer is busy" });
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
 * second. `visitor`: the sign-in of the browser that opens the page of the screen. `hands`: whether it also carries
 * their keyboard and mouse.
 */
async function pilotLinkHolds(
  prisma: PrismaClient,
  { pilot, ...place }: Place & Pick<ScreenCapabilityScope, "pilot">,
  visitor?: () => Promise<string | undefined>,
  hands = false,
) {
  if (!pilot) return true;
  return runAsSystem("check whose screen link this is", async () => {
    const { viewer, session } = pilot;
    const found = await browserOn(prisma, place, viewer);
    const { spaceId, browser } = found;
    const screen = screenFor(found, hands ? "hands" : "watch");
    if (screen !== (pilot.browser ? "pilot" : "bot")) return false;
    if (screen === "bot") return true;
    if (browser?.id !== pilot.browser) return false;
    if (!session || !spaceId) return false;
    const [id] = session.split(" ");
    return (
      (await signInNow(prisma, id, viewer)) === session &&
      (await stillTheirs(prisma, place, spaceId, viewer)) &&
      (!visitor || (await visitor()) === id)
    );
  });
}

const hashed = (value: string) => createHash("sha256").update(value).digest("base64url");
const LINK = "pilot-screen-link:";
const TICKET = "pilot-screen-ticket:";
/** What works once is a row that is gone, or somebody's, afterwards. Whatever is left ends by itself. */
const keep = (prisma: PrismaClient, identifier: string, value: string, lastsMs: number) =>
  runAsSystem("keep what opens a screen once", () =>
    prisma.verification.create({
      data: {
        id: randomBytes(16).toString("hex"),
        identifier,
        value,
        expiresAt: new Date(Date.now() + lastsMs),
      },
    }),
  );
const FREE = "free";

async function newLink(prisma: PrismaClient) {
  const link = randomBytes(24).toString("base64url");
  await keep(prisma, LINK + hashed(link), FREE, LINK_WAITS_MS);
  return link;
}

/** The phone that opens this link first has it from then on. Nothing for every other one. */
async function phoneOf(prisma: PrismaClient, link: string, cookies: string) {
  const [, shown] =
    new RegExp(`(?:^|;\\s*)${SCREEN_DEVICE_COOKIE}=([\\w-]{32})(?:;|$)`).exec(cookies) ?? [];
  const device = shown ?? randomBytes(24).toString("base64url");
  const row = { identifier: LINK + hashed(link), expiresAt: { gt: new Date() } };
  const { count } = await prisma.verification.updateMany({
    where: { ...row, value: FREE },
    data: { value: hashed(device), expiresAt: new Date(Date.now() + SCREEN_PROXY_TTL_MS) },
  });
  if (count === 1) return device;
  return shown && (await prisma.verification.count({ where: { ...row, value: hashed(shown) } }))
    ? shown
    : undefined;
}

/**
 * One request of the web server on a screen link. Where the link shows Pilot's own computer, having it is not
 * enough: its page opens only in the browser of its sign-in, or on the phone that opened it first, and only that
 * page can connect, once. The sandbox of the page lets no cookie go with that connection, so a ticket does.
 */
export async function openPilotScreen(
  prisma: PrismaClient,
  scope: ScreenCapabilityScope,
  visit: {
    path: string;
    use?: PilotScreenUse;
    cookies?: string;
    signedIn?: (cookies: string) => Promise<string | undefined>;
  },
  interactive: boolean,
): Promise<PilotScreenAnswer | undefined> {
  const { pilot } = scope;
  const { path, use, cookies = "", signedIn } = visit;
  const holds = (visitor?: () => Promise<string | undefined>) =>
    pilotLinkHolds(prisma, scope, visitor, interactive);
  if (!pilot?.browser) return (await holds()) ? {} : undefined;
  const page = isScreenPage(path);
  if (!use || (page && use === "asset")) return;
  if (!(await holds(page && pilot.cookie ? async () => signedIn?.(cookies) : undefined))) return;
  // The same link, whatever is asked on it.
  const [, link] = /^\/novnc\/session\/([^/]+\/[^/?]+)/.exec(path) ?? [];
  if (!link) return;
  return runAsSystem("open Pilot's own screen", async () => {
    if (use === "socket") {
      const ticket = new URL(path, "http://screen.invalid").searchParams.get(SCREEN_TICKET_PARAM);
      const { count } = await prisma.verification.deleteMany({
        where: {
          identifier: TICKET + hashed(ticket ?? ""),
          value: hashed(link),
          expiresAt: { gt: new Date() },
        },
      });
      return count === 1 ? {} : undefined;
    }
    if (use !== "page") return {};
    if (!pilot.cookie && !pilot.link) return;
    const device = pilot.link && (await phoneOf(prisma, pilot.link, cookies));
    if (pilot.link && !device) return;
    const ticket = randomBytes(24).toString("base64url");
    await keep(prisma, TICKET + hashed(ticket), hashed(link), TICKET_WAITS_MS);
    return { ticket, ...(device && { device }) };
  });
}
