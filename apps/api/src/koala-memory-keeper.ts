import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { KOALA_KEEPER_GATEWAY_PURPOSE } from "@rakazo/adapters";
import type { KoalaKeeperFix, KoalaKeeperSheet } from "@rakazo/core";
import {
  KOALA_KEEPER_RULE_AFTER,
  KOALA_KEEPER_RULES,
  KoalaKeeperBudget,
  KoalaKeeperLibrary,
  koalaKeeperFindingKey,
  koalaKeeperFindings,
  koalaKeeperLoop,
  koalaKeeperMechanical,
  koalaKeeperReviewPrompt,
} from "@rakazo/core";
import type { KoalaKeeperRegisterFix, KoalaKeeperRunKind, PrismaClient } from "@rakazo/db";
import {
  claimKoalaKeeperRun,
  fileKoalaKeeperRequest,
  finishKoalaKeeperRun,
  getKoalaKeeperSettings,
  koalaKeeperMayManage,
  koalaKeeperPastFixes,
  koalaKeeperSheetAuthors,
  lastKoalaKeeperRunStart,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { MemoryFiles } from "./memory-files.js";

/**
 * Koala fork, custode della memoria. Every night it starts from the sheets changed since its last
 * run; on Sunday it reads them all. It fixes on its own only what is mechanical and certain, and
 * asks a person about content. It never deletes. It works as the person who turned it on, with no
 * practice in its scope, and every model call goes through Koala Gateway.
 */
export const KOALA_KEEPER_PURPOSE = KOALA_KEEPER_GATEWAY_PURPOSE;

export type KoalaKeeperModel = {
  provider: string;
  id: string;
  complete(prompt: { system: string; user: string }, signal: AbortSignal): Promise<string>;
};

export type KoalaKeeperLimits = {
  nightlyCalls: number;
  weeklyCalls: number;
  rounds: number;
  /** Sheets the model reviews in one round. */
  perRound: number;
  timeMs: number;
};
export const KOALA_KEEPER_LIMITS: KoalaKeeperLimits = {
  nightlyCalls: 40,
  weeklyCalls: 200,
  rounds: 6,
  perRound: 10,
  timeMs: 30 * 60_000,
};

export type KoalaKeeperDeps = {
  prisma: PrismaClient;
  /** The installation's memory of sheets: one directory for one space. */
  memorySheets: { directory: string; spaceId: string } | undefined;
  /** The cheapest admitted model the person has connected; null when there is none. */
  model: (scope: { userId: string; spaceId: string }) => Promise<KoalaKeeperModel | null>;
  limits?: Partial<KoalaKeeperLimits>;
  now?: () => Date;
};

type Asked = { kind: string; path: string };
type Document = KoalaKeeperSheet & { revision: string };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** The Rome calendar day and hour, which decide the nightly and the Sunday run. */
export function koalaKeeperRomeClock(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    sunday: parts.weekday === "Sun",
  };
}

async function documents(files: MemoryFiles): Promise<Document[]> {
  return (await files.documents()).map((document) => ({
    path: document.path,
    content: document.content,
    updatedAt: document.updatedAt,
    revision: document.revision,
  }));
}

function finding(kind: string, path: string): Asked {
  return { kind, path };
}

/**
 * One run for one space. Returns null when the keeper is off, the run of that day is already
 * taken, or another instance is doing it.
 */
export async function runKoalaMemoryKeeper(
  deps: KoalaKeeperDeps,
  input: { spaceId: string; kind: KoalaKeeperRunKind; runDate: string; signal?: AbortSignal },
) {
  const limits = { ...KOALA_KEEPER_LIMITS, ...deps.limits };
  const now = deps.now ?? (() => new Date());
  const settings = await runAsSystem("custode della memoria: interruttore", () =>
    getKoalaKeeperSettings(deps.prisma, { spaceId: input.spaceId, userId: "" }),
  );
  if (!settings.enabled || !settings.actorUserId) return null;
  const actor = settings.actorUserId;
  const runId = await claimKoalaKeeperRun(deps.prisma, {
    spaceId: input.spaceId,
    actorUserId: actor,
    kind: input.kind,
    runDate: input.runDate,
  });
  if (!runId) return null;
  const base = {
    rounds: 0,
    modelCalls: 0,
    model: null,
    looked: [],
    fixed: [],
    asked: [],
    broken: [],
  };
  // Background work: an empty practice scope, so no practice of any client is visible.
  const scope = { spaceId: input.spaceId, userId: actor, workPractices: [] as string[] };
  try {
    const allowed = await runAsTenant(scope, () => koalaKeeperMayManage(deps.prisma, scope));
    if (!allowed) {
      const result = {
        ...base,
        status: "stopped" as const,
        exit: null,
        reason: "Chi ha acceso il custode non è più proprietario o amministratore dello spazio.",
      };
      await finishKoalaKeeperRun(deps.prisma, runId, result);
      return { runId, ...result };
    }
    if (deps.memorySheets?.spaceId !== input.spaceId) {
      const result = {
        ...base,
        status: "finished" as const,
        exit: "goal" as const,
        reason: "Questo spazio non ha una memoria di fogli: non c'è nulla da custodire.",
      };
      await finishKoalaKeeperRun(deps.prisma, runId, result);
      return { runId, ...result };
    }
    const files = new MemoryFiles(deps.memorySheets.directory);
    const result = await runAsTenant(scope, () =>
      keep(deps, files, limits, now, { ...input, runId, actor }),
    );
    await finishKoalaKeeperRun(deps.prisma, runId, result);
    return { runId, ...result };
  } catch (error) {
    getLogger().error("memory keeper run failed", error);
    const result = {
      ...base,
      status: "failed" as const,
      exit: null,
      reason: "Il giro si è interrotto per un errore: riprova al prossimo giro.",
    };
    await finishKoalaKeeperRun(deps.prisma, runId, result).catch(() => undefined);
    return { runId, ...result };
  }
}

async function keep(
  deps: KoalaKeeperDeps,
  files: MemoryFiles,
  limits: KoalaKeeperLimits,
  now: () => Date,
  input: {
    spaceId: string;
    kind: KoalaKeeperRunKind;
    runDate: string;
    runId: string;
    actor: string;
    signal?: AbortSignal;
  },
) {
  const scope = { spaceId: input.spaceId, userId: input.actor };
  const started = now();
  const signal = AbortSignal.any(
    [input.signal, AbortSignal.timeout(limits.timeMs)].filter((value): value is AbortSignal =>
      Boolean(value),
    ),
  );
  let sheets = await documents(files);
  const since =
    input.kind === "weekly"
      ? null
      : ((await lastKoalaKeeperRunStart(deps.prisma, input.spaceId, input.runId)) ??
        new Date(started.getTime() - 24 * 60 * 60_000));
  const focusPaths =
    since === null
      ? sheets.map((sheet) => sheet.path)
      : sheets.filter((sheet) => new Date(sheet.updatedAt) > since).map((sheet) => sheet.path);
  const focus: ReadonlySet<string> | "all" = since === null ? "all" : new Set(focusPaths);
  const looked = new Set(focusPaths);
  const fixed: KoalaKeeperRegisterFix[] = [];
  const asked: Asked[] = [];
  const broken = new Map<string, { path: string; target: string }>();
  const authors = await koalaKeeperSheetAuthors(deps.prisma, input.spaceId, focusPaths);
  const model = focusPaths.length ? await deps.model(scope) : null;
  const budget = new KoalaKeeperBudget(
    model ? (input.kind === "weekly" ? limits.weeklyCalls : limits.nightlyCalls) : 0,
    started.getTime() + limits.timeMs,
    () => now().getTime(),
  );
  const queue = model ? [...focusPaths].sort() : [];
  const file = async (request: Parameters<typeof fileKoalaKeeperRequest>[2]) => {
    const id = await fileKoalaKeeperRequest(deps.prisma, scope, request);
    if (id) asked.push(finding(request.kind, request.first.path));
    return Boolean(id);
  };
  const today = koalaKeeperRomeClock(started).date;
  const reviewed = new Set<string>();

  const loop = await koalaKeeperLoop({
    maxRounds: limits.rounds,
    round: async () => {
      let progress = 0;
      let pending = 0;
      // 1. The mechanical fixes, written with the revision they were computed from.
      const mechanical = koalaKeeperMechanical(sheets, focus, today);
      for (const update of mechanical.updates) {
        const before = sheets.find((sheet) => sheet.path === update.path)!;
        try {
          await files.write({
            path: update.path,
            content: update.content,
            expectedRevision: before.revision,
          });
          for (const fix of update.fixes) fixed.push(registerFix(fix, authors));
          progress += update.fixes.length;
        } catch (error) {
          // Someone saved the sheet meanwhile: the next round starts from their version.
          if (!(error instanceof ORPCError) || !["CONFLICT", "MEMORY_BUSY"].includes(error.code))
            throw error;
          pending++;
        }
      }
      for (const link of mechanical.broken) broken.set(`${link.path}\0${link.target}`, link);
      if (mechanical.updates.length) sheets = await documents(files);
      const library = new KoalaKeeperLibrary(sheets);
      // 2. Orphans: linking or archiving them is a person's choice.
      for (const path of mechanical.orphans) {
        const sheet = sheets.find((item) => item.path === path)!;
        const near = library.suggestion(path);
        if (
          await file({
            keeperRunId: input.runId,
            kind: "orphan",
            fingerprint: sha256(JSON.stringify(["orphan", path])),
            first: { path, revision: sheet.revision, quote: null },
            second: near
              ? { path: near.path, revision: (near as Document).revision, quote: null }
              : null,
            question: near
              ? "Nessun foglio rimanda a questo e lui non rimanda a nessuno: lo colleghi al foglio indicato o lo archivi?"
              : "Nessun foglio rimanda a questo e lui non rimanda a nessuno: lo colleghi a un altro foglio o lo archivi?",
          })
        )
          progress++;
      }
      // 3. Content: the model points at passages, a person decides.
      for (let count = 0; model && queue.length && count < limits.perRound; count++) {
        if (!budget.take()) break;
        const path = queue.shift()!;
        const context = library.context(path);
        if (!context) continue;
        for (const other of [...context.linked, ...context.topic]) looked.add(other.path);
        let reply: string;
        try {
          reply = await model.complete(koalaKeeperReviewPrompt(context, today), signal);
        } catch (error) {
          getLogger().warn("memory keeper model call failed", {
            reason: error instanceof Error ? error.name : "unknown",
          });
          queue.push(path);
          continue;
        }
        const { findings, valid } = koalaKeeperFindings(reply, context);
        if (!valid) {
          queue.push(path);
          continue;
        }
        reviewed.add(path);
        progress++;
        for (const item of findings) {
          const revision = (target: string) =>
            sheets.find((sheet) => sheet.path === target)?.revision ?? null;
          await file({
            keeperRunId: input.runId,
            kind: item.kind,
            fingerprint: sha256(koalaKeeperFindingKey(item)),
            first: { ...item.first, revision: revision(item.first.path) },
            second: item.second ? { ...item.second, revision: revision(item.second.path) } : null,
            question: item.question,
          });
        }
      }
      // A sheet whose call failed went back to the end of the queue: it is still work left.
      const left = model ? queue.filter((path) => !reviewed.has(path)).length : 0;
      return { progress, remaining: left + pending, budgetLeft: budget.left() && !signal.aborted };
    },
  });

  // 4. An agent that repeats a mistake gets a proposed rule; a person confirms it.
  const past = await koalaKeeperPastFixes(deps.prisma, input.spaceId, 30);
  const counts = new Map<string, number>();
  for (const fix of [...past, ...fixed])
    if (fix.botId)
      counts.set(`${fix.botId}\0${fix.kind}`, (counts.get(`${fix.botId}\0${fix.kind}`) ?? 0) + 1);
  for (const fix of fixed) {
    const rule = KOALA_KEEPER_RULES[fix.kind as KoalaKeeperFix["kind"]];
    if (
      !fix.botId ||
      !rule ||
      (counts.get(`${fix.botId}\0${fix.kind}`) ?? 0) < KOALA_KEEPER_RULE_AFTER
    )
      continue;
    await file({
      keeperRunId: input.runId,
      kind: "rule",
      fingerprint: sha256(JSON.stringify(["rule", fix.botId, fix.kind])),
      first: { path: fix.path, revision: null, quote: null },
      second: null,
      question:
        "Questo agente ha ripetuto lo stesso errore nella memoria: confermi la regola proposta?",
      rule: { botId: fix.botId, kind: fix.kind, situation: rule.situation, rule: rule.rule },
    });
  }

  return {
    status: "finished" as const,
    exit: loop.exit,
    reason: model
      ? null
      : focusPaths.length
        ? "Nessun modello ammesso e collegato: fatte solo le correzioni meccaniche."
        : null,
    rounds: loop.rounds,
    modelCalls: budget.calls,
    model: model ? { provider: model.provider, id: model.id } : null,
    looked: [...looked].sort(),
    fixed,
    asked,
    broken: [...broken.values()],
  };
}

function registerFix(fix: KoalaKeeperFix, authors: ReadonlyMap<string, string>) {
  const botId = authors.get(fix.path.toLowerCase());
  const target =
    fix.kind === "link_form" || fix.kind === "link_moved"
      ? fix.to.replace(/^\[\[|\]\]$/g, "").split(/[#|]/, 1)[0]
      : fix.kind === "duplicate_marked"
        ? fix.original
        : undefined;
  return {
    kind: fix.kind,
    path: fix.path,
    ...(target ? { target } : {}),
    ...(botId ? { botId } : {}),
  };
}

/**
 * The scheduler: the API's hourly sweep. After 03:00 in Rome each space gets its run of the day,
 * the full one on Sunday. The database's claim keeps a second instance from running it again.
 */
export function koalaMemoryKeeperSweep(
  deps: KoalaKeeperDeps & { listSpaces: () => Promise<string[]> },
) {
  return async (signal: AbortSignal) => {
    const clock = koalaKeeperRomeClock((deps.now ?? (() => new Date()))());
    if (clock.hour < 3) return;
    for (const spaceId of await deps.listSpaces()) {
      if (signal.aborted) return;
      await runKoalaMemoryKeeper(deps, {
        spaceId,
        kind: clock.sunday ? "weekly" : "nightly",
        runDate: clock.date,
        signal,
      });
    }
  };
}
