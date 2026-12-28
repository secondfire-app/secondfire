import {
  FREEFALL_DESKTOP_SITE,
  FreefallDesktopCompany,
  FreefallNavigationSettings,
  FreefallScreenSettings,
  FreefallTargetSchema,
} from "@secondfire/contracts";
import { isFreefallEnabled, isSecondfirePilot } from "@secondfire/core";
import { z } from "zod";
import { GUEST_ROLE } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { computerScopeKey } from "./computers.js";

const id = z
  .string()
  .min(1)
  .refine((value) => value === value.trim());
const Assignment = z.looseObject({ spaceId: id, botId: id });
const Settings = z.array(Assignment).max(256);
const Enrollment = FreefallTargetSchema.pick({ site: true, company: true })
  .extend({
    spaceId: id,
    userId: id,
    botId: id,
    deviceId: id.max(64).optional(),
    navigation: FreefallNavigationSettings.optional(),
    screen: FreefallScreenSettings.optional(),
  })
  .refine(
    (value) =>
      !value.screen || (!value.navigation && !value.deviceId && value.site.startsWith("https://")),
  )
  .refine((value) => !value.navigation || !value.deviceId)
  .refine(
    (value) =>
      !value.deviceId ||
      (value.site === FREEFALL_DESKTOP_SITE &&
        FreefallDesktopCompany.safeParse(value.company).success),
  );

export type Owner = { spaceId: string; userId: string; botId: string };

// First identify the affected bots. A bad field on one identifiable row must
// not disable unrelated computers. Unknown ownership cannot safely fall back.
export function assignments(setting = process.env.SECONDFIRE_FREEFALL_TARGETS) {
  if (!setting) return [];
  try {
    return Settings.parse(JSON.parse(setting));
  } catch {
    return null;
  }
}

// Bots named in the server lists, kept for trials with a fixed site or screens. They are
// always under Pilot's rules. Any other bot comes under them only once someone turns
// Pilot on: ask `underPilot`. Selection covers every caller of the bot.
export function enabledForBot(
  bot: Pick<Owner, "spaceId" | "botId">,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (!isFreefallEnabled(env)) return false;
  const matches = (entry: Pick<Owner, "spaceId" | "botId">) =>
    entry.spaceId === bot.spaceId && entry.botId === bot.botId;
  return Boolean(
    assignments(env.SECONDFIRE_FREEFALL_TARGETS ?? "")?.some(matches) ||
      assignments(env.SECONDFIRE_FREEFALL_BOTS ?? "")?.some(matches),
  );
}

type Runner = Pick<Owner, "spaceId" | "botId"> & { id?: string; userId?: string | null };
type Reader = Pick<Prisma.TransactionClient, "$queryRaw">;

/** Runs last found under Pilot's rules, for the callers that cannot wait for the answer. */
const ruled = new WeakSet<object>();

/** Whether someone is a guest of a space. */
const guestOf = (spaceId: Prisma.Sql, userId: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM space_members s
  JOIN member o ON o."organizationId" = s."organizationId" AND o."userId" = s."userId"
  WHERE s."spaceId" = ${spaceId} AND s."userId" = ${userId} AND o.role = ${GUEST_ROLE})`;

/**
 * The saved choices that hold: the bot is active and its owner is not a guest, who may not have
 * Pilot on.
 */
const choices = Prisma.sql`secondfire_pilot_bots p
  JOIN bots b ON b.id = p.bot_id AND b."spaceId" = p.space_id AND b."archivedAt" IS NULL
    AND NOT ${guestOf(Prisma.sql`p.space_id`, Prisma.sql`b."userId"`)}`;

/**
 * The rows written as a run started. A bot in the server lists also leaves a row when it starts
 * its computer with Pilot off, so that Stop reaches it: that run is not a Pilot run.
 */
const writtenAtStart = Prisma.sql`NOT computer ? 'listed'`;

/**
 * Whether a run `r` that starts now is a Pilot run: Pilot is on for its bot and whoever asked is
 * not a guest, or it helps a run that is one. Asked once, as the run starts, and never again:
 * from then on only its row in `secondfire_pilot_runs` says it.
 */
export const startsWithPilot = () => Prisma.sql`(
  EXISTS (SELECT 1 FROM ${choices}
    WHERE ${isFreefallEnabled()} AND p.space_id = r."spaceId" AND p.bot_id = r."botId"
      AND NOT ${guestOf(Prisma.sql`r."spaceId"`, Prisma.sql`r."userId"`)})
  OR EXISTS (SELECT 1 FROM secondfire_pilot_runs h
    WHERE h.run_id = r."delegatedFromRunId" AND ${writtenAtStart}))`;

/**
 * Whether a run is a Pilot run, by the row written as it started and nothing else. Never by what
 * Pilot is now: once Pilot went off, or its person became a guest, the run is one that may do
 * nothing, not a normal one. When this cannot be read it throws, so the caller starts nothing.
 */
export async function beganWithPilot(db: Reader, run: { id: string }) {
  const [row] = await db.$queryRaw<{ began: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM secondfire_pilot_runs r WHERE r.run_id = ${run.id} AND ${writtenAtStart}
    ) AS began`;
  return Boolean(row?.began);
}

/** Marks these runs, which have not started, as Pilot runs. They have no computer until they use one. */
export const markPilotRuns = (
  db: Pick<Prisma.TransactionClient, "$executeRaw">,
  which: Prisma.Sql,
) =>
  db.$executeRaw`
    INSERT INTO secondfire_pilot_runs (run_id, space_id, user_id, bot_id, computer_id, computer, boot)
    SELECT r.id, r."spaceId", r."userId", r."botId", '', '{}'::jsonb, '' FROM runs r
    WHERE ${which} AND r."startedAt" IS NULL AND ${startsWithPilot()}
    ON CONFLICT (run_id) DO NOTHING`;

/**
 * Whether Pilot's rules hold: for a run, it began as a Pilot run; for a bot, Pilot is on. Either
 * way when the server lists name the bot. A run stays what it began as until it ends, whatever
 * happens to Pilot meanwhile. It says nothing on whether Pilot may act: that is `pilotOn`.
 */
export async function underPilot(db: Reader, run: Runner) {
  const found = enabledForBot(run) || (isSecondfirePilot() && (await pilotRow(db, run)));
  if (found) ruled.add(run);
  else ruled.delete(run);
  return found;
}

async function pilotRow(db: Reader, { id, spaceId, botId }: Runner) {
  const rows = id
    ? await db.$queryRaw<unknown[]>`SELECT 1 FROM secondfire_pilot_runs WHERE run_id = ${id}`
    : await db.$queryRaw<unknown[]>`
        SELECT 1 FROM ${choices}
        WHERE ${isFreefallEnabled()} AND p.space_id = ${spaceId} AND p.bot_id = ${botId}`;
  return rows.length > 0;
}

/**
 * Why a run may not use its bot's computer, not even to look: it is a Pilot run and Pilot no
 * longer holds for it, or Pilot is on and the run did not begin with it, so nobody was asked about
 * who receives the screen.
 */
export async function pilotClosedTo(
  db: Reader,
  { id, spaceId, userId, botId }: Runner & { id: string },
): Promise<"guest" | "later" | "off" | null> {
  if (!isFreefallEnabled()) return null;
  const run = { id, spaceId, userId, botId };
  if (await beganWithPilot(db, run)) return (await pilotOn(db, run)) ? null : "off";
  const [row] = await db.$queryRaw<{ guest: boolean }[]>`
    SELECT ${guestOf(Prisma.sql`p.space_id`, Prisma.sql`${userId ?? null}`)} AS guest FROM ${choices}
    WHERE p.space_id = ${spaceId} AND p.bot_id = ${botId}`;
  return row ? (row.guest ? "guest" : "later") : null;
}

type StartingRun = Pick<Owner, "spaceId" | "botId"> & {
  id: string;
  delegatedFromRunId?: string | null;
};

/**
 * Whether a run would begin as a Pilot run now. Its claim must not write its start then: only a run
 * without one is marked, and Pilot going off stops only the marked and those without a start.
 */
export async function wouldBeginWithPilot(db: Reader, run: StartingRun) {
  // What helps a Pilot run is one too, even where the installation stopped offering Pilot.
  if (!isSecondfirePilot() && !run.delegatedFromRunId) return false;
  const found = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM runs r WHERE r.id = ${run.id} AND ${startsWithPilot()}`;
  return found.length > 0;
}

/**
 * Decides whether a run is a Pilot run as it starts, before it can use any tool. In order with
 * turning Pilot off, which stops every run marked before it and those that would be next.
 */
export async function beginPilotRun(
  db: Reader & Pick<PrismaClient, "$transaction">,
  run: StartingRun,
) {
  if (!(await wouldBeginWithPilot(db, run))) return;
  await db.$transaction(async (tx) => {
    if (await lockPilot(tx, run, "start")) await markPilotRuns(tx, Prisma.sql`r.id = ${run.id}`);
  });
}

/** What `underPilot` last answered for this run, read again before each of its tools. */
export function knownUnderPilot(run: Runner, env: NodeJS.ProcessEnv = process.env) {
  return enabledForBot(run, env) || (isSecondfirePilot(env) && ruled.has(run));
}

// A bot runs Pilot only while the installation offers it, someone turned it on, the bot is
// still active, its owner is not a guest and the run's person still belongs here and is not one.
// A run runs it only if it also began with it. Each time
// Pilot is turned on, or someone new receives the screen, it gets a new activation: a unique
// id, then the keys of the receivers accepted with it.
export async function pilotActivation(db: Reader, run: Runner) {
  if (!isFreefallEnabled()) return null;
  const userId = run.userId ?? null;
  const id = run.id ?? null;
  const [row] = await db.$queryRaw<{ activation: string; created_at: Date }[]>`
    SELECT p.activation, p.created_at FROM ${choices}
    WHERE p.space_id = ${run.spaceId} AND p.bot_id = ${run.botId}
      AND (${id}::text IS NULL OR EXISTS (
        SELECT 1 FROM secondfire_pilot_runs r WHERE r.run_id = ${id}::text AND ${writtenAtStart}))
      AND (${userId}::text IS NULL OR EXISTS (
        SELECT 1 FROM space_members m WHERE m."spaceId" = p.space_id AND m."userId" = ${userId}::text
      ) AND NOT ${guestOf(Prisma.sql`p.space_id`, Prisma.sql`${userId}::text`)})
  `;
  return row
    ? { id: row.activation, since: row.created_at, told: row.activation.split(" ").slice(1) }
    : null;
}

export async function pilotOn(db: Reader, run: Runner) {
  return Boolean(await pilotActivation(db, run));
}

// Scheduled checks of a listed bot read its computer only while Pilot is on, and a guest's
// checks of any bot only while it is off.
export async function pilotWatchAllowed(db: Reader, { spaceId, userId, botId }: Owner) {
  const bot = { spaceId, botId };
  if (await pilotOn(db, { ...bot, userId })) return true;
  return !enabledForBot(bot) && !(await pilotOn(db, bot));
}

// Turning Pilot on or off waits for answers in progress, and an answer waits for a
// switch in progress, so a permission is saved only under the activation it checked.
// Every path takes the bot row before Pilot, and nobody waits for the bot row while
// holding Pilot. An answer already holds its chat, which removing the bot waits for,
// so it never waits for the bot row: during a removal it gets no lock and grants nothing.
// A run starting on its computer holds nothing yet, so it waits for both.
export async function lockPilot(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  bot: Pick<Owner, "spaceId" | "botId">,
  mode: "switch" | "answer" | "start",
) {
  const { spaceId, botId } = bot;
  const key = `${spaceId}/${botId}`;
  const held =
    mode !== "answer"
      ? await tx.$queryRaw<unknown[]>`
          SELECT id FROM bots WHERE id = ${botId} AND "spaceId" = ${spaceId} FOR KEY SHARE
        `
      : await tx.$queryRaw<unknown[]>`
          SELECT id FROM bots WHERE id = ${botId} AND "spaceId" = ${spaceId} FOR KEY SHARE SKIP LOCKED
        `;
  if (!held.length) return false;
  if (mode === "switch")
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('secondfire_pilot'), hashtext(${key}))::text`;
  else
    await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtext('secondfire_pilot'), hashtext(${key}))::text`;
  return true;
}

// Ties a Pilot run's confirmation card to the activation it was asked under.
export async function rememberPilotConfirmation(
  db: Pick<Prisma.TransactionClient, "$executeRaw">,
  run: Runner & { id: string },
  effectId: string,
) {
  if (!isFreefallEnabled()) return;
  await db.$executeRaw`
    INSERT INTO secondfire_pilot_confirmations (effect_id, space_id, bot_id, activation)
    SELECT ${effectId}, p.space_id, p.bot_id, p.activation FROM secondfire_pilot_bots p
    WHERE p.space_id = ${run.spaceId} AND p.bot_id = ${run.botId}
      AND EXISTS (SELECT 1 FROM secondfire_pilot_runs r WHERE r.run_id = ${run.id})
    ON CONFLICT (effect_id) DO NOTHING
  `;
}

// A Pilot confirmation runs only under the activation it was asked in. Turning
// Pilot off, or off and on, invalidates it. A confirmation from before this
// activation is refused too.
export async function pilotConfirmationValid(
  db: Reader,
  run: Runner,
  effect: { id: string; createdAt?: Date },
) {
  const [record] = await db.$queryRaw<{ activation: string }[]>`
    SELECT activation FROM secondfire_pilot_confirmations WHERE effect_id = ${effect.id}
  `;
  if (!record && !(await underPilot(db, run))) return true;
  const current = await pilotActivation(db, run);
  if (record) return current?.id === record.activation;
  return Boolean(current && effect.createdAt && effect.createdAt >= current.since);
}

// A bot may have exactly one operator, company and application. A paired
// device also belongs to one assignment, even across spaces.
export function enrollment(
  owner: Owner,
  site?: string,
  setting = process.env.SECONDFIRE_FREEFALL_TARGETS,
) {
  const rows = assignments(setting);
  if (!rows) return false;
  const matches = rows.filter(
    (entry) => entry.spaceId === owner.spaceId && entry.botId === owner.botId,
  );
  if (!matches.length)
    return site && rows.some((entry) => !entry.deviceId && entry.site === site) ? false : undefined;
  const parsed = Enrollment.safeParse(matches[0]);
  if (matches.length !== 1 || !parsed.success || parsed.data.userId !== owner.userId) return false;
  const device = parsed.data.deviceId;
  if (device && rows.some((row) => row !== matches[0] && row.deviceId === device)) return false;
  return parsed.data;
}

export function reservedDevice(deviceId: string) {
  const rows = assignments();
  return !rows || rows.some((row) => row.deviceId === deviceId);
}

type Store = Pick<Prisma.TransactionClient, "computer">;

// An ordinary bot must prove it is on another computer before using the
// browser or a shell. Missing and retired assignments cannot grant access.
export async function unassignedComputer(db: Store, spaceId: string, id: string, homeKey?: string) {
  const rows = assignments();
  if (!rows) return false;
  const ids = rows.filter((entry) => entry.spaceId === spaceId).map((entry) => entry.botId);
  if (!ids.length) return true;
  return Boolean(
    await db.computer.findFirst({
      where: {
        id,
        spaceId,
        homeKey: { equals: homeKey, notIn: ids },
        bots: { none: { id: { in: ids } } },
        OR: [{ memberBotId: null }, { memberBotId: { notIn: ids } }],
      },
      select: { id: true },
    }),
  );
}

// A team computer remains shared even if it happens to have only one bot today.
// An exclusive home must also have exactly one current, non-switching assignment.
export function privateComputer(owner: Owner, id: string, kind = "docker") {
  const { spaceId, botId } = owner;
  return {
    id,
    spaceId,
    userId: owner.userId,
    kind,
    scope: "dedicated",
    scopeKey: computerScopeKey({ ...owner, mode: "dedicated" }),
    homeKey: botId,
    memberBotId: null,
    bots: {
      some: {
        id: botId,
        spaceId,
        userId: owner.userId,
        archivedAt: null,
        computerSwitching: false,
      },
      none: { id: { not: botId } },
    },
  };
}

export async function isPrivateComputer(db: Store, owner: Owner, id: string, kind?: string) {
  return Boolean(
    await db.computer.findUnique({
      where: privateComputer(owner, id, kind),
      select: { id: true },
    }),
  );
}

/**
 * Whether a bot's computer is private to it, whoever's run asks: on a shared bot the computer
 * is its owner's, and any member may start work on it.
 */
export async function isBotOwnComputer(
  db: Store & Pick<Prisma.TransactionClient, "bot">,
  bot: Pick<Owner, "spaceId" | "botId">,
  id: string,
  kind?: string,
) {
  const { spaceId, botId } = bot;
  const owner = await db.bot.findFirst({
    where: { id: botId, spaceId },
    select: { userId: true },
  });
  return Boolean(owner && (await isPrivateComputer(db, { spaceId, botId, ...owner }, id, kind)));
}
