import type { PilotFile, PilotPlan, PilotWork } from "@secondfire/contracts";
import {
  PILOT_FILES_FOLDER,
  PilotPlanSchema,
  PilotWorkSchema,
  pilotSite,
} from "@secondfire/contracts";
import {
  containsSecret,
  freefallUserRun,
  hasCardNumber,
  isRecord,
  redactSecrets,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
} from "@secondfire/core";
import type { PilotWorkStep, PrismaClient } from "@secondfire/db";
import {
  endPilotWork,
  freefallAccess,
  inOwnBrowser,
  pilotKeysStay,
  pilotWorkSteps,
} from "@secondfire/db";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import type { ToolCall } from "../run-tool-gate.js";
import type { ToolRequest } from "../run-tool-request.js";
import { modelRefusal } from "./lent-model.js";
import { startPilotBrowser } from "./pilot-browser.js";
import {
  closePilotJob,
  endPilotJob,
  pilotEndNotes,
  pilotHasScreen,
  tellAgain,
} from "./pilot-end.js";
import type { PilotOutcome, Seen } from "./pilot-session.js";
import {
  changedTwice,
  finalPage,
  openAfterPerson,
  openPilotPage,
  pilotDoubt,
  pilotElsewhere,
  pilotEnding,
  pilotPage,
  pressApproved,
  secretsOf,
  workAlone,
} from "./pilot-session.js";
import { afterPerson, personTurn, takeBack } from "./pilot-turn.js";
import type { PilotEnding } from "./pilot-work.prompt.js";
import {
  PILOT_ARGUMENTS,
  PILOT_ENDINGS,
  PILOT_FILES,
  PILOT_KEYS,
  PILOT_LOGINS,
  PILOT_MISSING,
  PILOT_NEEDS_URL,
  PILOT_OPENED,
  PILOT_REPORT,
  PILOT_SLOW,
  PILOT_STOPPED,
  PILOT_TURN,
  PILOT_UNAVAILABLE,
  PILOT_WAITS,
  PILOT_WORKING,
  pilotQuestion,
} from "./pilot-work.prompt.js";
import { ownScreen } from "./secondfire-engine.js";

// Model JSON cannot supply this marker. Only the server may ask for a card of a job.
export const pilotCardStep = Symbol("pilotCardStep");
type Ask = (args: Record<string, unknown>) => Promise<unknown>;

type WorkRun = {
  run: freefallAccess.Owner & { trigger: string };
  thread: Parameters<typeof freefallUserRun>[2];
  source: { ownerStartedRun: boolean; messagingChannelRun: boolean; channelId?: string };
  computer: { kind?: string; pageBrowserAllowed: boolean };
  tools: { disabled: ReadonlySet<string> };
};

/** Whether this is a run Pilot may work alone in: its person's own, in their private chat. */
function pilotWorkRun({ run, thread, source, computer, tools }: WorkRun) {
  return (
    source.ownerStartedRun &&
    !source.messagingChannelRun &&
    freefallUserRun(run.trigger, true, thread, source.channelId, null) &&
    computer.kind === "docker" &&
    computer.pageBrowserAllowed &&
    // Whoever took the browser from this bot did not mean to leave it to Pilot.
    !tools.disabled.has("browser_act") &&
    // A bot tied to one company and site keeps to the steps set for it.
    freefallAccess.enrollment(run) === undefined
  );
}

/** Whether to offer the tool. Every call checks again. */
export const pilotWorkOffered = async (
  prisma: PrismaClient,
  parts: WorkRun & { run: { id: string } },
) => pilotWorkRun(parts) && (await freefallAccess.pilotOn(prisma, parts.run));

/**
 * A new call of the bot: nothing runs before the person's yes, so it only becomes the card of the
 * job. A call that already has its yes, or that the server made for a card, goes on to the gate.
 */
export function pilotRoute(ctx: RunContext, request: ToolRequest, step: unknown, ask: Ask) {
  if (request.name !== "pilot_work" || request.approvedEffectKey || step === pilotCardStep) return;
  return propose(ctx, request, ask);
}

/** Why no other job starts in this run. The person may have skipped only the sign-in. */
function closedBy({ request, result }: { request: unknown; result: unknown }) {
  const { data: plan } = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  if (!plan?.signIn) return PILOT_ENDINGS.denied;
  return isRecord(result) && result.expired === true ? PILOT_TURN.expired : PILOT_TURN.skipped;
}

async function propose(ctx: RunContext, request: ToolRequest, ask: Ask) {
  const work = PilotWorkSchema.safeParse(request.args);
  if (!work.success) return refusal("pilot_work_arguments", PILOT_ARGUMENTS);
  if (!pilotWorkRun(ctx) || !ctx.deps.sandbox.pageBrowser)
    return refusal("pilot_work_unavailable", PILOT_UNAVAILABLE);
  if (containsSecret(work.data, ctx.secrets) || hasCardNumber(work.data.task))
    return refusal("pilot_work_secret", PILOT_ENDINGS.person);
  const refused = modelRefusal(ctx);
  if (refused) return refused;
  // A no, or an action nobody knows the end of, closes this kind of work for the whole run.
  const closed = await ctx.deps.prisma.externalEffect.findFirst({
    where: {
      runId: ctx.runId,
      spaceId: ctx.run.spaceId,
      kind: request.name,
      OR: [
        { status: { in: ["denied", "executing", "uncertain"] } },
        { result: { path: ["uncertain"], equals: true } },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: { request: true, result: true },
  });
  if (closed) return { ...refusal("pilot_work_closed", closedBy(closed)), ...(await also(ctx)) };
  // The yes is for one site, and the card shows it. Pilot's own browser is empty until it opens that.
  const { url } = work.data;
  if (!url) return refusal("pilot_work_site", PILOT_NEEDS_URL);
  if (!(await ctx.deps.prisma.$transaction(pilotKeysStay)))
    return refusal("pilot_work_keys", PILOT_KEYS);
  if (await pilotHasScreen(ctx, ctx.runId)) return refusal("pilot_work_busy", PILOT_WORKING);
  const computer = await ctx.computer.get("tool", request.name);
  const boot = ctx.context.pilotBoot;
  if (!boot || !(await ownScreen(ctx, computer, null)))
    return refusal("pilot_work_closed", PILOT_ENDINGS.closed);
  const pilot: PilotPlan = {
    computerId: ctx.computer.stored.id,
    boot: inOwnBrowser(boot),
    expiresAt: Date.now() + SECONDFIRE_FREEFALL_EXPIRY_MS,
    site: new URL(url).origin,
  };
  return ask({ ...work.data, pilot });
}

/** The approved work of a call, exactly as the server recorded it for the card. */
function approvedPlan(
  ctx: RunContext,
  call: ToolCall,
): { id: string; work: PilotWork; plan: PilotPlan } | undefined {
  const effect = call.applied?.effect;
  // Only a card a person said yes to. No saved rule, reviewer or setting can stand for it.
  if (
    effect?.status !== "approved" ||
    !call.claimedEffect ||
    call.bypassApproval ||
    effect.kind !== call.name ||
    effect.runId !== ctx.runId ||
    effect.spaceId !== ctx.run.spaceId ||
    !isRecord(effect.request)
  )
    return;
  const { pilot, ...given } = effect.request;
  const work = PilotWorkSchema.safeParse(given);
  const plan = PilotPlanSchema.safeParse(pilot);
  if (work.success && plan.success) return { id: effect.id, work: work.data, plan: plan.data };
}

/**
 * Runs what one card allowed, then goes on with the job. The first card allows the job. A later
 * one allows its gesture, or one more site, and the job goes on only inside the ten minutes of the
 * first.
 */
export async function pilotWork(
  ctx: RunContext,
  call: ToolCall,
  { ask, look }: { ask: Ask; look: () => Promise<unknown> },
) {
  const approved = approvedPlan(ctx, call);
  const { prisma } = ctx.deps;
  if (!approved) {
    await endPilotWork(prisma, [ctx.runId]);
    return call.finish(refusal("pilot_work_closed", PILOT_ENDINGS.closed));
  }
  const { id, work, plan } = approved;
  const job = plan.job ?? id;
  const waits = Boolean(plan.step?.hand);
  /** The browser of the job is still the one that its person had to themselves. */
  let theirs = Boolean(plan.signIn);
  const end = (how: { files?: true } = {}) =>
    endPilotJob(
      ctx.deps,
      { ...ctx.run, id: ctx.runId },
      job,
      theirs ? { person: true } : { ...how, ...(waits && { card: { id } }) },
    );
  if (!pilotWorkRun(ctx) || !ctx.deps.sandbox.pageBrowser) {
    await end();
    return call.finish(refusal("pilot_work_closed", PILOT_ENDINGS.closed));
  }
  // Another task got its yes first. The computer never heard of this job, so there is nothing to close there.
  if (!plan.job && (await pilotHasScreen(ctx, ctx.runId))) {
    await closePilotJob(prisma, ctx.runId, job);
    return call.finish(refusal("pilot_work_busy", PILOT_WORKING));
  }
  let steps: PilotWorkStep[] = [];
  let outcome: PilotOutcome;
  let page: Awaited<ReturnType<typeof pilotPage>> | undefined;
  let expiresAt = 0;
  try {
    const refused = modelRefusal(ctx);
    if (refused) {
      await end();
      return await call.finish(refused);
    }
    const computer = await ctx.computer.get("tool", call.name);
    // A card from a version where Pilot worked in the bot's own browser names another start: that job is over.
    const start = inOwnBrowser(ctx.context.pilotBoot ?? "");
    if (plan.signIn) await takeBack(ctx, computer, job);
    const here = plan.computerId === ctx.computer.stored.id && plan.boot === start;
    // A person used the screen meanwhile: the bot looks before anything else.
    if (here && ctx.state.screen.turn.mustLook) await look();
    const task = { ctx, computer, id: job, work };
    const failed =
      here && !plan.job ? await startPilotBrowser(ctx, computer, id) : here ? undefined : "closed";
    const after = !failed && plan.signIn ? await afterPerson(task) : undefined;
    if (failed) outcome = { ending: failed };
    else if (after && "ending" in after) outcome = after;
    else {
      theirs = false;
      page = await pilotPage(task);
      const { left } = await page.live(waits);
      expiresAt = Date.now() + left;
      const { signal } = ctx.context;
      let changing = false;
      let again: Extract<PilotOutcome, { ask: unknown }> | undefined;
      if (plan.step) {
        const pressed = await pressApproved(
          page,
          { card: id, step: plan.step },
          waits ? plan.expiresAt : Math.min(plan.expiresAt, expiresAt),
          signal,
        );
        if (!pressed) {
          await page.note({ what: "changed", changed: true });
          changing = changedTwice((await page.live()).steps);
        } else if (pressed !== true) again = pressed;
      } else if (after) await openAfterPerson(page, work.url!, after.theirs, signal);
      else if (!plan.job) await openPilotPage(page, work.url ?? plan.site!, signal);
      if (again) outcome = again;
      else outcome = changing ? { ending: "changing" } : await workAlone(task, page);
    }
  } catch (error) {
    const ending = pilotEnding(error);
    const site = pilotElsewhere(error);
    if (!ending && !site) {
      // Stop, or a failure nobody foresaw: the effect stays claimed, so it is never repeated. After a Stop
      // the computer is off, and an attempt that was cut off is settled by the next one.
      if (ctx.context.signal.aborted) await endPilotWork(prisma, [ctx.runId]);
      else await end();
      throw error;
    }
    outcome = site ? { site, expiresAt } : { ending: ending!, what: pilotDoubt(error) };
  } finally {
    steps = await pilotWorkSteps(prisma, ctx.runId, job);
  }
  let seen: Seen = {};
  let ended: Awaited<ReturnType<typeof end>> | undefined;
  if ("ending" in outcome && page) {
    seen = await finalPage(page, ctx.context.signal);
    const turn = await personTurn(page, outcome, seen);
    if (turn) ({ outcome, ended } = { ended: undefined, ...turn });
  }
  if (!("ending" in outcome)) {
    const { expiresAt } = outcome;
    // Closed before the card exists: once asked, only the answer to it can press anything.
    if (
      !(await call.persistEffectResult({ ok: true, completed: steps.length, note: PILOT_WAITS }))
    ) {
      await end();
      return call.finish(report("uncertain", steps));
    }
    const pilot: PilotPlan = {
      computerId: plan.computerId,
      boot: plan.boot,
      expiresAt,
      job,
      ...("ask" in outcome
        ? { step: outcome.ask }
        : "signIn" in outcome
          ? { signIn: outcome.signIn }
          : { site: outcome.site }),
    };
    const answer = await ask({ ...work, pilot });
    // No card went out, so nobody can allow what this job still needs.
    if (!ctx.state.approval.pausePending) await end();
    return answer;
  }
  const { ending, act, what } = outcome;
  const said =
    ending === "asked"
      ? undefined
      : publishable(ctx, outcome.said, [work, steps.map((step) => step.what), seen.page]);
  ended ??= await end({ files: true });
  if (ending === "still") await tellAgain(ctx.deps, { ...ctx.run, id: ctx.runId });
  const { late, lateOpened, sure, none, leaked, files } = ended;
  if (late) keptLast(steps, lateOpened);
  // A job that ends before its first action has nothing to be sure of.
  const lost = leaked || !(sure || (none && !steps.length));
  const doubt = lost ? lastInDoubt(steps) : undefined;
  const unknown = [doubt?.what, what].filter(Boolean).join("; ");
  return call.finish({
    ...report(
      lost ? "uncertain" : ending,
      steps.filter((step) => step !== doubt),
    ),
    ...loginsOf(steps),
    ...(await also(ctx)),
    ...(unknown && { unknown }),
    ...(ending === "asked" && !lost && { ask: pilotQuestion(work.task, act) }),
    ...(said && { said }),
    ...(seen.page && { page: seen.page }),
    ...downloaded(ctx, files),
  });
}

const WORDS = /[\p{L}\p{N}]+(?:[.,:/@_-][\p{L}\p{N}]+)*/gu;
/**
 * What Freefall said, or nothing: its model reads every page on the way. No secret or card passes, nor
 * a number or a code that is not in `known`, what the report tells anyway.
 */
function publishable(ctx: RunContext, said = "", known: unknown[]) {
  if (hasCardNumber(said) || containsSecret(said, secretsOf(ctx))) return;
  const shown = JSON.stringify(known).replace(/\\+[nrt"]/g, " ");
  const told = new Set(shown.match(WORDS));
  const codes = (said.match(WORDS) ?? []).filter((word) => /\p{N}|\p{Lu}.*\p{Lu}/u.test(word));
  return codes.every((code) => told.has(code)) ? said : undefined;
}

/** Where the bot finds what the job downloaded. The names come from the site. */
function downloaded(ctx: RunContext, files: PilotFile[] = []) {
  if (!files.length) return {};
  const named = files.map((file) => ({ ...file, name: redactSecrets(file.name, ctx.secrets) }));
  const missing = named.flatMap(({ name, why }) =>
    why ? [{ name, why: PILOT_MISSING[why] }] : [],
  );
  const there = named.flatMap(({ name, why }) =>
    why ? [] : [`Downloads/${PILOT_FILES_FOLDER}/${name}`],
  );
  return {
    ...(there.length && { files: there }),
    ...(missing.length && { files_missing: missing }),
    about_files: PILOT_FILES,
  };
}

/** What was stopped after the last step had ended makes that step one nobody can call done. */
function keptLast(steps: PilotWorkStep[], opened?: true) {
  const last = steps.at(-1);
  if (last && !last.sent && !last.changed) last[opened ? "opened" : "kept"] = true;
}

/** When nobody knows how the job ended, nobody knows it of its last action either, unless that was told before. */
function lastInDoubt(steps: PilotWorkStep[]) {
  const last = steps.at(-1);
  const told = last && (last.sent || last.changed || last.kept || last.opened || last.refused);
  return told ? undefined : last;
}

async function also(ctx: RunContext) {
  const notes = await pilotEndNotes(ctx.deps, { ...ctx.run, id: ctx.runId });
  return notes.length ? { also: notes } : {};
}

/** What came of each saved login that left. None of them is told as done. */
function loginsOf(steps: PilotWorkStep[]) {
  const logins = steps.flatMap(({ login }) =>
    login?.came ? [{ site: pilotSite(login.site), came: login.came }] : [],
  );
  return logins.length ? { logins, about_logins: PILOT_LOGINS } : {};
}

function report(ending: PilotEnding, steps: PilotWorkStep[]) {
  const told = (which: (step: PilotWorkStep) => unknown) =>
    steps.filter(which).map((step) => step.what);
  const unsure = told((step) => step.kept);
  const opened = told((step) => step.opened && !step.kept);
  const slow = told((step) => step.slow);
  const refused = told((step) => step.refused);
  const whole = ending === "done" && !unsure.length && !opened.length && !slow.length;
  const stopped = unsure.length ? PILOT_STOPPED : opened.length ? PILOT_OPENED : PILOT_SLOW;
  return {
    ok: whole,
    ...(ending === "uncertain" && { uncertain: true, stopped: true }),
    ended: whole || ending !== "done" ? PILOT_ENDINGS[ending] : stopped,
    done: told(
      (step) =>
        !(step.changed || step.kept || step.opened || step.slow || step.refused) &&
        !step.login?.came,
    ),
    ...(refused.length && { refused }),
    ...(slow.length && {
      slow,
      ...((unsure.length || opened.length || ending !== "done") && { about_slow: PILOT_SLOW }),
    }),
    ...(unsure.length && { unsure, ...(ending !== "done" && { about_unsure: PILOT_STOPPED }) }),
    ...(opened.length && {
      opened,
      // An empty page has nothing more to say of its parts.
      ...((unsure.length || !["done", "empty"].includes(ending)) && {
        about_opened: PILOT_OPENED,
      }),
    }),
    next: PILOT_REPORT,
  };
}
