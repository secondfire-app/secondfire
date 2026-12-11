import { QUESTION_WAITING_ERROR_CODE } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";

class QuestionWaitingError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The bot just asked you something. Answer it, then send the queued message.",
      QUESTION_WAITING_ERROR_CODE,
    );
  }
}

/**
 * Words queued before the bot asked the person something never answer it, even when the question
 * reached the server before the person's screen: the send is refused, so its row says "Not sent"
 * and the question stays on its card.
 */
export function assertQueuedSendAnswersNothing(
  input: { noQuestionSeen?: true },
  runs: readonly { status: string; userId: string }[],
  actor: { userId: string },
) {
  if (
    input.noQuestionSeen &&
    runs.some((run) => run.status === "waiting_input" && run.userId === actor.userId)
  )
    throw new QuestionWaitingError();
}
