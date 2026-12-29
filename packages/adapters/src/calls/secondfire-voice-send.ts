import type { JobPublisher } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import type { ThreadEvents } from "@secondfire/db";
import { runAsTenant } from "@secondfire/db";
import { wakeRun } from "../runs/wakeups/wake-run.js";
import type { VoiceStop } from "./secondfire-voice-stop.js";

export function sendVoiceMessage(
  deps: { events: ThreadEvents; jobs: JobPublisher },
  actor: Actor,
  target: { bot: { id: string }; threadId: string },
  clientNonce: string,
  text: string,
  stop?: VoiceStop,
) {
  return runAsTenant(actor, async () => {
    const sent = await deps.events.sendUserMessage({
      spaceId: actor.spaceId,
      threadId: target.threadId,
      botId: target.bot.id,
      userId: actor.userId,
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text }],
      prompt: text,
      trigger: "user",
      claim: stop?.claim,
      clientNonce,
    });
    if (sent.taskId && sent.runId) await wakeRun(deps.jobs, sent.runId);
    return sent;
  });
}
