import { ringingCall } from "@secondfire/core";
import type { PrismaClient } from "../database/client.js";
import { restrictedMemoryThreadIds } from "./secondfire-thread-previews.js";

type CallText = { reason: string; opening: string };

function callText(call: CallText, restricted: boolean): CallText {
  return restricted ? { reason: "", opening: "" } : { reason: call.reason, opening: call.opening };
}

export async function callAnswerText(
  prisma: Pick<PrismaClient, "$queryRaw">,
  threadId: string,
  call: CallText,
): Promise<CallText> {
  const restricted = await restrictedMemoryThreadIds(prisma, [threadId]);
  return callText(call, restricted.has(threadId));
}

export function ringingCallForThread(
  message: { threadId: string; role: string; blocks: unknown } | undefined,
  restricted: ReadonlySet<string>,
) {
  if (!message) return null;
  const call = ringingCall([message]);
  return call && { ...call, ...callText(call, restricted.has(message.threadId)) };
}
