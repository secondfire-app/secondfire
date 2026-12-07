import { AsyncLocalStorage } from "node:async_hooks";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { Prisma, recordAuditEvent, runAsTenant, storedMessageBlocks } from "@rakazo/db";
import * as z from "zod";
import { readPilotSpaceRules } from "./chat/content.js";
import type { JohnnyEvents } from "./johnny/cases.js";
import { withJohnnyTurn } from "./johnny/turn-tools.js";
import { johnnyTurnAuthor } from "./johnny/wake.js";
import { readMemoryRules } from "./memory/entries.js";
import { pilotMemoryRunAllowed, withMemoryTurnTools } from "./memory/turn-tools.js";
import { canUsePilotModel } from "./model-grants.js";
import { companyModelLabel, gatewayModel } from "./models/config.js";
import { withNewsTool } from "./news.js";
import { guardedPilotRuntime, pilotEnabled } from "./runtime.js";

export const dataLevels = z.enum(["pubblico", "privato", "riservato"]);
export type DataLevel = z.infer<typeof dataLevels>;
export type PilotActor = { userId: string; spaceId: string };

export class PilotPermissionError extends ClientError {
  constructor(kind: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT", message: string) {
    super(kind, message, "KOALA_PERMISSION_REFUSED", { details: { scope: "koala-permissions" } });
  }
}

export function maximumDataLevel(values: Iterable<DataLevel>): DataLevel {
  const levels = [...values];
  return dataLevels.options.findLast((level) => levels.includes(level)) ?? "privato";
}

export function pilotCanEnterSpace(prisma: PrismaClient, actor: PilotActor) {
  return runAsTenant(actor, async () => {
    const [row] = await prisma.$queryRaw<{ visible: boolean }[]>`
      SELECT koala_pilot_space_visible(${actor.spaceId}) AS visible
    `;
    return row?.visible === true;
  });
}

export async function visibleArtifact(prisma: Pick<PrismaClient, "$queryRaw">, id: string) {
  const [artifact] = await prisma.$queryRaw<
    { id: string; name: string; size: number; level: DataLevel; hash: string; storageKey: string }[]
  >`
    SELECT a.id, a.name, a.size, a.hash, a."storageKey", COALESCE(l.level, 'privato')::text AS level
    FROM artifacts a LEFT JOIN koala_document_levels l ON l.artifact_id = a.id
    WHERE a.id = ${id}
  `;
  if (!artifact) throw new PilotPermissionError("NOT_FOUND", "Documento non trovato.");
  return artifact;
}

export const canChangeDocumentLevel = Prisma.sql`
  (koala_pilot_insider(a."spaceId")
    AND (a."userId" = koala_pilot_actor_user() OR koala_pilot_manages(a."spaceId")))
`;

export async function setDocumentLevel(prisma: PrismaClient, id: string, level: DataLevel) {
  const [allowed] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT ${canChangeDocumentLevel} AS allowed FROM artifacts a WHERE a.id = ${id}
  `;
  if (!allowed?.allowed)
    throw new PilotPermissionError(
      "FORBIDDEN",
      "Non puoi cambiare il livello di questo documento.",
    );
  await prisma.$executeRaw`
    INSERT INTO koala_document_levels VALUES (${id}, ${level}::koala_data_level)
    ON CONFLICT (artifact_id) DO UPDATE SET level = EXCLUDED.level
  `;
}

export async function requireManager(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT koala_pilot_manages(${actor.spaceId}) AS allowed
  `;
  if (!row?.allowed)
    throw new PilotPermissionError("FORBIDDEN", "Solo chi gestisce lo spazio può farlo.");
}

export async function pilotModelLevelBlocked(
  prisma: PrismaClient,
  spaceId: string,
  level: DataLevel,
) {
  const [row] = await prisma.$queryRaw<{ blocked: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM koala_model_level_blocks
      WHERE space_id = ${spaceId} AND level = ${level}::koala_data_level
    ) AS blocked
  `;
  return row?.blocked === true;
}

async function modelCallLevel(prisma: PrismaClient, request: AgentRunRequest): Promise<DataLevel> {
  const ids = [
    ...(request.sourceMessageId ? [request.sourceMessageId] : []),
    ...request.history.flatMap((message) => (message.id ? [message.id] : [])),
  ];
  const messages = await prisma.message.findMany({
    where: { threadId: request.threadId, id: { in: ids } },
    select: { id: true, blocks: true },
  });
  const artifacts = messages.flatMap((message) =>
    storedMessageBlocks(message).flatMap((block) =>
      "artifactId" in block && typeof block.artifactId === "string" ? [block.artifactId] : [],
    ),
  );
  const rows = await prisma.$queryRaw<{ level: DataLevel }[]>`
    SELECT l.level::text AS level FROM koala_document_levels l
    JOIN artifacts a ON a.id = l.artifact_id
    WHERE a.id = ANY(${artifacts}::text[]) OR a."runId" = ${request.runId}
  `;
  return maximumDataLevel(["privato", ...rows.map((row) => row.level)]);
}

type ChatModelScope = {
  runId: string;
  actor: PilotActor;
  practice: boolean;
  hasOutsideContent: () => boolean;
  level: () => DataLevel;
  check: () => Promise<void>;
  onMemoryRead: (level: DataLevel, version?: string) => string | undefined;
};
const chatModelScope = new AsyncLocalStorage<ChatModelScope>();

export async function* runPilotChatModel(
  runtime: AgentRuntime,
  scope: Omit<ChatModelScope, "runId">,
  request: AgentRunRequest,
  context: Parameters<AgentRuntime["run"]>[1],
) {
  const scoped = { ...scope, runId: request.runId };
  const stream = chatModelScope.run(scoped, () =>
    runtime.run(request, context)[Symbol.asyncIterator](),
  );
  try {
    for (;;) {
      const next = await chatModelScope.run(scoped, () => stream.next());
      if (next.done) return;
      yield next.value;
    }
  } catch (error) {
    context?.signal?.throwIfAborted();
    throw error;
  } finally {
    await chatModelScope.run(scoped, () => stream.return?.());
  }
}

function chatModelPolicy(request: AgentRunRequest) {
  const scope = chatModelScope.getStore();
  return scope?.runId === request.runId ? scope : undefined;
}

export function pilotRuntimeWithPermissions(
  prisma: PrismaClient,
  runtime: AgentRuntime,
  events?: JohnnyEvents,
) {
  if (!pilotEnabled()) return runtime;
  const withRules: AgentRuntime = {
    describe: () => runtime.describe(),
    abort: (runId) => runtime.abort(runId),
    async *run(request, context) {
      const { spaceId, userId } = context ?? {};
      const chat = chatModelPolicy(request);
      const actor = chat ? chat.actor : spaceId && userId ? { spaceId, userId } : null;
      const rules =
        actor && !chat?.practice
          ? (
              await runAsTenant(actor, () =>
                Promise.all([readPilotSpaceRules(prisma, actor), readMemoryRules(prisma, actor)]),
              )
            )
              .filter(Boolean)
              .join("\n\n")
          : "";
      const instructions = rules
        ? [request.instructions, rules].filter(Boolean).join("\n\n")
        : request.instructions;
      const memory =
        actor && (chat || (await pilotMemoryRunAllowed(prisma, actor, request)))
          ? {
              actor,
              signal: context?.signal,
              onRead: chat?.onMemoryRead,
              async scope() {
                if (!chat) {
                  return (await pilotMemoryRunAllowed(prisma, actor, request))
                    ? { sharedSheets: true, includeRestricted: false }
                    : null;
                }
                await chat.check();
                return {
                  chatId: request.threadId,
                  sharedSheets: !chat.practice,
                  includeRestricted:
                    !chat.practice &&
                    !(await runAsTenant(actor, () =>
                      pilotModelLevelBlocked(prisma, actor.spaceId, "riservato"),
                    )),
                };
              },
            }
          : undefined;
      const prepared = withMemoryTurnTools(prisma, { ...request, instructions }, memory);
      const turn = actor
        ? await withJohnnyTurn(prisma, events, prepared, actor, chat)
        : { request: prepared };
      for await (const event of runtime.run(withNewsTool(turn.request), context)) {
        if (event.type === "done") await turn.finish?.();
        yield event;
      }
    },
  };
  return guardedPilotRuntime(
    withRules,
    (use) => canUsePilotModel(prisma, use),
    undefined,
    async (use, request, dispatching) => {
      const chat = chatModelPolicy(request);
      await chat?.check();
      const { level, blocked, johnny } = await runAsTenant(use, async () => {
        const level = chat?.level() ?? (await modelCallLevel(prisma, request));
        return {
          level,
          blocked: await pilotModelLevelBlocked(prisma, use.spaceId, level),
          johnny: await johnnyTurnAuthor(prisma, request.threadId, request.sourceMessageId),
        };
      });
      const model = gatewayModel(use.modelId);
      const record = (outcome: "success" | "failure" | "denied", status?: number | null) =>
        recordAuditEvent({
          action: "koala.model_call",
          actor: { type: "user", id: chat?.actor.userId ?? johnny ?? use.userId },
          spaceId: use.spaceId,
          threadId: request.threadId,
          runId: request.runId,
          target: { type: "model", id: use.modelId },
          metadata: {
            level,
            ...(status != null && { status }),
            provider: model?.provider ?? "local",
            method: model?.method ?? "consumption",
            model: companyModelLabel(use.modelId),
            payer: "company",
            ...(johnny && { purpose: "risposta a Johnny", modelOwner: use.userId }),
            ...(chat && { chatId: request.threadId }),
          },
          outcome,
        });
      if (blocked) {
        await record("denied");
        throw new PilotPermissionError("FORBIDDEN", "Il livello dei dati blocca questo modello.");
      }
      if (dispatching)
        return async (status) => {
          await record(
            status !== null && status >= 200 && status < 300 ? "success" : "failure",
            status,
          );
        };
    },
  );
}
