import { ORPCError } from "@orpc/server";
import type { CodexLiveCatalog } from "@secondfire/adapters";
import { isStopMessage, nativeCalendarDeviceDigest } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import {
  AttachmentValidationError,
  ClientError,
  MODEL_REQUIRED_SEND_ERROR,
} from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { finishQueryTiming, loadMessageAuthor } from "@secondfire/db"; // SECONDFIRE: auto-models
import { getLogger } from "@secondfire/logging";
// SECONDFIRE: johnny
import {
  johnnyMessageKind,
  keepNativeJohnnyMessage,
  changed as notifyJohnny,
  prepareNativeCase,
} from "@secondfire/secondfire/johnny";
import { teachingHoldsChat } from "../bots/taught-skills.js";
import type { RouterDeps } from "../router.js";
import { botsRunOwnModels, sendModelAccess } from "../routes/shared.js";
import { assertShownThread } from "./chat-moved.js";
// SECONDFIRE: chat-send-queue
import { settleQueuedSend } from "./secondfire-chat-send-queue.js";
// SECONDFIRE: auto-models
import { withImageModelLookup } from "./secondfire-image-model-lookup.js";
import { sendThreadMessage } from "./thread-dispatch.js";
import { takeoverReleaser } from "./thread-takeover.js";
import {
  groupMentionPeople,
  replyParentBotId,
  resolveThreadTarget,
  sendTargetBotIds,
} from "./thread-target.js";

export type UserSendInput = Parameters<typeof sendThreadMessage>[3] & {
  botId?: string;
  groupId?: string;
  nativeCalendarDeviceKey?: string;
  expectedThreadId?: string;
};

/**
 * A message the signed-in person sends into a chat, from the composer or on their behalf: the
 * model and teaching checks every such send passes before the message is saved and routed.
 */
export async function sendAsUser(
  deps: RouterDeps & { codexCatalog?: CodexLiveCatalog },
  actor: Actor,
  input: UserSendInput,
  startRoutines?: Parameters<typeof sendThreadMessage>[5],
  nativeSessionId?: string,
) {
  // SECONDFIRE: auto-models
  return withImageModelLookup(async () => {
    const receivedAt = Date.now();
    const started = performance.now();
    const confirmingImages =
      input.imageHandling === "confirm" && Boolean(input.artifactIds?.length);
    // Only read the sender's display name and lesson state here. Resolve access
    // and validate the selected thread before exposing any admission result.
    const [setup, target, author, teaching] = await Promise.all([
      sendModelAccess(deps, actor, confirmingImages),
      resolveThreadTarget(deps.prisma, actor, input),
      loadMessageAuthor(deps.prisma, actor.userId),
      input.botId ? teachingHoldsChat(deps.prisma, actor, input.botId) : false,
    ]);
    const resolved = performance.now();
    assertShownThread(target, input.expectedThreadId);
    // SECONDFIRE: johnny
    const chat = { kind: "native" as const, id: target.threadId };
    const johnny = await johnnyMessageKind(deps.prisma, actor, chat, input);
    // SECONDFIRE: chat-send-queue
    const settleQueue = (tx: Prisma.TransactionClient) =>
      settleQueuedSend(tx, chat.id, actor, input);
    const hasReferences = Boolean(
      input.artifactIds?.length || input.replyQuotes?.length || input.replyQuote,
    );
    const followedOnly = johnny === "follow" && !startRoutines && !input.mentions?.length;
    if (followedOnly && !hasReferences)
      return keepNativeJohnnyMessage(deps, actor, chat, input, johnny, settleQueue);
    // A bot with its own runnable model needs no main model, and stopping work needs none.
    let noModel = false;
    if (setup.needsModel) {
      const [replied, people] =
        target.kind === "group"
          ? await Promise.all([
              replyParentBotId(deps.prisma, target, input),
              groupMentionPeople(deps.prisma, actor, input),
            ])
          : [undefined, []];
      const botIds = sendTargetBotIds(target, input, replied, people);
      noModel = botIds.length > 0 && !(await botsRunOwnModels(deps, actor, botIds));
    }
    // SECONDFIRE: johnny
    const noModelCall = johnny && noModel && !startRoutines && !isStopMessage(input);
    if (noModelCall && !hasReferences)
      return keepNativeJohnnyMessage(deps, actor, chat, input, johnny, settleQueue);
    const personCallOnly = followedOnly || Boolean(noModelCall);
    if (noModel && !personCallOnly && !isStopMessage(input)) {
      throw new ORPCError("BAD_REQUEST", { message: MODEL_REQUIRED_SEND_ERROR });
    }
    // SECONDFIRE: johnny
    if (teaching && !personCallOnly) {
      throw new ORPCError("CONFLICT", { message: "Stop teaching first" });
    }
    // Reuse the funding image admission needs; a send never asks billing twice.
    const deployment = setup.hasDeployment
      ? { provider: deps.env.defaultProvider, model: deps.env.defaultModel }
      : null;
    const deviceKey = nativeSessionId && target.kind === "bot" && input.nativeCalendarDeviceKey;
    // SECONDFIRE: johnny
    const saveJohnny = johnny && prepareNativeCase(deps.prisma, actor, chat, input, johnny);
    const dispatch = performance.now();
    const result = await sendThreadMessage(
      {
        ...deps,
        sender: { author },
        maxAttachmentsPerMessage: deps.env.maxAttachmentsPerMessage,
        imageAdmission: confirmingImages
          ? {
              secrets: deps.secrets,
              deployment,
              hostedProvider: setup.creditsAvailable ? deployment?.provider : undefined,
              codexCatalog: deps.codexCatalog,
            }
          : undefined,
      },
      actor,
      target,
      {
        ...input,
        noModel,
        // SECONDFIRE: johnny
        personCallOnly,
        nativeCalendarSessionId: deviceKey ? nativeSessionId : undefined,
        nativeCalendarDeviceDigest: deviceKey ? nativeCalendarDeviceDigest(deviceKey) : undefined,
      },
      takeoverReleaser(deps, actor, target),
      // SECONDFIRE: johnny
      saveJohnny
        ? async (tx) => {
            const runs = await startRoutines?.(tx);
            await saveJohnny(tx);
            return runs ?? [];
          }
        : startRoutines,
    ).catch((error: unknown) => {
      if (error instanceof AttachmentValidationError) {
        throw new ClientError("BAD_REQUEST", error.message);
      }
      throw error;
    });
    getLogger().info("run.send_timing", {
      "run.id": result.runId,
      "run.received_unix_ms": receivedAt,
      "run.send_resolve_ms": Math.round(resolved - started),
      "run.send_admission_ms": Math.round(dispatch - resolved),
      "run.send_dispatch_ms": Math.round(performance.now() - dispatch),
      ...finishQueryTiming(),
    });
    // SECONDFIRE: johnny
    if (saveJohnny) await notifyJohnny(deps.events, actor);
    return result;
  });
}

/** Thread events after which a task may read differently. Progress and activity change nothing. */
export const TASK_EVENTS: ReadonlySet<string> = new Set([
  "thread.message.created",
  "thread.message.updated",
  "thread.ask",
  "thread.choice",
  "run.started",
  "run.waiting_input",
  "computer.takeover.requested",
  "run.completed",
  "run.failed",
  "run.cancelled",
]);

/**
 * The person's own task for a message they sent, with the message's seq; null when it joined
 * someone else's. A send names the run that holds the chat, which in a shared Space can be
 * another member's; the message itself names its own run.
 */
export async function ownSentTask(
  prisma: PrismaClient,
  actor: Actor,
  sent: { threadId: string; clientNonce: string; taskId?: string },
): Promise<{ taskId: string; seq: number | undefined } | null> {
  const message = await prisma.message.findFirst({
    where: { threadId: sent.threadId, clientNonce: sent.clientNonce },
    select: { runId: true, seq: true },
  });
  const run = message?.runId
    ? await prisma.run.findFirst({
        where: { id: message.runId, userId: actor.userId },
        select: { taskId: true },
      })
    : null;
  if (run) return { taskId: run.taskId, seq: message?.seq };
  if (!sent.taskId) return null;
  const task = await prisma.run.findFirst({
    where: { taskId: sent.taskId, userId: actor.userId },
    select: { taskId: true },
  });
  return task ? { taskId: task.taskId, seq: message?.seq } : null;
}
