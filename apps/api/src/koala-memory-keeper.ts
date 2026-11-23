import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { KOALA_KEEPER_GATEWAY_PURPOSE } from "@rakazo/adapters";
import { BOT_MEMORY_MAX_BYTES } from "@rakazo/contracts";
import type { KoalaKeeperFix, KoalaKeeperSheet } from "@rakazo/core";
import {
  byteLength,
  KOALA_KEEPER_RULE_AFTER,
  KOALA_KEEPER_RULES,
  KoalaKeeperBudget,
  KoalaKeeperLibrary,
  koalaKeeperEnclosure,
  koalaKeeperFindingKey,
  koalaKeeperFindings,
  koalaKeeperLoop,
  koalaKeeperMechanical,
  koalaKeeperReviewPrompt,
} from "@rakazo/core";
import type { KoalaKeeperRegisterFix, KoalaKeeperRunKind, PrismaClient } from "@rakazo/db";
import {
  claimKoalaKeeperPreviews,
  claimKoalaKeeperRun,
  claimKoalaMemoryCleaningDue,
  fileKoalaKeeperRequest,
  finishKoalaKeeperRun,
  finishKoalaMemoryCleaningDue,
  forgetKoalaCleanedMemoryPlaces,
  getKoalaKeeperSettings,
  koalaKeeperMayManage,
  koalaKeeperPastFixes,
  koalaKeeperSheetAuthors,
  koalaMemoryCleaningDue,
  koalaUndoneCleanings,
  lastKoalaKeeperRunStart,
  recordKoalaMemoryCleaning,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaCleanedDocument } from "./koala-memory-cleaning.js";
import { koalaCleaningPreviewRows, koalaCleanMemoryDocuments } from "./koala-memory-cleaning.js";
import { MemoryFiles } from "./memory-files.js";

/**
 * Koala fork, custode della memoria. Every night it starts from what changed since its last run;
 * on Sunday it reads everything. It works as the person who turned it on, with no practice in its
 * scope, and every model call goes through Koala Gateway.
 *
 * Memoria pulita (23/11/2026, the owner's rule: «la memoria va tenuta sempre pulita e se c'è un
 * doppione va eliminato»). It now cleans the memory documents too (an agent's notes, the notes of
 * a chat, the common documents), one document at a time, and it deletes an identical copy of a
 * sheet instead of marking it. Every cleaning leaves a trace a person can bring back from «Da
 * rivedere». Two statements that disagree with no date to tell which holds are still a question
 * for a person, never a removal.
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
  /** Calls for the documents that went past their cap during the day, in one pass. */
  capCalls: number;
};
export const KOALA_KEEPER_LIMITS: KoalaKeeperLimits = {
  nightlyCalls: 40,
  weeklyCalls: 200,
  rounds: 6,
  perRound: 10,
  timeMs: 30 * 60_000,
  capCalls: 10,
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

const BASE = {
  rounds: 0,
  modelCalls: 0,
  model: null,
  looked: [],
  fixed: [],
  asked: [],
  broken: [],
};
const NO_LONGER_MANAGER = {
  status: "stopped" as const,
  exit: null,
  reason: "Chi ha acceso il custode non è più proprietario o amministratore dello spazio.",
};
const FAILED = {
  status: "failed" as const,
  exit: null,
  reason: "Il giro si è interrotto per un errore: riprova al prossimo giro.",
};

/** The register names a cleaned document by its path and its agent, never by its words. */
function cleanedFixes(documents: readonly KoalaCleanedDocument[]): KoalaKeeperRegisterFix[] {
  return documents
    .filter((document) => document.written && document.removed + document.rewritten > 0)
    .map((document) => ({
      kind: "memory_cleaned",
      path: document.path,
      ...(document.botId ? { botId: document.botId } : {}),
    }));
}

/**
 * One run for one space. Returns null when the keeper is off, the run of that day is already
 * taken, or another instance is doing it.
 */
export async function runKoalaMemoryKeeper(
  deps: KoalaKeeperDeps,
  input: {
    spaceId: string;
    kind: Extract<KoalaKeeperRunKind, "nightly" | "weekly">;
    runDate: string;
    signal?: AbortSignal;
  },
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
  const base = BASE;
  // Background work: an empty practice scope, so no practice of any client is visible.
  const scope = { spaceId: input.spaceId, userId: actor, workPractices: [] as string[] };
  try {
    const allowed = await runAsTenant(scope, () => koalaKeeperMayManage(deps.prisma, scope));
    if (!allowed) {
      const result = { ...base, ...NO_LONGER_MANAGER };
      await finishKoalaKeeperRun(deps.prisma, runId, result);
      return { runId, ...result };
    }
    // The sheets belong to one space of the installation; the memory documents to every space.
    const files =
      deps.memorySheets?.spaceId === input.spaceId
        ? new MemoryFiles(deps.memorySheets.directory)
        : null;
    const result = await runAsTenant(scope, () =>
      keep(deps, files, limits, now, { ...input, runId, actor, cleaning: settings.cleaning }),
    );
    await finishKoalaKeeperRun(deps.prisma, runId, result);
    return { runId, ...result };
  } catch (error) {
    getLogger().error("memory keeper run failed", error);
    const result = { ...base, ...FAILED };
    await finishKoalaKeeperRun(deps.prisma, runId, result).catch(() => undefined);
    return { runId, ...result };
  }
}

async function keep(
  deps: KoalaKeeperDeps,
  files: MemoryFiles | null,
  limits: KoalaKeeperLimits,
  now: () => Date,
  input: {
    spaceId: string;
    kind: Extract<KoalaKeeperRunKind, "nightly" | "weekly">;
    runDate: string;
    runId: string;
    actor: string;
    /** The cleaning's own switch: without it no entry and no sheet goes. */
    cleaning: boolean;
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
  let sheets = files ? await documents(files) : [];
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
  // The model is looked for only when there is something to ask it about.
  let resolved: KoalaKeeperModel | null | undefined;
  const findModel = async () => {
    if (resolved === undefined) resolved = await deps.model(scope);
    return resolved;
  };
  const budget = new KoalaKeeperBudget(
    input.kind === "weekly" ? limits.weeklyCalls : limits.nightlyCalls,
    started.getTime() + limits.timeMs,
    () => now().getTime(),
  );
  const today = koalaKeeperRomeClock(started).date;
  // 0. The memory documents first: they are what every turn of an agent carries. Only where a
  // person turned the cleaning on: the keeper alone removes nothing.
  const cleaned = input.cleaning
    ? await koalaCleanMemoryDocuments(deps, {
        scope,
        runId: input.runId,
        today,
        model: findModel,
        budget,
        signal,
        since,
        dryRun: false,
      })
    : [];
  const model = focusPaths.length ? await findModel() : null;
  const queue = model ? [...focusPaths].sort() : [];
  const file = async (request: Parameters<typeof fileKoalaKeeperRequest>[2]) => {
    const id = await fileKoalaKeeperRequest(deps.prisma, scope, request);
    if (id) asked.push(finding(request.kind, request.first.path));
    return Boolean(id);
  };
  const reviewed = new Set<string>();
  // A copy a person brought back stays, however identical it still is.
  const broughtBack =
    files && input.cleaning
      ? (await koalaUndoneCleanings(deps.prisma, scope)).sheets
      : new Set<string>();
  fixed.push(...cleanedFixes(cleaned));
  for (const document of cleaned)
    for (let count = 0; count < document.asked; count++)
      asked.push(finding("contradiction", document.path));

  const loop = await koalaKeeperLoop({
    maxRounds: limits.rounds,
    round: async () => {
      let progress = 0;
      let pending = 0;
      if (!files) return { progress, remaining: 0, budgetLeft: budget.left() && !signal.aborted };
      const busy = (error: unknown) => {
        // Someone saved the sheet meanwhile: the next round starts from their version.
        if (!(error instanceof ORPCError) || !["CONFLICT", "MEMORY_BUSY"].includes(error.code))
          throw error;
        pending++;
      };
      // 1. The mechanical fixes, written with the revision they were computed from.
      // With the cleaning off every copy stays: the keeper alone deletes nothing.
      const mechanical = koalaKeeperMechanical(
        sheets,
        focus,
        input.cleaning ? broughtBack : new Set(sheets.map((sheet) => sheet.path)),
      );
      const written = new Map<string, string>();
      for (const update of mechanical.updates) {
        const before = sheets.find((sheet) => sheet.path === update.path)!;
        try {
          const saved = await files.write({
            path: update.path,
            content: update.content,
            expectedRevision: before.revision,
          });
          written.set(update.path, saved.revision);
          for (const fix of update.fixes) fixed.push(registerFix(fix, authors));
          progress += update.fixes.length;
        } catch (error) {
          busy(error);
        }
      }
      // An identical copy goes only after every link to it has moved, and with its trace.
      for (const copy of mechanical.deletes) {
        const before = sheets.find((sheet) => sheet.path === copy.path)!;
        const linking = mechanical.updates.filter((update) =>
          update.fixes.some((fix) => fix.kind === "link_duplicate" && fix.copy === copy.path),
        );
        if (linking.some((update) => !written.has(update.path))) {
          pending++;
          continue;
        }
        try {
          await deps.prisma.$transaction(async (tx) => {
            await recordKoalaMemoryCleaning(tx, scope, {
              target: "sheet",
              folder: koalaKeeperEnclosure(copy.path),
              keeperRunId: input.runId,
              path: copy.path,
              revisionBefore: before.revision,
              revisionAfter: null,
              removedCount: 1,
              rewrittenCount: 0,
              bytesBefore: byteLength(copy.content),
              bytesAfter: 0,
              detail: {
                original: copy.original,
                content: copy.content,
                links: linking.map((update) => ({
                  path: update.path,
                  revisionAfter: written.get(update.path)!,
                  edits: update.fixes.flatMap((fix) =>
                    fix.kind === "link_duplicate" && fix.copy === copy.path
                      ? [{ start: fix.start, from: fix.from, to: fix.to }]
                      : [],
                  ),
                })),
              },
            });
            // The deleted copy leaves the index of the search with its trace.
            await forgetKoalaCleanedMemoryPlaces(tx, scope.spaceId, [`sheet:${copy.path}`]);
            // The trace is kept only if the file really went.
            await files.remove({ path: copy.path, expectedRevision: before.revision });
          });
          fixed.push(
            registerFix(
              { kind: "duplicate_deleted", path: copy.path, original: copy.original },
              authors,
            ),
          );
          progress++;
        } catch (error) {
          busy(error);
        }
      }
      for (const link of mechanical.broken) broken.set(`${link.path}\0${link.target}`, link);
      if (mechanical.updates.length || mechanical.deletes.length) sheets = await documents(files);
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

  // A document the budget did not reach is work left, whatever the sheets say.
  const unfinished = cleaned.some((document) => document.incomplete);
  return {
    status: "finished" as const,
    exit: loop.exit === "goal" && unfinished && !budget.left() ? ("budget" as const) : loop.exit,
    reason:
      resolved === null
        ? "Nessun modello ammesso e collegato: fatte solo le correzioni meccaniche."
        : null,
    rounds: loop.rounds,
    modelCalls: budget.calls,
    model: resolved ? { provider: resolved.provider, id: resolved.id } : null,
    looked: [...looked].sort(),
    fixed,
    asked,
    broken: [...broken.values()],
  };
}

function registerFix(fix: KoalaKeeperFix, authors: ReadonlyMap<string, string>) {
  const botId = authors.get(fix.path.toLowerCase());
  const target =
    fix.kind === "link_form" || fix.kind === "link_moved" || fix.kind === "link_duplicate"
      ? fix.to.replace(/^\[\[|\]\]$/g, "").split(/[#|]/, 1)[0]
      : fix.kind === "duplicate_deleted"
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

/**
 * A read-only preview, asked from Space settings or by the operator: what a cleaning would remove
 * for each agent, as counts. It reads the documents the person may read, asks the model like a
 * real cleaning would, and writes nothing but its own register entry.
 */
export async function runKoalaMemoryPreview(
  deps: KoalaKeeperDeps,
  input: {
    runId: string;
    spaceId: string;
    actorUserId: string | null;
    maxModelCalls: number | null;
    signal?: AbortSignal;
  },
) {
  const limits = { ...KOALA_KEEPER_LIMITS, ...deps.limits };
  const now = deps.now ?? (() => new Date());
  const started = now();
  if (!input.actorUserId) {
    await finishKoalaKeeperRun(deps.prisma, input.runId, { ...BASE, ...NO_LONGER_MANAGER });
    return null;
  }
  const scope = {
    spaceId: input.spaceId,
    userId: input.actorUserId,
    workPractices: [] as string[],
  };
  try {
    if (!(await runAsTenant(scope, () => koalaKeeperMayManage(deps.prisma, scope)))) {
      await finishKoalaKeeperRun(deps.prisma, input.runId, { ...BASE, ...NO_LONGER_MANAGER });
      return null;
    }
    const signal = AbortSignal.any(
      [input.signal, AbortSignal.timeout(limits.timeMs)].filter((value): value is AbortSignal =>
        Boolean(value),
      ),
    );
    let resolved: KoalaKeeperModel | null | undefined;
    const budget = new KoalaKeeperBudget(
      Math.min(input.maxModelCalls ?? limits.weeklyCalls, limits.weeklyCalls),
      started.getTime() + limits.timeMs,
      () => now().getTime(),
    );
    const documents = await runAsTenant(scope, () =>
      koalaCleanMemoryDocuments(deps, {
        scope,
        runId: null,
        today: koalaKeeperRomeClock(started).date,
        // With a ceiling of zero the preview counts without any model: identical lines only.
        model: async () => (resolved = budget.maxCalls > 0 ? await deps.model(scope) : null),
        budget,
        signal,
        since: null,
        dryRun: true,
      }),
    );
    const preview = koalaCleaningPreviewRows(documents);
    const unfinished = documents.some((document) => document.incomplete);
    const result = {
      ...BASE,
      status: "finished" as const,
      exit: unfinished ? ("budget" as const) : ("goal" as const),
      reason:
        resolved === null
          ? "Nessun modello: contati solo i doppioni identici."
          : unfinished
            ? "Il tetto delle chiamate non è bastato per tutti i documenti: i conteggi sono parziali."
            : null,
      rounds: 1,
      modelCalls: budget.calls,
      model: resolved ? { provider: resolved.provider, id: resolved.id } : null,
      preview,
    };
    await finishKoalaKeeperRun(deps.prisma, input.runId, result);
    return { runId: input.runId, ...result };
  } catch (error) {
    getLogger().error("memory keeper preview failed", error);
    await finishKoalaKeeperRun(deps.prisma, input.runId, { ...BASE, ...FAILED }).catch(
      () => undefined,
    );
    return null;
  }
}

/**
 * The documents a save pushed past their cap, cleaned without waiting for the night. One try a
 * day for each document; the keeper sees a document only if the person who turned it on may.
 */
export async function runKoalaMemoryCapCleaning(
  deps: KoalaKeeperDeps,
  input: { spaceId: string; actorUserId: string; documentIds: string[]; signal?: AbortSignal },
) {
  const limits = { ...KOALA_KEEPER_LIMITS, ...deps.limits };
  const now = deps.now ?? (() => new Date());
  const started = now();
  const due = await claimKoalaMemoryCleaningDue(deps.prisma, input.documentIds);
  if (!due.length) return null;
  const clock = koalaKeeperRomeClock(started);
  const runId = await claimKoalaKeeperRun(deps.prisma, {
    spaceId: input.spaceId,
    actorUserId: input.actorUserId,
    kind: "cap",
    runDate: clock.date,
  });
  if (!runId) return null;
  const scope = {
    spaceId: input.spaceId,
    userId: input.actorUserId,
    workPractices: [] as string[],
  };
  try {
    if (!(await runAsTenant(scope, () => koalaKeeperMayManage(deps.prisma, scope)))) {
      const result = { ...BASE, ...NO_LONGER_MANAGER };
      await finishKoalaKeeperRun(deps.prisma, runId, result);
      return { runId, ...result };
    }
    const signal = AbortSignal.any(
      [input.signal, AbortSignal.timeout(limits.timeMs)].filter((value): value is AbortSignal =>
        Boolean(value),
      ),
    );
    let resolved: KoalaKeeperModel | null | undefined;
    const budget = new KoalaKeeperBudget(
      Math.min(limits.capCalls, due.length * 2),
      started.getTime() + limits.timeMs,
      () => now().getTime(),
    );
    const documents = await runAsTenant(scope, () =>
      koalaCleanMemoryDocuments(deps, {
        scope,
        runId,
        today: clock.date,
        model: async () => (resolved = await deps.model(scope)),
        budget,
        signal,
        since: null,
        only: new Set(due),
        dryRun: false,
      }),
    );
    // Back under the cap: it no longer waits. The others are tried again tomorrow.
    await finishKoalaMemoryCleaningDue(
      deps.prisma,
      documents
        .filter((document) => document.bytesAfter <= BOT_MEMORY_MAX_BYTES)
        .map((document) => document.documentId),
    );
    const result = {
      ...BASE,
      status: "finished" as const,
      exit: documents.some((document) => document.incomplete)
        ? ("budget" as const)
        : ("goal" as const),
      reason:
        resolved === null
          ? "Nessun modello ammesso e collegato: tolti solo i doppioni identici."
          : null,
      rounds: 1,
      modelCalls: budget.calls,
      model: resolved ? { provider: resolved.provider, id: resolved.id } : null,
      fixed: cleanedFixes(documents),
      asked: documents.flatMap((document) =>
        Array.from({ length: document.asked }, () => finding("contradiction", document.path)),
      ),
    };
    await finishKoalaKeeperRun(deps.prisma, runId, result);
    return { runId, ...result };
  } catch (error) {
    getLogger().error("memory keeper cap cleaning failed", error);
    const result = { ...BASE, ...FAILED };
    await finishKoalaKeeperRun(deps.prisma, runId, result).catch(() => undefined);
    return { runId, ...result };
  }
}

/** Previews that wait and documents past their cap: looked at every few minutes. */
export function koalaMemoryCleaningSweep(deps: KoalaKeeperDeps) {
  return async (signal: AbortSignal) => {
    for (const preview of await claimKoalaKeeperPreviews(deps.prisma)) {
      if (signal.aborted) return;
      await runKoalaMemoryPreview(deps, { ...preview, runId: preview.id, signal });
    }
    const bySpace = new Map<string, { actorUserId: string; documentIds: string[] }>();
    for (const row of await koalaMemoryCleaningDue(deps.prisma)) {
      const entry = bySpace.get(row.spaceId) ?? { actorUserId: row.actorUserId, documentIds: [] };
      bySpace.set(row.spaceId, { ...entry, documentIds: [...entry.documentIds, row.documentId] });
    }
    for (const [spaceId, entry] of bySpace) {
      if (signal.aborted) return;
      await runKoalaMemoryCapCleaning(deps, { spaceId, ...entry, signal });
    }
  };
}

export const KOALA_MEMORY_CLEANING_SWEEP_MS = 2 * 60_000;

/** Like the hourly sweep, on a shorter beat: one pass at a time, stopped with the server. */
export function startKoalaMemoryCleaningSweep(
  sweep: (signal: AbortSignal) => Promise<void>,
  onError: (error: unknown) => void,
  everyMs = KOALA_MEMORY_CLEANING_SWEEP_MS,
) {
  const stopping = new AbortController();
  let running: Promise<void> | undefined;
  const tick = () => {
    running ??= sweep(stopping.signal)
      .catch(onError)
      .finally(() => {
        running = undefined;
      });
  };
  const timer = setInterval(tick, everyMs);
  timer.unref();
  return async () => {
    clearInterval(timer);
    stopping.abort();
    await running;
  };
}
