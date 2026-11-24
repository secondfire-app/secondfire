import { ORPCError } from "@orpc/server";
import type {
  KoalaKeeperPreviewDto,
  KoalaKeeperRequestDto,
  KoalaKeeperRunDto,
  KoalaKeeperStatus,
  KoalaMemoryCleaningDto,
  KoalaMemoryDocumentLabel,
} from "@rakazo/contracts";
import type {
  KoalaCleaningDocumentDetail,
  KoalaCleaningSheetDetail,
  KoalaKeeperRequestView,
  KoalaKeeperRunView,
  PrismaClient,
} from "@rakazo/db";
import {
  countOpenKoalaKeeperRequests,
  getKoalaKeeperRequest,
  getKoalaKeeperSettings,
  getKoalaMemoryCleaning,
  koalaKeeperMayManage,
  koalaUseLabelRows,
  lastKoalaKeeperPreview,
  listKoalaKeeperRequests,
  listKoalaKeeperRuns,
  listKoalaMemoryCleanings,
  requestKoalaKeeperPreview,
  resolveKoalaKeeperRequest,
  setKoalaKeeperCleaning,
  setKoalaKeeperEnabled,
} from "@rakazo/db";
import { koalaRequireMemoryPath } from "../koala-access-memory.js";
import { undoKoalaDocumentCleaning, undoKoalaSheetCleaning } from "../koala-memory-cleaning.js";
import { MemoryFiles } from "../memory-files.js";
import type { RouterContext } from "./context.js";

/**
 * Koala fork, custode della memoria: the switch, the register and the «Da rivedere» requests.
 * Memoria pulita (23/11/2026): the cleanings, «Riporta indietro» and the read-only preview.
 */
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const rows = (value: unknown) =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
      )
    : [];
const text = (value: unknown) => (typeof value === "string" ? value : "");

export function koalaKeeperRunDto(run: KoalaKeeperRunView): KoalaKeeperRunDto {
  return {
    id: run.id,
    kind: run.kind as KoalaKeeperRunDto["kind"],
    runDate: run.runDate,
    status: run.status as KoalaKeeperRunDto["status"],
    exit: run.exit,
    reason: run.reason,
    rounds: run.rounds,
    modelCalls: run.modelCalls,
    model: run.modelProvider && run.modelId ? `${run.modelProvider}/${run.modelId}` : null,
    looked: strings(run.looked),
    // The register names the agent of a mistake; the screen shows the sheet and the target.
    fixed: rows(run.fixed).map((fix) => ({
      kind: text(fix.kind),
      path: text(fix.path),
      ...(typeof fix.target === "string" ? { target: fix.target } : {}),
    })),
    asked: rows(run.asked).flatMap((item) =>
      ["contradiction", "stale", "orphan", "rule"].includes(text(item.kind))
        ? [{ kind: item.kind as KoalaKeeperRequestDto["kind"], path: text(item.path) }]
        : [],
    ),
    broken: rows(run.broken).map((item) => ({ path: text(item.path), target: text(item.target) })),
    gatewayDecisions: strings(run.gatewayDecisions).length,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}

const number = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;

function previewDto(run: KoalaKeeperRunView, names: ReadonlyMap<string, string>) {
  const dto: KoalaKeeperPreviewDto = {
    id: run.id,
    status: run.status as KoalaKeeperPreviewDto["status"],
    reason: run.reason,
    modelCalls: run.modelCalls,
    model: run.modelProvider && run.modelId ? `${run.modelProvider}/${run.modelId}` : null,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    rows: rows(run.preview).map((row) => {
      const botId = typeof row.botId === "string" ? row.botId : null;
      return {
        botId,
        // An agent hidden from this person keeps its counts and loses its name.
        botName: botId ? (names.get(botId) ?? null) : null,
        documents: number(row.documents),
        bytes: number(row.bytes),
        entries: number(row.entries),
        removable: number(row.removable),
        duplicates: number(row.duplicates),
        superseded: number(row.superseded),
        questions: number(row.questions),
        rewritable: number(row.rewritable),
        bytesAfter: number(row.bytesAfter),
        incomplete: number(row.incomplete),
      };
    }),
  };
  return dto;
}

async function botNames(prisma: PrismaClient, spaceId: string, ids: readonly string[]) {
  const unique = [...new Set(ids)];
  // The agent barrier hides an agent this person may not see.
  const bots = unique.length
    ? await prisma.bot.findMany({
        where: { id: { in: unique }, spaceId },
        select: { id: true, name: true },
      })
    : [];
  return new Map(bots.map((bot) => [bot.id, bot.name]));
}

/** Whose notes a document is, in words: the database returns only documents this person reads. */
async function documentLabels(
  prisma: PrismaClient,
  actor: { spaceId: string; userId: string },
  ids: readonly string[],
) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, KoalaMemoryDocumentLabel>();
  const documents = await prisma.memoryDocument.findMany({
    where: { id: { in: unique }, spaceId: actor.spaceId },
    select: { id: true, scope: true, botId: true, path: true },
  });
  const [names, labelled] = await Promise.all([
    botNames(
      prisma,
      actor.spaceId,
      documents.flatMap((document) => document.botId ?? []),
    ),
    koalaUseLabelRows(prisma, actor, "memory", documents),
  ]);
  return new Map(
    labelled.map((document) => [
      document.id,
      {
        botName: document.botId ? (names.get(document.botId) ?? null) : null,
        scope: document.scope === "bot" ? ("bot" as const) : ("user" as const),
        name: document.path.replace(/^koala-use\/[^/]+\//, ""),
        chatTitle: document.useOrigin?.scope === "chat" ? document.useOrigin.chatTitle : null,
      },
    ]),
  );
}

function requestDto(
  request: KoalaKeeperRequestView,
  botName: string | null,
  document: KoalaMemoryDocumentLabel | null,
): KoalaKeeperRequestDto {
  // A memory document is named by its label: its stored path can carry a chat's reserved folder.
  const source = (value: KoalaKeeperRequestView["first"]) =>
    document ? { ...value, path: document.name } : value;
  return {
    id: request.id,
    kind: request.kind,
    first: source(request.first),
    second: request.second ? source(request.second) : null,
    document,
    question: request.question,
    botId: request.botId,
    botName,
    situation: request.situation,
    proposedRule: request.proposedRule,
    createdAt: request.createdAt.toISOString(),
  };
}

export function memoryKeeperRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  const status = async (actor: { spaceId: string; userId: string }): Promise<KoalaKeeperStatus> => {
    const own = scope(actor);
    const [settings, canManage] = await Promise.all([
      getKoalaKeeperSettings(deps.prisma, own),
      koalaKeeperMayManage(deps.prisma, own),
    ]);
    // The database shows the register only to the owner and the administrators.
    const [last] = canManage ? await listKoalaKeeperRuns(deps.prisma, own, 1) : [];
    const preview = canManage ? await lastKoalaKeeperPreview(deps.prisma, own) : null;
    const names = preview
      ? await botNames(
          deps.prisma,
          own.spaceId,
          rows(preview.preview).flatMap((row) =>
            typeof row.botId === "string" ? [row.botId] : [],
          ),
        )
      : new Map<string, string>();
    return {
      // Memoria pulita: every space has memory documents, with or without sheets.
      available: true,
      enabled: settings.enabled,
      cleaning: settings.cleaning,
      canManage,
      lastRun: last ? koalaKeeperRunDto(last) : null,
      lastPreview: preview ? previewDto(preview, names) : null,
    };
  };
  const sheetFiles = (spaceId: string) =>
    deps.env.memorySheets?.spaceId === spaceId
      ? new MemoryFiles(deps.env.memorySheets.directory)
      : null;
  return {
    memoryKeeper: {
      status: authed.memoryKeeper.status.handler(({ context }) => status(context.actor)),
      setEnabled: authed.memoryKeeper.setEnabled.handler(async ({ context, input }) => {
        await setKoalaKeeperEnabled(deps.prisma, scope(context.actor), input.enabled);
        return status(context.actor);
      }),
      setCleaning: authed.memoryKeeper.setCleaning.handler(async ({ context, input }) => {
        await setKoalaKeeperCleaning(deps.prisma, scope(context.actor), input.enabled);
        return status(context.actor);
      }),
      summary: authed.memoryKeeper.summary.handler(async ({ context }) => ({
        open: await countOpenKoalaKeeperRequests(deps.prisma, scope(context.actor)),
      })),
      requests: authed.memoryKeeper.requests.handler(async ({ context }) => {
        const requests = await listKoalaKeeperRequests(deps.prisma, scope(context.actor));
        // The agent barrier hides an agent this person may not see, and its rule with it.
        const [names, labels] = await Promise.all([
          botNames(
            deps.prisma,
            context.actor.spaceId,
            requests.flatMap((request) => request.botId ?? []),
          ),
          documentLabels(
            deps.prisma,
            scope(context.actor),
            requests.flatMap((request) => request.documentId ?? []),
          ),
        ]);
        return {
          requests: requests.map((request) =>
            requestDto(
              request,
              request.botId ? (names.get(request.botId) ?? null) : null,
              request.documentId ? (labels.get(request.documentId) ?? null) : null,
            ),
          ),
        };
      }),
      cleanings: authed.memoryKeeper.cleanings.handler(async ({ context }) => {
        const own = scope(context.actor);
        const found = await listKoalaMemoryCleanings(deps.prisma, own);
        const labels = await documentLabels(
          deps.prisma,
          own,
          found.flatMap((cleaning) => cleaning.documentId ?? []),
        );
        const cleanings: KoalaMemoryCleaningDto[] = found.map((cleaning) => {
          const document = cleaning.documentId ? (labels.get(cleaning.documentId) ?? null) : null;
          const sheet = cleaning.target === "sheet";
          return {
            id: cleaning.id,
            target: cleaning.target,
            path: sheet ? cleaning.path : (document?.name ?? ""),
            document,
            original: sheet ? (cleaning.detail as KoalaCleaningSheetDetail).original : null,
            removedCount: cleaning.removedCount,
            rewrittenCount: cleaning.rewrittenCount,
            bytesBefore: cleaning.bytesBefore,
            bytesAfter: cleaning.bytesAfter,
            removed: sheet ? [] : (cleaning.detail as KoalaCleaningDocumentDetail).removed,
            createdAt: cleaning.createdAt.toISOString(),
          };
        });
        return { cleanings };
      }),
      undoCleaning: authed.memoryKeeper.undoCleaning.handler(async ({ context, input }) => {
        const own = scope(context.actor);
        // The database returns the cleaning only to a person who may read what was cleaned.
        const cleaning = await getKoalaMemoryCleaning(deps.prisma, own, input.id);
        if (cleaning.status !== "applied")
          throw new ORPCError("CONFLICT", {
            message: "Questa pulizia è già stata riportata indietro.",
          });
        if (cleaning.target === "document") {
          const mode = await undoKoalaDocumentCleaning(deps, own, cleaning);
          return { ok: true as const, mode, linksLeft: 0 };
        }
        const files = sheetFiles(own.spaceId);
        if (!files) throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
        await koalaRequireMemoryPath(deps.prisma, context.actor, cleaning.path);
        const { linksLeft } = await undoKoalaSheetCleaning(deps, files, own, cleaning);
        return { ok: true as const, mode: "restored" as const, linksLeft };
      }),
      startPreview: authed.memoryKeeper.startPreview.handler(async ({ context }) => {
        const own = scope(context.actor);
        if (!(await koalaKeeperMayManage(deps.prisma, own)))
          throw new ORPCError("FORBIDDEN", {
            message: "Solo il proprietario e gli amministratori possono chiedere l'anteprima.",
          });
        // The service runs it within minutes; a preview already waiting is not asked twice.
        await requestKoalaKeeperPreview(deps.prisma, own);
        return status(context.actor);
      }),
      resolve: authed.memoryKeeper.resolve.handler(async ({ context, input }) => {
        const own = scope(context.actor);
        const request = await getKoalaKeeperRequest(deps.prisma, own, input.id);
        const rule = request.kind === "rule";
        if (rule ? input.answer === "done" : input.answer === "confirmed")
          throw new ORPCError("BAD_REQUEST", {
            message: "Risposta non valida per questa richiesta.",
          });
        let checkId: string | null = null;
        if (input.answer === "confirmed") {
          if (!deps.koalaChecks || !request.botId || !request.situation || !request.proposedRule)
            throw new ORPCError("NOT_FOUND", { message: "Correggi e ricorda non è disponibile." });
          // The person confirms through «Correggi e ricorda», with that person's own permissions.
          const created = await deps.koalaChecks.create(context.actor, {
            botId: request.botId,
            situation: request.situation,
            expectedRule: request.proposedRule,
          });
          checkId = created.check.id;
        }
        await resolveKoalaKeeperRequest(deps.prisma, own, {
          id: input.id,
          status: input.answer,
          ...(checkId ? { checkId } : {}),
        });
        return { ok: true as const, checkId };
      }),
    },
  };
}
