import { oc } from "@orpc/contract";
import * as z from "zod";
import { PilotStopSchema } from "../computers/secondfire-engine.js";
import { Id } from "../ids.js";
import { chatTarget } from "./thread-send.js";

/** A separate route so older servers cannot interpret this as a chat-wide Stop. */
export const stopRun = oc
  .input(chatTarget.safeExtend({ runId: Id, stopId: z.uuid() }))
  .output(z.object({ ok: z.literal(true), pilotStop: PilotStopSchema.optional() }));
