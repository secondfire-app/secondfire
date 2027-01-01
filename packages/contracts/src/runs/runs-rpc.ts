import { oc } from "@orpc/contract";
import * as z from "zod";
import { RunStatus } from "../ids.js";
import { RunActivityChatFilterSchema, RunsListOutputSchema } from "./runs.js";
import { homeResults } from "./secondfire-home-results.js"; // SECONDFIRE: look

export const runsRpc = {
  runs: {
    homeResults, // SECONDFIRE: look
    list: oc
      .input(
        z.object({
          filter: z.enum(["active", "recent"]),
          status: RunStatus.optional(),
          chats: RunActivityChatFilterSchema.optional(),
          home: z.literal(true).optional(), // SECONDFIRE: look
        }),
      )
      .output(RunsListOutputSchema),
  },
};
