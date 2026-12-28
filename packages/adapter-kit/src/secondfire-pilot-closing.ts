import type { PilotComputer } from "@secondfire/contracts";
import { PilotComputerSchema } from "@secondfire/contracts";
import { z } from "zod";
import type { ComputerRef } from "./computers.js";

/**
 * Turns off one computer of Pilot, and is there from before that is asked for until it is surely gone. It says all it
 * takes, since the run may be gone. `computer`, `boot`: the bot's, and the start Pilot's is beside. `start`: which start
 * of Pilot's, named before anybody asked for it. No `browser`: nobody heard which one that start got. `since`: when it
 * was asked first, epoch ms. `card`: the person left that site during their turn, and this card of theirs is still to be
 * answered. `lease`: the hold on the screen they had at that moment, the only one that ends with it.
 */
export interface PilotClosing {
  runId: string;
  job: string;
  spaceId: string;
  userId: string;
  botId: string;
  computer: ComputerRef;
  boot: string;
  start?: string;
  browser?: PilotComputer;
  person: boolean;
  since: number;
  card?: string;
  lease?: string;
}

export const PilotClosingSchema = z.object({
  runId: z.string().min(1),
  job: z.string().min(1),
  spaceId: z.string().min(1),
  userId: z.string().min(1),
  botId: z.string().min(1),
  computer: z.custom<ComputerRef>((ref) => typeof (ref as ComputerRef)?.id === "string"),
  boot: z.string().min(1),
  start: z.uuid().optional(),
  browser: PilotComputerSchema.optional(),
  person: z.boolean(),
  since: z.number().int().positive(),
  card: z.string().min(1).optional(),
  lease: z.string().min(1).optional(),
});

/** One for each start, heard of or not: the word of one never takes the place of another's of the same job. */
export const pilotTurnOffJobKey = ({
  job,
  start,
  browser,
}: Pick<PilotClosing, "job" | "start" | "browser">) =>
  `pilot.turn-off:${start ?? browser?.id ?? `unheard:${job}`}`;

export const pilotTurnOffJob = (payload: PilotClosing, availableAt: Date) => ({
  name: "pilot.turn-off" as const,
  payload,
  availableAt,
  replaceKey: pilotTurnOffJobKey(payload),
});

/**
 * compat-shim(after v0.44.1): what earlier versions left in the queue under the name `pilot.close-browser`. They wrote it
 * in two ways, and neither of them reads the other's. Nothing is written under that name any more, so an earlier
 * version leaves what this one wrote where it is.
 */
export const PilotClosingOfBeforeSchema = z.union([
  PilotClosingSchema.omit({ start: true }),
  z.object({
    runId: z.string().min(1),
    job: z.string().min(1),
    until: z.number().int().positive(),
  }),
]);
export type PilotClosingOfBefore = z.infer<typeof PilotClosingOfBeforeSchema>;
