import * as z from "zod";

/** The code of a queued send refused because the bot asked the person something meanwhile. */
export const QUESTION_WAITING_ERROR_CODE = "QUESTION_WAITING";

export const queuedSendFields = {
  /** A queued message sent with no question on screen: it never answers one. */
  noQuestionSeen: z.literal(true).optional(),
};
