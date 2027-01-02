import { randomUUID } from "node:crypto";
import type { ComputerRef } from "@secondfire/adapter-kit";
import type {
  PilotAdd,
  PilotGesture,
  PilotHistoryEntry,
  PilotOwn,
  PilotPageCommand,
  PilotPageReply,
  PilotPlan,
  PilotStep,
  PilotTheirs,
  PilotWork,
} from "@secondfire/contracts";
import {
  PILOT_NAME_MAX,
  PILOT_PAGE_TEXT_MAX,
  PILOT_SITES_MAX,
  PILOT_TURN_MS,
  PilotGestureSchema,
  PilotPageReplySchema,
  PilotPart,
  pilotCard,
  pilotSite,
} from "@secondfire/contracts";
import {
  containsSecret,
  deadlineSignal,
  hasCardNumber,
  pilotNameReadable,
  pilotTargetName,
  pilotVerdict,
  pollUntil,
  redactSecrets,
  SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS,
} from "@secondfire/core";
import type { PilotLoginEnd, PilotUsedLogin, PilotWorkStep } from "@secondfire/db";
import {
  amendPilotAction,
  endPilotAttempt,
  keepPilotStep,
  markPilotAction,
  notePilotWork,
  pilotBrowser,
  pilotCardSteps,
  pilotLoginTurn,
  pilotSendInDoubt,
  pilotTurnTaken,
  pilotWorkGrant,
  standingPilotLogin,
  startPilotAction,
} from "@secondfire/db";
import * as z from "zod";
import type { RunContext } from "../../assembly/run-context.js";
import { openLogin, siteLogin } from "./login.js";
import { pilotRef } from "./pilot-browser.js";
import {
  asksAgain,
  claimPersonSignIn,
  claimSignIn,
  knownThere,
  loginTried,
} from "./pilot-sign-ins.js";
import type { PilotEnding } from "./pilot-work.prompt.js";
import { PILOT_CAME, PILOT_UNSEEN, pilotPersonStep, pilotTask } from "./pilot-work.prompt.js";
import type { Planner } from "./planner.js";
import { freefallModel, planner } from "./planner.js";
import { ownScreen } from "./secondfire-engine.js";

/** Model calls one yes may spend, in all the sessions of the job. */
const CALLS = 200;
/** Sessions that may start over in a row because the page moved before anything was pressed. */
const RESTARTS = 3;
const command = "freefall_pilot" as const;
/** Those that need the browser held for this very job. */
const HOLDS = ["start", "act", "login", "send"];
/** Every request but what is known of the job as a whole. */
type Request = PilotPageCommand extends infer One
  ? One extends { sites: unknown }
    ? Omit<One, "sites" | "own" | "job">
    : Exclude<One, { op: "end" }>
  : never;
/** An address says what the site is, not what the job is about. Only what comes after its question mark counts. */
const ADDRESS = /^(?:[A-Z]+ )?(?:https?:\/\/[^\s/]+)?\/\S*$/;

/** What a card showed, for the computer to recognize it in what a page tries to send. */
function ownWords(steps: PilotStep[]): PilotOwn {
  const wrote: string[] = [];
  const shown: string[] = [];
  for (const { gesture, draft, adds = [] } of steps) {
    if (gesture.kind === "type") wrote.push(gesture.text);
    for (const { kind, value, said } of draft?.fields ?? [])
      (kind === "text" ? wrote : shown).push(value, said ?? "");
    for (const { value } of [...(draft?.unseen ?? []), ...adds])
      if (ADDRESS.test(value))
        shown.push(...new URLSearchParams(value.split("#")[0]!.split("?")[1] ?? "").values());
      else shown.push(value);
  }
  // The beginning of a long one is enough to know it again.
  return { wrote, shown: shown.map((value) => value.slice(0, 200)) };
}
const different = (texts: string[]) => [...new Set(texts)].filter(Boolean);
const STOPPED = {
  freefall_stopped: "closed",
  freefall_page_asks: "site_asks",
  freefall_window: "window",
  freefall_unwatched: "tabs",
  freefall_repeats: "repeats",
} as const;
/** How Freefall says a job ended. Any other word of its own means that it gave up. */
const ENDED = new Map<string, PilotEnding>([
  ["done", "done"],
  ["asked", "asked"],
  ["person", "person"],
  ["unclear", "unclear"],
  ["timeout", "time"],
]);

const PacketSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("capture") }),
  z.object({
    status: z.enum(["gesture", "ask"]),
    gestures: z.array(PilotGestureSchema).min(1).max(2),
    revision: z.string(),
    part: PilotPart.optional(),
  }),
  z.object({
    status: z.literal("finished"),
    ending: z.string(),
    act: z.enum(["delete", "send", "purchase", "payment"]).optional(),
  }),
  z.object({ status: z.literal("stopped") }),
]);
type PilotAct = Extract<z.infer<typeof PacketSchema>, { status: "finished" }>["act"];
type Reply = Extract<PilotPageReply, { ok: true; clock: number }>;
type Target = NonNullable<Reply["target"]>;
type Pinned = Target & { pin: string };

/** The job cannot go on. Thrown from wherever that is found out, so nothing after it runs. */
class PilotStopped extends Error {
  /** `what`: the action nobody knows the end of. */
  constructor(
    readonly ending: PilotEnding,
    readonly what?: string | false,
  ) {
    super(ending);
  }
}

/** The browser shows a site nobody said yes to. Nothing of it was read, and nothing pressed there. */
class PilotElsewhere extends Error {
  constructor(readonly site: string) {
    super("elsewhere");
  }
}

export type PilotOutcome =
  | { ask: PilotStep; expiresAt: number }
  | { site: string; expiresAt: number }
  | { signIn: NonNullable<PilotPlan["signIn"]>; expiresAt: number }
  | { ending: PilotEnding; act?: PilotAct; what?: string };
type Job = {
  ctx: RunContext;
  computer: ComputerRef;
  /** The confirmation that started the job. */
  id: string;
  work: PilotWork;
};

const inForm = (gesture: PilotGesture, facts: Target["facts"]) =>
  facts.submits === true || (gesture.kind === "press" && gesture.key === "enter");

/** How a step reads in the report: what was pressed or filled in, never what was written. */
function said(gesture: PilotGesture, whole: string, site: string) {
  const name = JSON.stringify(whole.length > 240 ? `${whole.slice(0, 239)}…` : whole);
  const what = {
    click: `pressed ${name}`,
    type: `wrote in ${name}`,
    press: `pressed the ${gesture.kind === "press" ? gesture.key : ""} key on ${name}`,
    scroll: "scrolled",
  }[gesture.kind];
  return `${what} on ${pilotSite(site)}`;
}
/** What was not let out and nobody was asked about, which the person may want to know. */
const besides = ({ aside = [], kept }: Pick<Reply, "aside" | "kept">) =>
  aside.length
    ? `, and what the page then tried to send to ${aside.map(pilotSite).join(", ")} was stopped`
    : kept
      ? ", and something more that the page tried to send was stopped"
      : "";

/** Every secret of this run, also in the name of a control, stays out of notes and history. */
const secretsOf = (ctx: RunContext) => [...ctx.secrets, ...(ctx.state.locationSecrets ?? [])];
const nameOf = ({ ctx }: Job, facts: Target["facts"]) =>
  redactSecrets(pilotTargetName(facts), secretsOf(ctx));
/** A click, with the mouse or with a key. In a field the keys write instead, or send what is there. */
const clicks = (gesture: PilotGesture, { role }: Target["facts"]) =>
  gesture.kind === "click" ||
  (gesture.kind === "press" && ["enter", "space"].includes(gesture.key) && role !== "field");

/** A moment as programs count it. By chance it can pass for the number of a card, and never is one. */
const MOMENT = /^1\d{12}$/;

/** What a press would send, when a person may be asked to send it. */
function draftOf({ ctx }: Job, { draft }: Pick<Target, "draft">, adds: PilotAdd[] = []) {
  if (!draft) return {};
  if ("long" in draft) throw new PilotStopped("long");
  // The card would hide it, and nobody can say yes to what it does not show.
  const texts = [
    draft.title,
    ...[...draft.unseen, ...adds].flatMap(({ name, value }) => [name, value]),
    ...draft.fields.flatMap(({ label, value, said = "" }) => [label, value, said]),
  ];
  if (
    draft.fields.some(({ kind }) => kind === "secret") ||
    texts.some((text) => !MOMENT.test(text) && hasCardNumber(text)) ||
    containsSecret(texts, secretsOf(ctx))
  )
    throw new PilotStopped("person");
  return { draft, ...(adds.length && { adds }) };
}

/** A gesture as the person will be asked about it. */
async function stepOf(
  job: Job,
  gesture: PilotGesture,
  target: Pinned,
  reason: PilotStep["reason"],
  { held, login, part }: { held?: string } & Pick<PilotStep, "login" | "part"> = {},
): Promise<PilotStep> {
  const { ctx, work } = job;
  const { facts, seal, site, pin } = target;
  const name = nameOf(job, facts);
  // Whoever stopped it, nobody can say yes to a click on they do not know what. A saved login says what it is.
  if (!login && clicks(gesture, facts) && !pilotNameReadable(name))
    throw new PilotStopped(reason === "sends" || reason === "line" ? "held" : "unclear");
  const leads = held && held !== site ? held : facts.leads;
  const sends = login ? { login } : draftOf(job, target);
  const step: PilotStep = {
    gesture,
    seal,
    pin,
    site,
    reason,
    ...(part && { part }),
    submits: reason === "sends" || inForm(gesture, facts),
    role: facts.role,
    // Longer only where nothing in it was a reason to ask: the judge refuses the others.
    name: name.length > PILOT_NAME_MAX ? `${name.slice(0, PILOT_NAME_MAX - 1)}…` : name,
    ...(leads && { leads }),
    ...(facts.link?.to === "download" && { downloads: true }),
    ...sends,
    ...("draft" in sends &&
      (await pilotSendInDoubt(ctx.deps.prisma, { ...ctx.run, id: ctx.runId }, site)) && {
        doubt: true,
      }),
  };
  return shown(work, step);
}

/** A card shows all of it, or there is none. */
function shown(work: PilotWork, step: PilotStep) {
  const { detail } = pilotCard(work, { computerId: "", boot: "", expiresAt: 0, step });
  if (detail.length > SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS) throw new PilotStopped("long");
  return step;
}

/** The page of the job, in Pilot's own computer, for one stretch with nobody waiting on a card. */
export async function pilotPage(job: Job) {
  const { ctx, computer, id } = job;
  const { prisma } = ctx.deps;
  const run = { ...ctx.run, id: ctx.runId };
  const [first, browser] = await Promise.all([
    ownScreen(ctx, computer, null),
    pilotBrowser(prisma, ctx.runId, id).then((own) => own?.browser),
  ]);
  if (!first || !browser) throw new PilotStopped("closed");
  const scope = JSON.stringify(first);
  let clock: number | undefined;
  const cards = ownWords(await pilotCardSteps(prisma, ctx.runId, id));
  /** The names of the saved logins this job signed in with, which the site may show from then on. */
  const names = new Set<string>();
  const signed = (name: string) => names.add(name);
  for (const site of (await pilotWorkGrant(prisma, run, id, ctx.context.pilotBoot))?.sites ?? []) {
    if (!(await loginTried(job, site))) continue;
    const login = await siteLogin(ctx, site);
    const opened = login && (await openLogin(ctx, "pilot_work", site, login));
    if (opened) signed(opened.values.username);
  }
  /** The permission, the run and the screen, read again each time: any of them can end at any moment. */
  const live = async (late = false) => {
    ctx.context.signal.throwIfAborted();
    const [grant, screen] = await Promise.all([
      pilotWorkGrant(prisma, run, id, ctx.context.pilotBoot),
      ownScreen(ctx, computer, null),
    ]);
    ctx.context.signal.throwIfAborted();
    if (!grant || !screen || JSON.stringify(screen) !== scope) throw new PilotStopped("closed");
    if (grant.left <= 0 && !late) throw new PilotStopped("time");
    return grant;
  };
  /**
   * One request to the page. Undefined when the page is not the one that was looked at. `stands`: a yes that this one
   * request needs beside the job's own, asked for last. Without it nothing leaves, and the answer is the same.
   */
  const send = async (request: Request, signal: AbortSignal, stands?: () => Promise<boolean>) => {
    // What waited for a yes has a time of its own.
    const { sites, steps } = await live(request.op === "report" || request.op === "send");
    if (stands && !(await stands())) return;
    signal.throwIfAborted();
    const holds = HOLDS.includes(request.op);
    let reply: PilotPageReply;
    try {
      reply = PilotPageReplySchema.parse(
        await ctx.deps.sandbox.pageBrowser!(
          pilotRef(computer, browser),
          {
            ...request,
            sites,
            ...(holds && {
              job: id,
              own: {
                wrote: different([...cards.wrote, ...steps.flatMap(({ wrote }) => wrote ?? [])]),
                shown: different([...cards.shown, ...names]),
              },
            }),
            ...(clock && { since: clock }),
          } as PilotPageCommand,
          { ...ctx.context, signal, pilotBoot: browser.boot },
        ),
      );
    } catch {
      // Cut off by Stop, the clock or the connection: the press may have left already.
      if (holds) throw new PilotStopped("uncertain");
      signal.throwIfAborted();
      throw new PilotStopped("closed");
    }
    if ("stopped" in reply) {
      if (reply.uncertain) throw new PilotStopped("uncertain");
      throw new PilotStopped(STOPPED[reply.error]);
    }
    if ("ended" in reply) throw new PilotStopped("closed");
    clock = reply.clock;
    if (reply.ok) {
      // Of the action before this one, once nobody looked at it any more.
      if (reply.leaked || reply.late) {
        const opened = !reply.leaked && reply.lateOpened;
        const result = reply.leaked ? "uncertain" : opened ? "opened" : "stopped";
        await amendPilotAction(prisma, ctx.runId, id, result);
        await keepPilotStep(prisma, ctx.runId, id, opened || undefined);
      }
      if (reply.leaked) throw new PilotStopped("uncertain", "what the page did after an action");
      // A site that answers a message with an error has it, and may have acted on it. Of a login that answer is all.
      return reply.refused && request.op !== "login" ? { ...reply, done: "part" as const } : reply;
    }
    if (reply.error === "freefall_elsewhere") {
      if (sites.length >= PILOT_SITES_MAX) throw new PilotStopped("sites");
      throw new PilotElsewhere(reply.site);
    }
  };
  const note = (step: PilotWorkStep) => notePilotWork(prisma, ctx.runId, id, { step });
  /**
   * One thing that may reach the page, written in the history before it can, and once its end is
   * known. The answer to a card has its line already; anything else gets one of its own.
   */
  const record = async (
    line: { card: string } | Omit<Parameters<typeof startPilotAction>[1], "id" | "runId" | "job">,
    act: () => Promise<Reply | undefined>,
    ended: PilotHistoryEntry["result"] = "done",
    /** When nothing came of it. */
    none: PilotHistoryEntry["result"] = "skipped",
  ) => {
    const { runId } = ctx;
    const entry = "card" in line ? line.card : randomUUID();
    const mark = (result: PilotHistoryEntry["result"], late?: boolean) =>
      markPilotAction(prisma, runId, entry, result, late);
    if ("card" in line) await mark("started");
    else await startPilotAction(prisma, { ...line, id: entry, runId, job: id });
    let reply: Reply | undefined;
    try {
      reply = await act();
    } catch (error) {
      if (error instanceof PilotStopped || error instanceof PilotElsewhere)
        await mark(pilotEnding(error) === "uncertain" ? "uncertain" : none);
      throw error;
    }
    const { done = "done", refused, halfway, sent, kept, opened, slow } = reply ?? {};
    await mark(
      !reply
        ? none
        : done === "part"
          ? halfway
            ? "halfway"
            : "uncertain"
          : refused
            ? "skipped"
            : done !== "done"
              ? done
              : sent
                ? ended === "done"
                  ? "sent"
                  : ended
                : kept
                  ? opened
                    ? "opened"
                    : "stopped"
                  : ended,
      slow,
    );
    return reply;
  };
  /** Whether the supervisor said that it knows this. One of an earlier version refuses what it does not know. */
  const knows = (what: string) => Boolean(browser.knows?.includes(what));
  return { job, live, send, note, record, signed, knows };
}
export type Page = Awaited<ReturnType<typeof pilotPage>>;

type Told = Omit<NonNullable<Reply["page"]>, "asks" | "cut">;
/** `asks`: the site, when its page asks to sign in. `cut`: its text was longer than what came of it. */
export type Seen = { page?: Told | { elsewhere: string }; asks?: string; cut?: boolean };

/** What an approved site says at the end, also once the ten minutes are over. Never another one. */
export async function finalPage(page: Page, signal: AbortSignal): Promise<Seen> {
  try {
    const tells = page.knows("cut");
    const moreText = tells && page.knows("long-report") ? { longReport: true as const } : {};
    const flags = tells ? { cut: true as const, ...moreText } : {};
    const report = { command, op: "report", ...flags } as const;
    const found = (await page.send(report, signal))?.page;
    if (!found) return {};
    const { asks, cut: more, ...told } = found;
    // A computer of a version before does not say it: there only the length tells.
    const cut = tells ? more : told.text.length >= PILOT_PAGE_TEXT_MAX;
    if (!asks) return { page: told, cut };
    const site = new URL(told.url).origin;
    await asksAgain(page.job, site);
    return { page: told, asks: site, cut };
  } catch (error) {
    if (error instanceof PilotElsewhere) return { page: { elsewhere: pilotSite(error.site) } };
    if (error instanceof PilotStopped) return {};
    throw error;
  }
}

/** Passwords, codes and cards never pass through Pilot, not even when the model already has them. */
const unwritable = (ctx: RunContext, gesture: PilotGesture) =>
  gesture.kind === "type" &&
  (hasCardNumber(gesture.text) || containsSecret(gesture.text, secretsOf(ctx)));

/** One of a version before calls a page that is late one where something was stopped. */
const asksSlow = (page: Page) => (page.knows("slow") ? { slow: true as const } : {});

/** Opens the page the person approved together with the job. Nothing it wants to send by itself leaves. */
export async function openPilotPage(page: Page, url: string, signal: AbortSignal) {
  const { origin: site } = new URL(url);
  const line = { action: "open", control: "", site } as const;
  const known = page.knows("sign-ins") ? await knownThere(page.job, site, signal) : undefined;
  const { left } = await page.live();
  const expiresAt = Date.now() + left;
  const start = { command, op: "start", url, expiresAt, ...asksSlow(page) } as const;
  const what = `opened ${JSON.stringify(url)}`;
  const used: { login?: PilotUsedLogin } = {};
  const reply = await doubted(what, () =>
    page.record(line, async () => {
      const first = await known?.hands(() => {
        used.login = known.login;
        return page.send({ ...start, signIn: known.signIn }, signal);
      });
      return first ? first.given : page.send(start, signal);
    }),
  );
  if (!reply) throw new PilotStopped("engine");
  await page.note({ what, ...went(reply), ...used });
  if (reply.empty) throw new PilotStopped("empty");
}

/**
 * Opens the page of the job for its person, in an empty browser that nothing of Pilot goes on with. What it then shows
 * is theirs to see, whichever site it leads to. False when it did not open.
 */
export async function openForPerson(page: Page, url: string, signal: AbortSignal) {
  try {
    return Boolean(await page.send({ command, op: "open", url, left: PILOT_TURN_MS }, signal));
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof PilotElsewhere) return true;
    if (error instanceof PilotStopped) return false;
    throw error;
  }
}

/** After the person: in a new browser, where the site knows them, its page is opened again and read anew. */
export async function openAfterPerson(
  page: Page,
  url: string,
  theirs: PilotTheirs,
  signal: AbortSignal,
) {
  const { ctx, id: job } = page.job;
  const site = new URL(url).origin;
  const { left } = await page.live();
  const start = {
    command,
    op: "start",
    url,
    theirs,
    expiresAt: Date.now() + left,
    ...asksSlow(page),
  } as const;
  const line = { action: "open", control: "", site } as const;
  const what = pilotPersonStep(pilotSite(site));
  let reply: Reply | undefined;
  try {
    reply = await page.record(line, () => page.send(start, signal));
  } catch (error) {
    if (!(error instanceof PilotElsewhere)) throw error;
    await page.note({ what, person: true });
    // They said yes to this page, and are not asked for one more site after they signed in.
    throw new PilotStopped("led");
  }
  if (!reply) throw new PilotStopped("engine");
  await claimPersonSignIn({ ...ctx, run: { ...ctx.run, id: ctx.runId }, job }, site);
  await page.note({ what, person: true, ...went(reply) });
  if (reply.empty) throw new PilotStopped("empty");
}

/**
 * What the page tried to send without a yes was stopped. The person can allow that very request, which
 * waits on the computer and is shown whole. A form that was stopped before the page heard of it is still
 * there, and the same gesture is asked again.
 */
async function askHeld(
  page: Page,
  { gesture, seal, step }: { gesture: PilotGesture; seal: string; step: () => Promise<PilotStep> },
  { site, hand, line, pin, reopen, stays }: Reply,
  expiresAt: number,
  signal: AbortSignal,
): Promise<{ ask: PilotStep; expiresAt: number }> {
  if (hand || (line && pin && reopen)) {
    const { adds: _, reopen: __, ...rest } = await step();
    const asked = { ...rest, ...(site && site !== rest.site && { leads: site }) };
    if (hand) {
      const ask = shown(page.job.work, {
        ...asked,
        reason: "sends",
        submits: true,
        ...draftOf(page.job, hand, hand.adds),
        hand: hand.name,
      });
      return { ask, expiresAt: hand.expiresAt };
    }
    if (!asked.draft)
      return {
        ask: shown(page.job.work, { ...asked, reason: "line", reopen, pin: pin! }),
        expiresAt,
      };
  }
  if (stays) throw new PilotStopped("held");
  const found = await page.send({ command, op: "check", gesture, pin: true }, signal);
  const target = found?.target;
  if (!target?.pin || target.seal !== seal) throw new PilotStopped("held");
  const ask = await stepOf(
    page.job,
    gesture,
    { ...target, pin: target.pin },
    line ? "line" : "sends",
    { held: site },
  );
  return { ask, expiresAt };
}

/**
 * The one gesture a person allowed, on the very page they were asked about. False when anything
 * of it changed meanwhile: then nothing is pressed, and only a new card can allow it. A new step
 * when it tried to send something the card had not told.
 */
export async function pressApproved(
  page: Page,
  { card, step }: { card: string; step: PilotStep },
  expiresAt: number,
  signal: AbortSignal,
) {
  if (step.login) return signIn(page, { card }, step, step.login, expiresAt, signal);
  if (step.hand) return sendHand(page, card, step, step.hand, expiresAt, signal);
  const { gesture, seal, pin, submits, draft } = step;
  const what = said(gesture, step.name, step.site);
  const reply = await doubted(what, () =>
    page.record({ card }, () =>
      page.send(
        {
          command,
          op: "act",
          gesture,
          seal,
          pin,
          submits,
          ...(step.leads && step.leads !== "null" && { leads: step.leads }),
          ...(draft && { draft: draft.seal }),
          ...(step.reason === "line" && { line: true }),
          ...(step.reopen && { reopen: step.reopen }),
          expiresAt,
        },
        signal,
      ),
    ),
  );
  if (!reply) return false;
  if (reply.done === "held" || reply.done === "asked")
    return askHeld(page, { gesture, seal, step: async () => step }, reply, expiresAt, signal);
  const sent = draft
    ? reply.sent
      ? ". Sent once"
      : ". Nothing was sent"
    : step.reason === "line"
      ? `. ${PILOT_UNSEEN}`
      : "";
  await page.note({
    what: `${what}${besides(reply)}, allowed by the person${sent}`,
    ...went(reply),
  });
  return true;
}

/** Whether a step surely went through, or nobody can say so. A page can be late and stopped: neither hides the other. */
const went = ({ sent, kept, opened, slow }: Pick<Reply, "sent" | "kept" | "opened" | "slow">) => ({
  ...(sent ? { sent } : opened ? { opened } : kept && { kept }),
  ...(slow && { slow }),
});

/** Lets out the one request the card showed. How it ended when it did not leave is known only once the job is closed. */
async function sendHand(
  page: Page,
  card: string,
  step: PilotStep,
  hand: string,
  expiresAt: number,
  signal: AbortSignal,
) {
  const pressed = said(step.gesture, step.name, step.site);
  // Told of whatever came of it, so it says of nothing that it left. Only an answer of the site says so.
  const what = `${pressed}, and the person allowed what it was about to send`;
  let reply: Reply | undefined;
  try {
    reply = await doubted(what, () =>
      page.record(
        { card },
        () => page.send({ command, op: "send", hand, expiresAt }, signal),
        "answered",
        "started",
      ),
    );
  } catch (error) {
    if (!(error instanceof PilotElsewhere)) throw error;
  }
  if (!reply || reply.done === "held") throw new PilotStopped("lost");
  await page.note({
    what: `${pressed}, and sent what the person allowed${besides(reply)}. It left once and the site answered`,
    sent: true,
  });
  return true;
}

/** Runs one press, and says which it was when only part of it, or nobody knows what, happened. */
async function doubted(what: string, press: () => Promise<Reply | undefined>) {
  try {
    const reply = await press();
    if (reply && !["done", "held", "asked"].includes(reply.done ?? "")) {
      const next = reply.aside?.map(pilotSite).join(", ");
      throw new PilotStopped(
        "uncertain",
        reply.halfway
          ? `${what}. A first request left and the site answered. The next one, to ${next}, was stopped, so nobody knows whether the message was sent`
          : reply.refused &&
              `${what}. The site answered with an error. Nobody knows whether it acted on the request all the same`,
      );
    }
    return reply;
  } catch (error) {
    if (pilotEnding(error) === "uncertain")
      throw new PilotStopped("uncertain", pilotDoubt(error) ?? what);
    throw error;
  }
}

/**
 * Signs in once with the saved login the card named, on its own site. The values go from the vault
 * to the computer in this one request, and nothing of them comes back. `grant`: nobody was asked, so it leaves only
 * while this very yes for good is still there and no other job sends by it. The yes on a card is for that card: only
 * when it was said there for good does this login go by a yes that stands.
 */
async function signIn(
  page: Page,
  { grant, ...line }: Parameters<Page["record"]>[0] & { grant?: string },
  { gesture, seal, pin, site }: PilotStep,
  login: NonNullable<PilotStep["login"]>,
  expiresAt: number,
  signal: AbortSignal,
): Promise<boolean> {
  const { ctx, id: job } = page.job;
  const { prisma } = ctx.deps;
  const run = { ...ctx.run, id: ctx.runId };
  const opened = await openLogin(ctx, "pilot_work", site, login);
  if (!opened) throw new PilotStopped("login");
  const { values, recordUse } = opened;
  const what = `the saved login was about to go to ${pilotSite(site)}`;
  const { credentialId, savedAt } = login;
  const at = { ...login, site };
  const stands = grant
    ? undefined
    : await prisma.$transaction((tx) => standingPilotLogin(tx, run, at));
  const given =
    grant ?? (stands && "card" in line && stands.grant === line.card ? line.card : undefined);
  const used: PilotUsedLogin = { site, credentialId, savedAt, ...(given && { grant: given }) };
  const mayGo = async () => {
    const turn = given
      ? await prisma.$transaction((tx) => pilotLoginTurn(tx, run, job, at, given))
      : undefined;
    if (turn?.doubt) used.doubt = turn.doubt;
    // What the person said yes to just now goes also while another job sends.
    return Boolean(turn || !grant);
  };
  let left = true;
  const end: { came?: PilotLoginEnd } = { came: "unknown" };
  let reply: Reply | undefined;
  try {
    reply = await doubted(what, async () => {
      const said = await page.record(line, () =>
        page.send(
          {
            ...({ command, op: "login", gesture, seal, pin, site, values, expiresAt } as const),
            ...(page.knows("wrong") && { wrong: true as const }),
          },
          signal,
          mayGo,
        ),
      );
      end.came = loginCame(said);
      return said;
    });
    left = reply?.done === "done";
    if (!reply) return false;
    if (reply.done === "held") throw new PilotStopped("login");
  } catch (error) {
    // Stopped before anything left.
    if (error instanceof PilotElsewhere || (pilotEnding(error) ?? "uncertain") !== "uncertain")
      end.came = undefined;
    throw error;
  } finally {
    if (left) await recordUse();
    const { came } = end;
    if (came)
      await page.note({
        what: `${came === "unknown" ? what : `sent the saved login to ${pilotSite(site)} once`}${reply ? besides(reply) : ""}. ${PILOT_CAME[came]}`,
        ...(came === "refused" ? { refused: true } : reply && went(reply)),
        login: { ...used, came },
      });
    // One that was only tried is as good as the site makes of it from now on.
    await endPilotAttempt(prisma, run, job, { ...used, came }, reply?.wrong);
  }
  page.signed(values.username);
  if (given && !reply?.wrong && end.came === "tried") await claimSignIn({ ...ctx, run, job }, used);
  return true;
}

/**
 * What came of a login: said here alone, and kept with its step until the report. Each is what the browser saw of that
 * very request, never what a later page looks like. Undefined when it did not leave.
 */
function loginCame(reply: Reply | undefined): PilotLoginEnd | undefined {
  if (!reply || reply.done === "held") return;
  if (reply.refused) return "refused";
  return reply.done === "done" ? "tried" : "unknown";
}

/** Goes on by itself until the end, or until something only the person may decide. */
export async function workAlone(job: Job, page: Page): Promise<PilotOutcome> {
  for (let start = 1; start <= RESTARTS; start += 1) {
    const outcome = await session(job, page);
    if (outcome) return outcome;
  }
  return { ending: "changing" };
}

async function session(job: Job, page: Page): Promise<PilotOutcome | undefined> {
  const { ctx, id, work } = job;
  const { left, calls, steps } = await page.live();
  if (calls >= CALLS) return { ending: "calls" };
  const expiresAt = Date.now() + left;
  const done = new AbortController();
  const signal = AbortSignal.any([deadlineSignal(left, ctx.context.signal), done.signal]);
  // What was on the page before the person had the browser is gone. Only what left stays done.
  const from = steps.findLastIndex((step) => step.person);
  const task = pilotTask(
    work.task,
    steps
      .filter((step, index) => !step.changed && !step.refused && (index >= from || step.sent))
      .map((step) => step.what),
  );
  const open = await connectPilot(ctx, signal, () => done.abort(), {
    task,
    seconds: Math.ceil(left / 1000),
    budget: CALLS - calls,
  });
  if (!open) return { ending: "closed" };
  const { lines, send, close, spent } = open;
  const stop = () => close();
  signal.addEventListener("abort", stop, { once: true });
  try {
    for await (const line of lines) {
      signal.throwIfAborted();
      const packet = PacketSchema.parse(JSON.parse(line));
      if (packet.status === "stopped") break;
      if (packet.status === "finished") {
        // What was taken back while it thought counts for this too.
        await page.live();
        const { ending, act } = packet;
        return { ending: ENDED.get(ending) ?? "engine", act };
      }
      if (packet.status === "capture") {
        const view = await look();
        if (!view) return;
        send({ view });
        continue;
      }
      const { gestures, revision, part } = packet;
      const outcome = await perform(gestures, revision, packet.status === "ask", part);
      if (outcome === "again") return;
      if (typeof outcome === "object") return outcome;
      send(outcome ? { error: outcome } : { verified: true });
    }
    signal.throwIfAborted();
    return { ending: "engine" };
  } catch (error) {
    if (error instanceof PilotStopped || error instanceof PilotElsewhere) throw error;
    ctx.context.signal.throwIfAborted();
    if (Date.now() >= expiresAt) throw new PilotStopped("time");
    // One call over the budget closes the bridge, and with it the session.
    if (spent() > CALLS - calls) throw new PilotStopped("calls");
    throw new PilotStopped("engine");
  } finally {
    signal.removeEventListener("abort", stop);
    close();
    done.abort();
    await notePilotWork(ctx.deps.prisma, ctx.runId, id, { calls: spent() });
  }

  /** The page as it is now. One that is still loading has nothing to look at yet. */
  function look() {
    return pollUntil(
      async () => (await page.send({ command, op: "capture", edge: 1280 }, signal))?.view,
      { intervalMs: 250, timeoutMs: 10_000, signal, onTimeout: () => undefined },
    );
  }

  /**
   * One line of Freefall. Each gesture is judged on what is under it now, whatever Freefall says.
   * Undefined when all of it was done; a code Freefall understands when it was not.
   */
  async function perform(
    gestures: PilotGesture[],
    revision: string,
    asked: boolean,
    part?: PilotStep["part"],
  ) {
    for (const [index, gesture] of gestures.entries()) {
      if (unwritable(ctx, gesture)) throw new PilotStopped("person");
      const reply = await page.send({ command, op: "check", gesture, revision }, signal);
      if (!reply?.target) return asked ? "again" : "stale_target";
      const { facts, seal } = reply.target;
      const verdict = pilotVerdict(gesture, facts);
      if (verdict === "person") return enterLogin(gesture, revision, facts, asked);
      if (verdict === "skip") {
        if (asked) return { ending: "engine" as const };
        return facts.disabled ? "element_disabled" : "off_target_element";
      }
      // Freefall's question is about the whole line: only giving a text field the keyboard, before
      // writing in it, is not what it asks about.
      const toWrite = index < gestures.length - 1 && facts.role === "field";
      if (verdict !== "go" || (asked && !toWrite)) {
        const pinned = await page.send(
          { command, op: "check", gesture, revision, pin: true },
          signal,
        );
        const target = pinned?.target;
        // The card must show what was judged.
        if (!target?.pin || target.seal !== seal) return asked ? "again" : "stale_target";
        const reason = verdict === "go" ? "engine" : verdict;
        return {
          ask: await stepOf(job, gesture, { ...target, pin: target.pin }, reason, { part }),
          expiresAt,
        };
      }
      const control = nameOf(job, facts);
      const { site } = reply.target;
      const name = said(gesture, control, site);
      const act = () =>
        page.send(
          { command, op: "act", gesture, seal, revision, submits: false, expiresAt },
          signal,
        );
      // Half a gesture may have done anything. Going on would hide it from the person.
      const pressed = await doubted(name, () =>
        gesture.kind === "scroll"
          ? act()
          : page.record({ action: gesture.kind, control, site }, act),
      );
      if (!pressed) return asked ? "again" : "stale_target";
      const what = name + besides(pressed);
      const typed = { ...(gesture.kind === "type" && { wrote: gesture.text }), ...went(pressed) };
      if (pressed.done === "held" || pressed.done === "asked") {
        // Before a press there is nothing to tell yet.
        if (pressed.done === "held")
          await page.note({
            what: `${what}. What it then tried to send ${pressed.hand ? "waited for a yes" : "was stopped"}`,
            ...typed,
          });
        const { facts, seal, site } = reply.target;
        // The page it was pinned to is not asked about: what waits is, or its words are.
        const target = { facts, seal, site, pin: seal };
        const step = () => stepOf(job, gesture, target, "sends");
        return askHeld(page, { gesture, seal, step }, pressed, expiresAt, signal);
      }
      if (gesture.kind !== "scroll" || pressed.aside || pressed.kept)
        await page.note({ what, ...typed });
      await page.live();
    }
  }

  /** A press on a password field: the saved login of this very site signs in, or the person does. */
  async function enterLogin(
    gesture: PilotGesture,
    revision: string,
    { secret }: Target["facts"],
    asked: boolean,
  ) {
    if (gesture.kind !== "click" || secret !== "password") throw new PilotStopped("person");
    const found = await page.send(
      { command, op: "check", gesture, revision, pin: true, login: true },
      signal,
    );
    if (!found) return asked ? "again" : "stale_target";
    const { target, login: press } = found;
    if (!target?.pin || !press) throw new PilotStopped("login");
    const { site } = target;
    // Once the person had their turn no login goes there either: each try more can lock the account.
    const { prisma } = ctx.deps;
    const gone = (await loginTried(job, site)) || (await pilotTurnTaken(prisma, ctx.runId, id));
    // What was kept of a login was given to this browser, and the site still asks: this time the person says.
    const kept = await asksAgain(job, site);
    if (gone) throw new PilotStopped("signed");
    const login = await siteLogin(ctx, site);
    if (!login) throw new PilotStopped("login");
    const ask = await stepOf(
      job,
      press,
      { ...target, pin: target.pin },
      asked ? "engine" : "delicate",
      { login },
    );
    if (asked) return { ask, expiresAt };
    const run = { ...ctx.run, id: ctx.runId };
    const standing = await prisma.$transaction((tx) =>
      pilotLoginTurn(tx, run, id, { ...login, site }),
    );
    if (!standing || kept) return { ask, expiresAt };
    const { since, grant } = standing;
    const line = { action: "login", control: "", site, standing: since, grant } as const;
    // When the yes went meanwhile, the next look finds none and the person is asked.
    await signIn(page, line, ask, login, expiresAt, signal);
    return "again";
  }
}

/** Freefall with the bot's own model. Undefined when that model may not receive the screen. */
async function connectPilot(
  ctx: RunContext,
  signal: AbortSignal,
  fail: () => void,
  { task, seconds, budget }: { task: string; seconds: number; budget: number },
): Promise<(Planner & { spent: () => number }) | undefined> {
  const model = await freefallModel(ctx, signal, fail, budget);
  if (!model) return;
  return {
    ...planner(signal, { ...model, pilot: true, seconds, task }),
    spent: () => model.calls?.() ?? 0,
  };
}

/** The site that needs its own yes, when that is what stopped the job. */
export const pilotElsewhere = (error: unknown) =>
  error instanceof PilotElsewhere ? error.site : undefined;
/** What stopped the job, when it was the job that stopped. */
export const pilotEnding = (error: unknown) =>
  error instanceof PilotStopped ? error.ending : undefined;
/** The action nobody knows the end of, when that is what stopped the job. */
export const pilotDoubt = (error: unknown) =>
  (error instanceof PilotStopped && error.what) || undefined;
export const changedTwice = (steps: PilotWorkStep[]) =>
  steps.length > 1 && steps.slice(-2).every((step) => step.changed);
