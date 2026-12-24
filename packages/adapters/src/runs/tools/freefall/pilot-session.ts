import type { ComputerRef } from "@rakazo/adapter-kit";
import type {
  PilotGesture,
  PilotPageCommand,
  PilotPageReply,
  PilotStep,
  PilotWork,
} from "@rakazo/contracts";
import {
  PILOT_NAME_MAX,
  PILOT_SITES_MAX,
  PilotGestureSchema,
  PilotPageReplySchema,
  pilotSite,
} from "@rakazo/contracts";
import {
  containsSecret,
  deadlineSignal,
  hasCardNumber,
  pilotTargetName,
  pilotVerdict,
  pollUntil,
} from "@rakazo/core";
import type { PilotWorkStep } from "@rakazo/db";
import { notePilotWork, pilotWorkGrant } from "@rakazo/db";
import * as z from "zod";
import type { RunContext } from "../../assembly/run-context.js";
import type { PilotEnding } from "./pilot-work.prompt.js";
import { pilotTask } from "./pilot-work.prompt.js";
import type { Planner } from "./planner.js";
import { freefallModel, planner } from "./planner.js";
import { ownScreen } from "./secondfire-engine.js";

/** Model calls one yes may spend, in all the sessions of the job. */
const CALLS = 200;
/** Sessions that may start over in a row because the page moved before anything was pressed. */
const RESTARTS = 3;
const command = "freefall_pilot" as const;
/** Every request but the sites, which the permission itself adds. */
type Request = PilotPageCommand extends infer One
  ? One extends { sites: unknown }
    ? Omit<One, "sites">
    : One
  : never;
const STOPPED = {
  freefall_stopped: "closed",
  freefall_page_asks: "site_asks",
  freefall_window: "window",
  freefall_unwatched: "tabs",
} as const;
/** How Freefall says a job ended. Any other word of its own means that it gave up. */
const ENDED = new Map<string, PilotEnding>([
  ["done", "done"],
  ["asked", "asked"],
  ["timeout", "time"],
]);

const PacketSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("capture") }),
  z.object({
    status: z.enum(["gesture", "ask"]),
    gestures: z.array(PilotGestureSchema).min(1).max(2),
    revision: z.string(),
  }),
  z.object({ status: z.literal("finished"), ending: z.string(), said: z.string() }),
  z.object({ status: z.literal("stopped") }),
]);
type Target = NonNullable<Extract<PilotPageReply, { ok: true }>["target"]>;

/** The job cannot go on. Thrown from wherever that is found out, so nothing after it runs. */
class PilotStopped extends Error {
  constructor(readonly ending: PilotEnding) {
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
  | { ending: PilotEnding; said?: string };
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
function said(gesture: PilotGesture, { facts, site }: Target) {
  const whole = pilotTargetName(facts);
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
const besides = (aside: string[] = []) =>
  aside.length
    ? `, and what the page then tried to send to ${aside.map(pilotSite).join(", ")} was stopped`
    : "";

/** A gesture as the person will be asked about it. */
function stepOf(
  gesture: PilotGesture,
  { facts, seal, site, pin }: Target & { pin: string },
  reason: PilotStep["reason"],
  held?: string,
): PilotStep {
  const name = pilotTargetName(facts);
  const leads = held && held !== site ? held : facts.leads;
  return {
    gesture,
    seal,
    pin,
    site,
    reason,
    submits: reason === "sends" || inForm(gesture, facts),
    role: facts.role,
    // Longer only where nothing in it was a reason to ask: the judge refuses the others.
    name: name.length > PILOT_NAME_MAX ? `${name.slice(0, PILOT_NAME_MAX - 1)}…` : name,
    ...(leads && { leads }),
    ...(facts.link?.to === "download" && { downloads: true }),
  };
}

/** The bot's page, for one stretch of a job with nobody waiting on a card. */
export async function pilotPage({ ctx, computer, id }: Job) {
  const { prisma } = ctx.deps;
  const run = { ...ctx.run, id: ctx.runId };
  const first = await ownScreen(ctx, computer, null);
  if (!first) throw new PilotStopped("closed");
  const scope = JSON.stringify(first);
  let clock: number | undefined;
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
  /** One request to the page. Undefined when the page is not the one that was looked at. */
  const send = async (request: Request, signal: AbortSignal) => {
    const { sites } = await live(request.op === "report");
    signal.throwIfAborted();
    const acts = request.op === "act" || request.op === "open";
    let reply: PilotPageReply;
    try {
      reply = PilotPageReplySchema.parse(
        await ctx.deps.sandbox.pageBrowser!(
          computer,
          {
            ...request,
            ...(request.op !== "open" && { sites }),
            ...(clock && { since: clock }),
          } as PilotPageCommand,
          { ...ctx.context, signal },
        ),
      );
    } catch {
      // Cut off by Stop, the clock or the connection: the press may have left already.
      if (acts) throw new PilotStopped("uncertain");
      signal.throwIfAborted();
      throw new PilotStopped("closed");
    }
    if ("stopped" in reply) {
      if (reply.uncertain) throw new PilotStopped("uncertain");
      throw new PilotStopped(STOPPED[reply.error]);
    }
    clock = reply.clock;
    if (reply.ok) return reply;
    if (reply.error === "freefall_elsewhere") {
      if (sites.length >= PILOT_SITES_MAX) throw new PilotStopped("sites");
      throw new PilotElsewhere(reply.site);
    }
  };
  const note = (step: PilotWorkStep) => notePilotWork(prisma, ctx.runId, id, { step });
  return { live, send, note };
}
type Page = Awaited<ReturnType<typeof pilotPage>>;

/** The site in front of the bot's screen, for the card that asks about a job there. */
export async function frontSite(ctx: RunContext, computer: ComputerRef) {
  const reply = PilotPageReplySchema.safeParse(
    await ctx.deps.sandbox.pageBrowser!(computer, { command, op: "where" }, ctx.context),
  );
  return reply.data?.ok ? reply.data.site : undefined;
}

/** What an approved site says at the end, also once the ten minutes are over. Never another one. */
export async function finalPage(page: Page, signal: AbortSignal) {
  try {
    return (await page.send({ command, op: "report" }, signal))?.page;
  } catch (error) {
    if (error instanceof PilotElsewhere) return { elsewhere: pilotSite(error.site) };
    if (error instanceof PilotStopped) return;
    throw error;
  }
}

/** Passwords, codes and cards never pass through Pilot, not even when the model already has them. */
const unwritable = (ctx: RunContext, gesture: PilotGesture) =>
  gesture.kind === "type" &&
  (hasCardNumber(gesture.text) ||
    containsSecret(gesture.text, [...ctx.secrets, ...(ctx.state.locationSecrets ?? [])]));

/** Opens the page the person approved together with the job. */
export async function openPilotPage(page: Page, url: string, signal: AbortSignal) {
  if (!(await page.send({ command, op: "open", url }, signal))) throw new PilotStopped("engine");
  await page.note({ what: `opened ${JSON.stringify(url)}` });
}

/**
 * What the page tried to send without a yes was stopped. A person can allow the same gesture again,
 * now knowing that it sends, only where the page is still what it was before.
 */
async function askHeld(
  page: Page,
  gesture: PilotGesture,
  seal: string,
  site: string | undefined,
  signal: AbortSignal,
) {
  const target = (await page.send({ command, op: "check", gesture, pin: true }, signal))?.target;
  if (!target?.pin || target.seal !== seal) throw new PilotStopped("held");
  return stepOf(gesture, { ...target, pin: target.pin }, "sends", site);
}

/**
 * The one gesture a person allowed, on the very page they were asked about. False when anything
 * of it changed meanwhile: then nothing is pressed, and only a new card can allow it. A new step
 * when it tried to send a form nobody had told the person about.
 */
export async function pressApproved(
  page: Page,
  step: PilotStep,
  expiresAt: number,
  signal: AbortSignal,
) {
  const { gesture, seal, pin, submits } = step;
  const leads = step.leads && step.leads !== "null" ? { leads: step.leads } : {};
  const reply = await page.send(
    { command, op: "act", gesture, seal, pin, submits, ...leads, expiresAt },
    signal,
  );
  if (!reply) return false;
  const facts = { role: step.role, text: step.name, words: [] };
  const what = said(gesture, { facts, seal, site: step.site }) + besides(reply.aside);
  if (reply.done === "held") return askHeld(page, gesture, seal, reply.site, signal);
  // Only part of a press the person allowed reached the page. What it did is for them to see.
  if (reply.done !== "done") throw new PilotStopped("uncertain");
  await page.note({ what: `${what}, allowed by the person` });
  return true;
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
  const task = pilotTask(
    work.task,
    steps.filter((step) => !step.changed).map((step) => step.what),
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
        return { ending: ENDED.get(packet.ending) ?? "engine", said: packet.said };
      }
      if (packet.status === "capture") {
        const view = await look();
        if (!view) return;
        send({ view });
        continue;
      }
      const { gestures, revision } = packet;
      const outcome = await perform(gestures, revision, packet.status === "ask");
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
  async function perform(gestures: PilotGesture[], revision: string, asked: boolean) {
    for (const [index, gesture] of gestures.entries()) {
      if (unwritable(ctx, gesture)) throw new PilotStopped("person");
      const reply = await page.send({ command, op: "check", gesture, revision }, signal);
      if (!reply?.target) return asked ? "again" : "stale_target";
      const { facts, seal } = reply.target;
      const verdict = pilotVerdict(gesture, facts);
      if (verdict === "person") throw new PilotStopped("person");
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
        return { ask: stepOf(gesture, { ...target, pin: target.pin }, reason), expiresAt };
      }
      const pressed = await page.send(
        { command, op: "act", gesture, seal, revision, submits: false, expiresAt },
        signal,
      );
      if (!pressed) return asked ? "again" : "stale_target";
      const what = said(gesture, reply.target) + besides(pressed.aside);
      if (pressed.done === "held") {
        await page.note({ what: `${what}. What it then tried to send was stopped` });
        return { ask: await askHeld(page, gesture, seal, pressed.site, signal), expiresAt };
      }
      // Half a gesture may have done anything. Going on would hide it from the person.
      if (pressed.done !== "done") throw new PilotStopped("uncertain");
      if (gesture.kind !== "scroll" || pressed.aside) await page.note({ what });
      await page.live();
    }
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
export const changedTwice = (steps: PilotWorkStep[]) =>
  steps.length > 1 && steps.slice(-2).every((step) => step.changed);
