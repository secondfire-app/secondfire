import { ORPCError } from "@orpc/server";
import type { CodexLiveCatalog } from "@rakazo/adapters";
import { isStopMessage, nativeCalendarDeviceDigest } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { AttachmentValidationError, ClientError, MODEL_REQUIRED_SEND_ERROR } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
// SECONDFIRE: johnny
import {
  johnnyMessageKind,
  keepNativeJohnnyMessage,
  changed as notifyJohnny,
  prepareNativeCase,
} from "@rakazo/secondfire/johnny";
import { assertTeachingSendAllowed } from "../bots/taught-skills.js";
import type { RouterDeps } from "../router.js";
import { botsRunOwnModels, modelSetup } from "../routes/shared.js";
import { assertShownThread } from "./chat-moved.js";
// SECONDFIRE: chat-send-queue
import { settleQueuedSend } from "./secondfire-chat-send-queue.js";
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
  // SECONDFIRE: johnny
  const target = await resolveThreadTarget(deps.prisma, actor, input);
  assertShownThread(target, input.expectedThreadId);
  // SECONDFIRE: johnny
  const chat = { kind: "native" as const, id: target.threadId };
  const johnny = await johnnyMessageKind(deps.prisma, actor, chat, input);
  // SECONDFIRE: chat-send-queue
  const settleQueue = (tx: Prisma.TransactionClient) => settleQueuedSend(tx, chat.id, actor, input);
  const hasReferences = Boolean(
    input.artifactIds?.length || input.replyQuotes?.length || input.replyQuote,
  );
  const followedOnly = johnny === "follow" && !startRoutines && !input.mentions?.length;
  if (followedOnly && !hasReferences)
    return keepNativeJohnnyMessage(deps, actor, chat, input, johnny, settleQueue);
  const setup = await modelSetup(deps, actor);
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
  if (target.kind === "bot" && !personCallOnly) {
    await assertTeachingSendAllowed(deps.prisma, actor, target.botId);
  }
  const confirmingImages = input.imageHandling === "confirm" && Boolean(input.artifactIds?.length);
  // Reuse the funding modelSetup resolved; a send never asks billing twice.
  const deployment = setup.hasDeployment
    ? { provider: deps.env.defaultProvider, model: deps.env.defaultModel }
    : null;
  const deviceKey = nativeSessionId && target.kind === "bot" && input.nativeCalendarDeviceKey;
  // SECONDFIRE: johnny
  const saveJohnny = johnny && prepareNativeCase(deps.prisma, actor, chat, input, johnny);
  const sent = await sendThreadMessage(
    {
      ...deps,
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
  // SECONDFIRE: johnny
  if (saveJohnny) await notifyJohnny(deps.events, actor);
  return sent;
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
  const task = await prisma.task.findFirst({
    where: { id: sent.taskId, userId: actor.userId },
    select: { id: true },
  });
  return task ? { taskId: task.id, seq: message?.seq } : null;
}
