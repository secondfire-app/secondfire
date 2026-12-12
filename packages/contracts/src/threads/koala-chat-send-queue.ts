import * as z from "zod";
import { Id } from "../ids.js";

/** The code of a queued send refused because the bot asked the person something meanwhile. */
export const QUESTION_WAITING_ERROR_CODE = "QUESTION_WAITING";

export const queuedSendFields = {
  /**
   * A message from the send queue, with the question cards on screen when it left. It answers
   * none other: the server refuses it while another question waits on its sender.
   */
  queued: z.strictObject({ questionsOnScreen: z.array(Id).max(20) }).optional(),
};
