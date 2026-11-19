import { ORPCError } from "@orpc/server";
import type {
  KoalaKeeperRequestDto,
  KoalaKeeperRunDto,
  KoalaKeeperStatus,
} from "@rakazo/contracts";
import type { KoalaKeeperRequestView, KoalaKeeperRunView } from "@rakazo/db";
import {
  countOpenKoalaKeeperRequests,
  getKoalaKeeperRequest,
  getKoalaKeeperSettings,
  koalaKeeperMayManage,
  listKoalaKeeperRequests,
  listKoalaKeeperRuns,
  resolveKoalaKeeperRequest,
  setKoalaKeeperEnabled,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, custode della memoria: the switch, the register and the «Da rivedere» requests. */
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
    kind: run.kind,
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

function requestDto(
  request: KoalaKeeperRequestView,
  botName: string | null,
): KoalaKeeperRequestDto {
  return {
    id: request.id,
    kind: request.kind,
    first: request.first,
    second: request.second,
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
    return {
      available: deps.env.memorySheets?.spaceId === own.spaceId,
      enabled: settings.enabled,
      canManage,
      lastRun: last ? koalaKeeperRunDto(last) : null,
    };
  };
  return {
    memoryKeeper: {
      status: authed.memoryKeeper.status.handler(({ context }) => status(context.actor)),
      setEnabled: authed.memoryKeeper.setEnabled.handler(async ({ context, input }) => {
        await setKoalaKeeperEnabled(deps.prisma, scope(context.actor), input.enabled);
        return status(context.actor);
      }),
      summary: authed.memoryKeeper.summary.handler(async ({ context }) => ({
        open: await countOpenKoalaKeeperRequests(deps.prisma, scope(context.actor)),
      })),
      requests: authed.memoryKeeper.requests.handler(async ({ context }) => {
        const requests = await listKoalaKeeperRequests(deps.prisma, scope(context.actor));
        const botIds = [...new Set(requests.flatMap((request) => request.botId ?? []))];
        // The agent barrier hides an agent this person may not see, and its rule with it.
        const bots = botIds.length
          ? await deps.prisma.bot.findMany({
              where: { id: { in: botIds }, spaceId: context.actor.spaceId },
              select: { id: true, name: true },
            })
          : [];
        const names = new Map(bots.map((bot) => [bot.id, bot.name]));
        return {
          requests: requests.map((request) =>
            requestDto(request, request.botId ? (names.get(request.botId) ?? null) : null),
          ),
        };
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
