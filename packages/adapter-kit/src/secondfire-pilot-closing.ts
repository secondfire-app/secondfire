import type { PilotComputer } from "@secondfire/contracts";
import { PilotComputerSchema } from "@secondfire/contracts";
import { z } from "zod";
import type { ComputerRef } from "./computers.js";

/**
 * Turns off one computer of Pilot, and is there until that is sure. It says all it takes, since the run may be gone.
 * `computer`, `boot`: the bot's, and the start Pilot's is beside. No `browser`: nobody heard which one the job got.
 * `since`: when it was asked first, epoch ms.
 */
export interface PilotClosing {
  runId: string;
  job: string;
  spaceId: string;
  userId: string;
  botId: string;
  computer: ComputerRef;
  boot: string;
  browser?: PilotComputer;
  person: boolean;
  since: number;
}

export const PilotClosingSchema = z.object({
  runId: z.string().min(1),
  job: z.string().min(1),
  spaceId: z.string().min(1),
  userId: z.string().min(1),
  botId: z.string().min(1),
  computer: z.custom<ComputerRef>((ref) => typeof (ref as ComputerRef)?.id === "string"),
  boot: z.string().min(1),
  browser: PilotComputerSchema.optional(),
  person: z.boolean(),
  since: z.number().int().positive(),
});

/** By the computer itself: the word of one never takes the place of another's of the same job. */
export const pilotCloseBrowserJobKey = ({ job, browser }: Pick<PilotClosing, "job" | "browser">) =>
  `pilot.close-browser:${browser ? browser.id : `unheard:${job}`}`;

export const pilotCloseBrowserJob = (payload: PilotClosing, availableAt: Date) => ({
  name: "pilot.close-browser" as const,
  payload,
  availableAt,
  replaceKey: pilotCloseBrowserJobKey(payload),
});
