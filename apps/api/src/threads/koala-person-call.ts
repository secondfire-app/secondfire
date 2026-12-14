import type { Prisma, ThreadEvents } from "@rakazo/db";

export function personCallResult(message: { seq: number }) {
  return { seq: message.seq, taskId: "", runId: "", runIds: [], personCallOnly: true as const };
}

export async function replayPersonCall(
  events: ThreadEvents,
  threadId: string,
  message: { seq: number },
  receipt: { payload: Prisma.JsonValue; seq: number } | null,
) {
  const payload = receipt?.payload;
  if (
    !receipt ||
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    payload.personCallOnly !== true
  )
    return null;
  await events.notify(threadId, receipt.seq);
  return personCallResult(message);
}
