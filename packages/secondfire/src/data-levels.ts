import { AsyncLocalStorage } from "node:async_hooks";
import type {
  AdapterContext,
  AgentRunModel,
  AgentRunRequest,
  AgentRuntime,
  ArtifactStore,
} from "@secondfire/adapter-kit";
import { RESERVED_REPLY_PAGE_ERROR_CODE } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  Prisma,
  recordAuditEvent,
  reservedSideChatParentSql,
  reservedThreadSql,
  runAsSystem,
  runAsSystemInTransaction,
  runAsTenant,
  storedMessageBlocks,
  storedReplyQuotes,
} from "@secondfire/db";
import * as z from "zod";
import { readPilotSpaceRules } from "./chat/content.js";
import type { JohnnyEvents } from "./johnny/cases.js";
import { withJohnnyTurn } from "./johnny/turn-tools.js";
import { johnnyTurnAuthor } from "./johnny/wake.js";
import type { OrganizationMemoryRuntime } from "./memory/arkbrain-secondfire-memory.js";
import {
  arkbrainRules,
  arkbrainSearchScope,
  organizationMemoryPageVisible,
} from "./memory/arkbrain-secondfire-memory.js";
import { readMemoryRules } from "./memory/entries.js";
import { hasRestrictedMemory } from "./memory/restricted-memory.js";
import { pilotMemoryRunAllowed, withMemoryTurnTools } from "./memory/turn-tools.js";
import { canUsePilotModel, personalModelSettings } from "./model-grants.js";
import { companyModelLabel, gatewayModel } from "./models/config.js";
import { withNewsTool } from "./news.js";
import { guardedPilotRuntime, pilotEnabled, pilotSecondfireMemoryEnabled } from "./runtime.js";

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
  if (!pilotEnabled()) return Promise.resolve(true);
  return runAsTenant(actor, async () => {
    const [row] = await prisma.$queryRaw<{ visible: boolean }[]>`
      SELECT secondfire_pilot_space_visible(${actor.spaceId}) AS visible
    `;
    return row?.visible === true;
  });
}

export function pilotWorkspaceInsider(prisma: Pick<PrismaClient, "$queryRaw">, actor: PilotActor) {
  if (!pilotEnabled()) return Promise.resolve(true);
  return runAsTenant(actor, async () => {
    const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT secondfire_pilot_insider(${actor.spaceId}) AS allowed
    `;
    return row?.allowed === true;
  });
}

export async function requireInsider(
  prisma: Pick<PrismaClient, "$queryRaw">,
  actor: PilotActor,
  message = "Only internal Space members can do this.",
) {
  if (!(await pilotWorkspaceInsider(prisma, actor))) {
    throw new ClientError("FORBIDDEN", message);
  }
}

export async function requireBotEditor(
  prisma: Pick<PrismaClient, "$queryRaw">,
  actor: PilotActor,
  bot: { userId: string },
) {
  if (bot.userId !== actor.userId) {
    await requireInsider(prisma, actor, "Only internal Space members can change bots.");
  }
}

const SKILL_EDITOR_REQUIRED = "Only internal Space members can edit skills.";

export function requireSkillEditor(prisma: Pick<PrismaClient, "$queryRaw">, actor: PilotActor) {
  return requireInsider(prisma, actor, SKILL_EDITOR_REQUIRED);
}

export async function assertMayDeleteBotSkills(
  tx: Prisma.TransactionClient,
  actor: PilotActor,
  botId: string,
) {
  if (await pilotWorkspaceInsider(tx, actor)) return;
  const skill = await runAsSystemInTransaction(
    tx,
    "check for taught skills erased by bot removal",
    () =>
      tx.taughtSkill.findFirst({ where: { botId, spaceId: actor.spaceId }, select: { id: true } }),
  );
  if (skill) throw new ClientError("FORBIDDEN", SKILL_EDITOR_REQUIRED);
}

export async function visibleArtifact(prisma: Pick<PrismaClient, "$queryRaw">, id: string) {
  const [artifact] = await prisma.$queryRaw<
    { id: string; name: string; size: number; level: DataLevel; hash: string; storageKey: string }[]
  >`
    SELECT a.id, a.name, a.size, a.hash, a."storageKey", COALESCE(l.level, 'privato')::text AS level
    FROM artifacts a LEFT JOIN secondfire_document_levels l ON l.artifact_id = a.id
    WHERE a.id = ${id}
  `;
  if (!artifact) throw new PilotPermissionError("NOT_FOUND", "Documento non trovato.");
  return artifact;
}

export const canChangeDocumentLevel = Prisma.sql`
  (secondfire_pilot_insider(a."spaceId")
    AND (a."userId" = secondfire_pilot_actor_user() OR secondfire_pilot_manages(a."spaceId")))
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
    INSERT INTO secondfire_document_levels VALUES (${id}, ${level}::secondfire_data_level)
    ON CONFLICT (artifact_id) DO UPDATE SET level = EXCLUDED.level
  `;
}

export async function requireManager(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT secondfire_pilot_manages(${actor.spaceId}) AS allowed
  `;
  if (!row?.allowed)
    throw new PilotPermissionError("FORBIDDEN", "Solo chi gestisce lo spazio può farlo.");
}

export async function pilotModelLevelBlocked(
  prisma: PrismaClient,
  spaceId: string,
  level: DataLevel,
) {
  if (level === "riservato") return true;
  const [row] = await prisma.$queryRaw<{ blocked: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM secondfire_model_level_blocks
      WHERE space_id = ${spaceId} AND level = ${level}::secondfire_data_level
    ) AS blocked
  `;
  return row?.blocked === true;
}

type RunData = {
  runId?: string;
  threadId: string;
  sourceMessageId?: string | null;
  history?: ReadonlyArray<{ id?: string }>;
};

export async function pilotRunHasRestrictedData(prisma: PrismaClient, request: RunData) {
  return pilotEnabled() && (await pilotRunDataLevel(prisma, request)) === "riservato";
}

/** A chat file named from another turn. Reserved bytes stay in the company. */
export async function reservedChatFileError(
  prisma: PrismaClient,
  spaceId: string,
  artifactId: string,
): Promise<string | undefined> {
  if (!pilotEnabled()) return;
  const [row] = await prisma.$queryRaw<{ hit: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM secondfire_document_levels l
      WHERE l.artifact_id = ${artifactId} AND l.level = 'riservato'
      UNION ALL
      SELECT 1 FROM messages m
      WHERE m."spaceId" = ${spaceId}
        AND m.blocks @> ${JSON.stringify([{ artifactId }])}::jsonb
        AND ${reservedThreadSql(Prisma.sql`m."threadId"`)}
      UNION ALL
      SELECT 1 FROM artifacts a
      JOIN runs r ON r.id = a."runId"
      WHERE a.id = ${artifactId} AND a."spaceId" = ${spaceId}
        AND ${reservedThreadSql(Prisma.sql`r."threadId"`)}
    ) AS hit
  `;
  return row?.hit ? "Un documento riservato resta nell’azienda." : undefined;
}

export async function pilotThreadArtifactMessages(prisma: PrismaClient, threadId: string) {
  // Match the pilot's partial index. Quote IDs still need to be read through Prisma.
  return prisma.$queryRaw<{ id: string }[]>`
    SELECT m.id FROM messages m
    WHERE m."threadId" = ${threadId}
      AND (
        m.blocks @? '$[*].artifactId'
        OR m."replyToMessageId" IS NOT NULL
        OR m."replyQuotes" <> '[]'::jsonb
      )
  `;
}

export async function pilotThreadVoiceFields(prisma: PrismaClient, threadId: string) {
  if (!pilotEnabled()) return {};
  const history = await pilotThreadArtifactMessages(prisma, threadId);
  return {
    voiceLocalOnly:
      (await hasRestrictedMemory(prisma, threadId)) ||
      (await sideChatParentReserved(prisma, threadId)) ||
      (history.length > 0 &&
        (await pilotRunDataLevel(prisma, { threadId, history })) === "riservato"),
  };
}

/** A chat whose level could not be read is treated as Reserved until it can. */
export function unclassifiedThreadFields() {
  return pilotEnabled() ? { voiceLocalOnly: true } : {};
}

/** A saved side chat reads the chat it was opened from. */
async function sideChatParentReserved(prisma: PrismaClient, threadId: string) {
  const [row] = await prisma.$queryRaw<{ reserved: boolean }[]>`
    SELECT ${reservedSideChatParentSql(Prisma.sql`${threadId}`)} AS reserved
  `;
  return row?.reserved === true;
}

export async function assertPilotThreadExportAllowed(
  prisma: PrismaClient,
  actor: PilotActor,
  threadId?: string,
) {
  if (!pilotEnabled()) return;
  if (threadId === undefined) {
    throw new PilotPermissionError("FORBIDDEN", "La voce richiede una conversazione.");
  }
  await runAsTenant(actor, async () => {
    const thread = await prisma.thread.findFirst({
      where: { id: threadId, spaceId: actor.spaceId },
      select: { id: true },
    });
    if (!thread) throw new PilotPermissionError("NOT_FOUND", "Conversazione non trovata.");
    if (await pilotRunHasRestrictedData(prisma, { threadId: thread.id })) {
      throw new PilotPermissionError("FORBIDDEN", "Un documento riservato resta nell’azienda.");
    }
  });
}

/** A page cannot carry a data level, so a reply from a Reserved chat stays in that chat. */
export async function assertPilotReplyPageAllowed(
  prisma: PrismaClient,
  actor: PilotActor,
  threadId: string,
) {
  if (!pilotEnabled()) return;
  if (await runAsTenant(actor, () => pilotRunHasRestrictedData(prisma, { threadId }))) {
    throw new ClientError(
      "FORBIDDEN",
      "A reply from a Reserved chat stays in that chat, so it cannot become a page.",
      RESERVED_REPLY_PAGE_ERROR_CODE,
    );
  }
}

export async function assertPilotMeetingTranscriptExportAllowed(
  prisma: PrismaClient,
  actor: PilotActor,
  meetingId: string,
) {
  if (!pilotEnabled()) return;
  const [row] = await prisma.$queryRaw<{ restricted: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM artifacts a JOIN secondfire_document_levels l ON a.id = l.artifact_id
      WHERE a."meetingSessionId" = ${meetingId} AND a."spaceId" = ${actor.spaceId}
        AND a."userId" = ${actor.userId} AND l.level = 'riservato'
    ) AS restricted
  `;
  if (row?.restricted) {
    throw new PilotPermissionError("FORBIDDEN", "Un documento riservato resta nell’azienda.");
  }
}

async function pilotRunDataLevel(prisma: PrismaClient, request: RunData): Promise<DataLevel> {
  const ids = [
    ...(request.sourceMessageId ? [request.sourceMessageId] : []),
    ...(request.history ?? []).flatMap((message) => (message.id ? [message.id] : [])),
  ];
  const messages = await prisma.message.findMany({
    where: { threadId: request.threadId, ...(request.history && { id: { in: ids } }) },
    select: { id: true, blocks: true, replyToMessageId: true, replyQuotes: true },
  });
  const quotedIds = new Set(
    messages.flatMap((message) => [
      ...(message.replyToMessageId ? [message.replyToMessageId] : []),
      ...storedReplyQuotes(message).map(({ messageId }) => messageId),
    ]),
  );
  for (const { id } of messages) quotedIds.delete(id);
  const quoted = quotedIds.size
    ? await prisma.message.findMany({
        where: { id: { in: [...quotedIds] } },
        select: { id: true, blocks: true },
      })
    : [];
  const artifacts = [...messages, ...quoted].flatMap((message) =>
    storedMessageBlocks(message).flatMap((block) =>
      "artifactId" in block && typeof block.artifactId === "string" ? [block.artifactId] : [],
    ),
  );
  const rows = await prisma.$queryRaw<{ level: DataLevel }[]>`
    SELECT l.level::text AS level FROM secondfire_document_levels l
    JOIN artifacts a ON a.id = l.artifact_id
    WHERE a.id = ANY(${artifacts}::text[]) OR a."runId" = ${request.runId ?? null}
    UNION ALL SELECT 'riservato' FROM secondfire_restricted_memory_threads WHERE thread_id = ${request.threadId}
    UNION ALL SELECT 'riservato' WHERE ${reservedSideChatParentSql(Prisma.sql`${request.threadId}`)}
  `;
  return maximumDataLevel(["privato", ...rows.map((row) => row.level)]);
}

export function pilotRunArtifacts(prisma: PrismaClient, store: ArtifactStore): ArtifactStore {
  if (!pilotEnabled()) return store;
  const check = (key: string, context: AdapterContext) =>
    runAsSystem("check document export classification", async () => {
      const [row] = await prisma.$queryRaw<{ restricted: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM artifacts a JOIN secondfire_document_levels l ON a.id = l.artifact_id
          WHERE a."spaceId" = ${context.spaceId} AND a."storageKey" = ${key} AND l.level = 'riservato'
        ) AS restricted
      `;
      if (row?.restricted)
        throw new PilotPermissionError("FORBIDDEN", "Un documento riservato resta nell’azienda.");
    });
  const getBounded = store.getBounded?.bind(store);
  return {
    describe: () => store.describe(),
    put: store.put.bind(store),
    putStream: store.putStream.bind(store),
    remove: store.remove.bind(store),
    async get(key, context) {
      await check(key, context);
      return store.get(key, context);
    },
    async *getStream(key, context) {
      await check(key, context);
      yield* store.getStream(key, context);
    },
    getBounded:
      getBounded &&
      (async (key, context, maxBytes) => {
        await check(key, context);
        return getBounded(key, context, maxBytes);
      }),
  } satisfies ArtifactStore;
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

function chatModelPolicy(request: RunData) {
  const scope = chatModelScope.getStore();
  return scope?.runId === request.runId ? scope : undefined;
}

async function authorizePilotModelCall(
  prisma: PrismaClient,
  actor: PilotActor,
  request: RunData,
  target: AgentRunModel,
  organizationMemory?: OrganizationMemoryRuntime,
  turnLocation?: AdapterContext["modelLocation"],
) {
  const chat = chatModelPolicy(request);
  await chat?.check();
  const { level, blocked, johnny } = await runAsTenant(actor, async () => {
    if (
      (target.billing === "subscription" ||
        target.billing === "api_key" ||
        target.billing === "custom_endpoint") &&
      !(await personalModelSettings(prisma, actor)).enabled
    ) {
      throw new PilotPermissionError("FORBIDDEN", "L’azienda ha disattivato i modelli personali.");
    }
    const recalledRestricted =
      organizationMemory && !chat && (await hasRestrictedMemory(prisma, request.threadId));
    const level = recalledRestricted
      ? "riservato"
      : (chat?.level() ?? (await pilotRunDataLevel(prisma, request)));
    return {
      level,
      blocked:
        (await pilotModelLevelBlocked(prisma, actor.spaceId, level)) &&
        !(
          recalledRestricted &&
          (await organizationMemory?.permitRestrictedModel(actor, target, turnLocation))
        ),
      johnny: await johnnyTurnAuthor(prisma, request.threadId, request.sourceMessageId),
    };
  });
  const model = target.provider === "local" ? gatewayModel(target.id) : undefined;
  const record = (outcome: "success" | "failure" | "denied", status?: number | null) =>
    recordAuditEvent({
      action: "secondfire.model_call",
      actor: { type: "user", id: chat?.actor.userId ?? johnny ?? actor.userId },
      spaceId: actor.spaceId,
      threadId: request.threadId,
      runId: request.runId,
      target: { type: "model", id: target.id },
      metadata: {
        level,
        ...(status != null && { status }),
        provider: model?.provider ?? target.provider,
        method: model?.method ?? "consumption",
        model: companyModelLabel(target.id),
        payer: target.billing ?? "deployment",
        ...(johnny && { purpose: "risposta a Johnny", modelOwner: actor.userId }),
        ...(chat && { chatId: request.threadId }),
      },
      outcome,
    });
  if (blocked) {
    await record("denied");
    throw new PilotPermissionError("FORBIDDEN", "Il livello dei dati blocca questo modello.");
  }
  return (status: number | null) =>
    record(status !== null && status >= 200 && status < 300 ? "success" : "failure", status);
}

export function pilotDecisionFetch(
  prisma: PrismaClient,
  scope: PilotActor & RunData,
  model: AgentRunModel,
): typeof fetch | undefined {
  if (!pilotEnabled()) return;
  return async (input, init) => {
    const record = await authorizePilotModelCall(prisma, scope, scope, model);
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      await record(null);
      throw error;
    }
    await record(response.status);
    return response;
  };
}

export function pilotRuntimeWithPermissions(
  prisma: PrismaClient,
  runtime: AgentRuntime,
  events?: JohnnyEvents,
  organizationMemory?: OrganizationMemoryRuntime,
) {
  if (!pilotEnabled()) return runtime;
  const withRules: AgentRuntime = {
    describe: () => runtime.describe(),
    abort: (runId) => runtime.abort(runId),
    async *run(request, context) {
      const { spaceId, userId } = context ?? {};
      const chat = chatModelPolicy(request);
      const actor = chat ? chat.actor : spaceId && userId ? { spaceId, userId } : null;
      const connectedMemory =
        actor && organizationMemory ? await organizationMemoryPageVisible(prisma, actor) : false;
      const secondfireMemory =
        connectedMemory || (actor ? await pilotSecondfireMemoryEnabled() : false);
      const memoryContext =
        actor && context && !chat
          ? {
              ...context,
              ...actor,
              runId: request.runId,
              threadId: request.threadId,
              operationId: request.runId,
              traceId: request.runId,
              signal: context.signal ?? new AbortController().signal,
            }
          : undefined;
      const remote =
        connectedMemory && memoryContext && organizationMemory
          ? await organizationMemory
              .documents(memoryContext, (store) => arkbrainRules(store, memoryContext))
              .catch((error: unknown) => {
                if (!(error instanceof ClientError) || error.kind !== "SERVICE_UNAVAILABLE")
                  throw error;
                return { value: "Organization memory is temporarily unavailable." };
              })
          : undefined;
      const rules =
        actor && !chat?.practice
          ? (
              await runAsTenant(actor, () =>
                Promise.all([
                  readPilotSpaceRules(prisma, actor),
                  secondfireMemory && !remote ? readMemoryRules(prisma, actor) : "",
                ]),
              )
            )
              .filter(Boolean)
              .join("\n\n")
          : "";
      const instructions = rules
        ? [request.instructions, rules].filter(Boolean).join("\n\n")
        : request.instructions;
      const memory =
        actor &&
        (chat || (secondfireMemory && (await pilotMemoryRunAllowed(prisma, actor, request))))
          ? {
              actor,
              signal: context?.signal,
              onRead: chat?.onMemoryRead,
              async scope() {
                if (!chat) {
                  return secondfireMemory && (await pilotMemoryRunAllowed(prisma, actor, request))
                    ? {
                        sharedSheets: true,
                        includeRestricted: false,
                        ...(remote &&
                          memoryContext &&
                          organizationMemory &&
                          arkbrainSearchScope(memoryContext, organizationMemory.documents)),
                      }
                    : null;
                }
                await chat.check();
                return {
                  chatId: request.threadId,
                  sharedSheets: secondfireMemory && !connectedMemory && !chat.practice,
                  includeRestricted: false,
                };
              },
            }
          : undefined;
      const prepared = withMemoryTurnTools(
        prisma,
        {
          ...request,
          instructions,
          prompt: remote?.value ? [request.prompt, remote.value].join("\n\n") : request.prompt,
        },
        memory,
      );
      const turn = actor
        ? await withJohnnyTurn(prisma, events, prepared, actor, chat)
        : { request: prepared };
      // These installation tools run outside the ordinary tool dispatcher.
      const extended = withNewsTool(turn.request);
      const execute = extended.executeTool;
      const markRead = request.onSecondfireToolRead;
      if (execute && markRead) {
        const added = new Set(
          extended.tools.filter((tool) => !request.tools.includes(tool)).map((tool) => tool.name),
        );
        extended.executeTool = async (name, ...args) => {
          if (added.has(name)) await markRead(name);
          return execute(name, ...args);
        };
      }
      for await (const event of runtime.run(extended, context)) {
        if (event.type === "done") await turn.finish?.();
        yield event;
      }
    },
  };
  return guardedPilotRuntime(
    withRules,
    (use) => canUsePilotModel(prisma, use),
    undefined,
    async (actor, request, dispatching, model, turnLocation) => {
      const record = await authorizePilotModelCall(
        prisma,
        actor,
        request,
        model,
        organizationMemory,
        turnLocation,
      );
      if (dispatching) return record;
    },
  );
}
