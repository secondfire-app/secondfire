import {
  FREEFALL_DESKTOP_SITE,
  FreefallDesktopCompany,
  FreefallNavigationSettings,
  FreefallScreenSettings,
  FreefallTargetSchema,
} from "@rakazo/contracts";
import { isFreefallEnabled, isSecondfirePilot } from "@rakazo/core";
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

/**
 * The saved choices that hold: the bot is active and its owner is not a guest, who may not have
 * Pilot on.
 */
const choices = Prisma.sql`secondfire_pilot_bots p
  JOIN bots b ON b.id = p.bot_id AND b."spaceId" = p.space_id AND b."archivedAt" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM space_members s
      JOIN member o ON o."organizationId" = s."organizationId" AND o."userId" = s."userId"
      WHERE s."spaceId" = p.space_id AND s."userId" = b."userId" AND o.role = ${GUEST_ROLE})`;

/**
 * Whether Pilot's rules hold for this bot or run: Pilot is on for the bot, the run began as a
 * Pilot run, or the server lists name the bot. A bot nobody turned on keeps its normal tools.
 * A run that began as a Pilot run stays one until it ends, even once Pilot is off or no longer
 * offered: it never goes on with the normal tools. It says nothing on whether Pilot may act:
 * that is `pilotOn`.
 */
export async function underPilot(db: Reader, run: Runner) {
  const found = enabledForBot(run) || (isSecondfirePilot() && (await pilotRow(db, run)));
  if (found) ruled.add(run);
  else ruled.delete(run);
  return found;
}

async function pilotRow(db: Reader, { id, spaceId, botId }: Runner) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT 1 FROM secondfire_pilot_runs WHERE run_id = ${id ?? null}
    UNION ALL
    SELECT 1 FROM ${choices}
    WHERE ${isFreefallEnabled()} AND p.space_id = ${spaceId} AND p.bot_id = ${botId}
    LIMIT 1`;
  return rows.length > 0;
}

/**
 * Marks a run as a Pilot run as it starts, before it can use any tool: Pilot is on for its bot,
 * or it helps a run that began as one. In order with turning Pilot off, which stops every run
 * marked before it and every run that has not started. It has no computer until it uses one.
 */
export async function beginPilotRun(
  db: Reader & Pick<PrismaClient, "$transaction">,
  run: Owner & { id: string; delegatedFromRunId?: string | null },
) {
  const parent = run.delegatedFromRunId ?? null;
  const { id, spaceId, userId, botId } = run;
  if (!isSecondfirePilot() || !(await pilotRow(db, { ...run, id: parent ?? undefined }))) return;
  await db.$transaction(async (tx) => {
    if (!(await lockPilot(tx, run, "start"))) return;
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_runs (run_id, space_id, user_id, bot_id, computer_id, computer, boot)
      SELECT ${id}, ${spaceId}, ${userId}, ${botId}, '', '{}'::jsonb, ''
      WHERE EXISTS (SELECT 1 FROM ${choices}
          WHERE ${isFreefallEnabled()} AND p.space_id = ${spaceId} AND p.bot_id = ${botId})
        OR EXISTS (SELECT 1 FROM secondfire_pilot_runs WHERE run_id = ${parent})
      ON CONFLICT (run_id) DO NOTHING`;
  });
}

/** What `underPilot` last answered for this run, read again before each of its tools. */
export function knownUnderPilot(run: Runner, env: NodeJS.ProcessEnv = process.env) {
  return enabledForBot(run, env) || (isSecondfirePilot(env) && ruled.has(run));
}

// A bot runs Pilot only while the installation offers it, someone turned it on, the bot is
// still active, its owner is not a guest and the run's person still belongs here. Each time
// Pilot is turned on, or someone new receives the screen, it gets a new activation: a unique
// id, then the keys of the receivers accepted with it.
export async function pilotActivation(db: Reader, run: Runner) {
  if (!isFreefallEnabled()) return null;
  const userId = run.userId ?? null;
  const [row] = await db.$queryRaw<{ activation: string; created_at: Date }[]>`
    SELECT p.activation, p.created_at FROM ${choices}
    WHERE p.space_id = ${run.spaceId} AND p.bot_id = ${run.botId}
      AND (${userId}::text IS NULL OR EXISTS (
        SELECT 1 FROM space_members m WHERE m."spaceId" = p.space_id AND m."userId" = ${userId}::text
      ))
  `;
  return row
    ? { id: row.activation, since: row.created_at, told: row.activation.split(" ").slice(1) }
    : null;
}

export async function pilotOn(db: Reader, run: Runner) {
  return Boolean(await pilotActivation(db, run));
}

// Scheduled checks of a listed bot read its computer only while Pilot is on.
export async function pilotWatchAllowed(db: Reader, routine: Runner) {
  return !enabledForBot(routine) || pilotOn(db, routine);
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

// Ties a confirmation card to the activation it was asked under.
export async function rememberPilotConfirmation(
  db: Pick<Prisma.TransactionClient, "$executeRaw">,
  run: Runner,
  effectId: string,
) {
  if (!isFreefallEnabled()) return;
  await db.$executeRaw`
    INSERT INTO secondfire_pilot_confirmations (effect_id, space_id, bot_id, activation)
    SELECT ${effectId}, p.space_id, p.bot_id, p.activation FROM secondfire_pilot_bots p
    WHERE p.space_id = ${run.spaceId} AND p.bot_id = ${run.botId}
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
